import { Injectable } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { DataSource, type QueryRunner } from 'typeorm';
import type { AuthUser } from '../../common/auth/auth-user.js';
import { queryRows } from '../../common/database/query-rows.js';
import {
  ProductNotFoundError,
  ProductUnavailableError,
  ValidationError,
} from '../../common/errors/app-error.js';
import { toFieldErrors } from '../../common/errors/validation-errors.js';
import { PlaceOrderDto } from '../orders/dto/place-order.dto.js';
import {
  mergeAndSortItems,
  type OrderLineInput,
} from '../orders/order-items.js';
import { orderTotalCents, runnerOf } from '../orders/order-placement.js';
import {
  ProposalResponse,
  type ProposalItemRow,
  type ProposalRow,
} from './dto/proposal.response.js';
import { PROPOSAL_TTL_MINUTES } from './proposals.constants.js';

/** All requested products in one query; no is_active filter so inactive ones get their own error. */
const PRODUCTS_FOR_PROPOSAL_SQL = `
  SELECT id, name, price_cents, stock, is_active
  FROM products
  WHERE id = ANY($1::uuid[])`;

/** expires_at comes from the database clock, the same clock confirm compares it with. */
const INSERT_PROPOSAL_SQL = `
  INSERT INTO order_proposals (user_id, total_cents, expires_at)
  VALUES ($1, $2, now() + make_interval(mins => $3))
  RETURNING id, status, total_cents, expires_at`;

const INSERT_PROPOSAL_ITEMS_SQL = `
  INSERT INTO order_proposal_items (proposal_id, product_id, quantity, unit_price_cents)
  SELECT $1, product_id, quantity, unit_price_cents
  FROM unnest($2::uuid[], $3::int[], $4::int[]) AS t(product_id, quantity, unit_price_cents)`;

interface ProductRow {
  id: string;
  name: string;
  price_cents: number;
  stock: number;
  is_active: boolean;
}

@Injectable()
export class ProposalsService {
  constructor(private readonly dataSource: DataSource) {}

  /**
   * Creates a proposal at the current prices (called by the chat's propose_order tool).
   * It never touches stock: quantities above stock only produce warnings; confirm does the real check.
   */
  async create(
    user: AuthUser,
    items: readonly OrderLineInput[],
  ): Promise<ProposalResponse> {
    const lines = mergeAndSortItems(await validatedItems(items));
    return this.dataSource.transaction((manager) =>
      this.createInTransaction(runnerOf(manager), user.id, lines),
    );
  }

  private async createInTransaction(
    runner: QueryRunner,
    userId: string,
    lines: readonly OrderLineInput[],
  ): Promise<ProposalResponse> {
    const products = await queryRows<ProductRow>(
      runner,
      PRODUCTS_FOR_PROPOSAL_SQL,
      [lines.map((line) => line.productId)],
    );
    const items = lines.map((line) =>
      proposalItem(
        line,
        products.find((p) => p.id === line.productId),
      ),
    );
    const totalCents = orderTotalCents(
      items.map((item) => ({
        quantity: item.quantity,
        unitPriceCents: item.unit_price_cents,
      })),
    );

    const [proposal] = await queryRows<ProposalRow>(
      runner,
      INSERT_PROPOSAL_SQL,
      [userId, totalCents, PROPOSAL_TTL_MINUTES],
    );
    if (!proposal) {
      throw new Error('INSERT INTO order_proposals returned no row');
    }
    await queryRows(runner, INSERT_PROPOSAL_ITEMS_SQL, [
      proposal.id,
      items.map((item) => item.product_id),
      items.map((item) => item.quantity),
      items.map((item) => item.unit_price_cents),
    ]);
    return new ProposalResponse(proposal, items);
  }
}

/** Same rules as POST /orders (PlaceOrderDto): 1–50 lines, quantity 1–100, UUIDs (X11). */
async function validatedItems(
  items: readonly OrderLineInput[],
): Promise<OrderLineInput[]> {
  const dto = plainToInstance(PlaceOrderDto, { items });
  const errors = await validate(dto, {
    whitelist: true,
    forbidNonWhitelisted: true,
  });
  if (errors.length > 0) {
    throw new ValidationError(toFieldErrors(errors));
  }
  return dto.items;
}

/** Snapshots the current DB price; a missing or inactive product stops the whole proposal. */
function proposalItem(
  line: OrderLineInput,
  product: ProductRow | undefined,
): ProposalItemRow {
  if (!product) {
    throw new ProductNotFoundError(line.productId);
  }
  if (!product.is_active) {
    throw new ProductUnavailableError(line.productId);
  }
  return {
    product_id: product.id,
    product_name: product.name,
    quantity: line.quantity,
    unit_price_cents: product.price_cents,
    available_stock: product.stock,
  };
}
