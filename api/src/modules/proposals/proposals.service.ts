import { Injectable } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { DataSource, type QueryRunner } from 'typeorm';
import type { AuthUser } from '../../common/auth/auth-user.js';
import { queryRows, queryRowsOnce } from '../../common/database/query-rows.js';
import { withTransactionRetry } from '../../common/database/transaction-retry.js';
import {
  ProductNotFoundError,
  ProductUnavailableError,
  ValidationError,
} from '../../common/errors/app-error.js';
import { toFieldErrors } from '../../common/errors/validation-errors.js';
import { PlaceOrderDto } from '../orders/dto/place-order.dto.js';
import type { OrderResponse } from '../orders/dto/order.response.js';
import {
  mergeAndSortItems,
  type OrderLineInput,
} from '../orders/order-items.js';
import {
  StockReservationFailed,
  explainReservationFailure,
  orderTotalCents,
  reserveAndInsertOrder,
  runnerOf,
} from '../orders/order-placement.js';
import { OrdersService } from '../orders/orders.service.js';
import {
  ProposalResponse,
  type ProposalItemRow,
  type ProposalRow,
} from './dto/proposal.response.js';
import {
  cancelledProposalAfterFailedCancel,
  existingOrderIdAfterFailedClaim,
  type ProposalStateRow,
} from './proposal-outcomes.js';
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

/**
 * Claims the proposal and locks its row: a concurrent confirm or cancel waits here, then re-checks
 * the WHERE against the committed row and finds status <> 'OPEN' (X2). It sets only confirmed_at:
 * the CHECK needs status = 'CONFIRMED' and order_id to change together, and a CHECK can't be deferred.
 */
const CLAIM_PROPOSAL_SQL = `
  UPDATE order_proposals SET confirmed_at = now()
  WHERE id = $1 AND user_id = $2 AND status = 'OPEN' AND expires_at > now()
  RETURNING id`;

/** Sorted by product_id: the same lock order as every cart order, so they queue instead of deadlocking. */
const PROPOSAL_LINES_SQL = `
  SELECT product_id, quantity, unit_price_cents
  FROM order_proposal_items
  WHERE proposal_id = $1
  ORDER BY product_id`;

/** One statement, so the CHECK sees status = 'CONFIRMED' and order_id arrive together. */
const FINISH_CONFIRM_SQL = `
  UPDATE order_proposals SET status = 'CONFIRMED', order_id = $2
  WHERE id = $1`;

/** Only an open proposal can be cancelled; an expired open one too (nothing to lose). */
const CANCEL_PROPOSAL_SQL = `
  UPDATE order_proposals SET status = 'CANCELLED'
  WHERE id = $1 AND user_id = $2 AND status = 'OPEN'
  RETURNING id, status, total_cents, expires_at`;

const PROPOSAL_STATE_SQL = `
  SELECT id, user_id, status, total_cents, expires_at, order_id,
         expires_at <= now() AS expired
  FROM order_proposals
  WHERE id = $1`;

/** No is_active filter: a proposal keeps showing its products even after one is deactivated. */
const PROPOSAL_ITEMS_SQL = `
  SELECT i.product_id, p.name AS product_name, i.quantity, i.unit_price_cents,
         p.stock AS available_stock
  FROM order_proposal_items i
  JOIN products p ON p.id = i.product_id
  WHERE i.proposal_id = $1
  ORDER BY i.product_id`;

interface ProposalLineRow {
  product_id: string;
  quantity: number;
  unit_price_cents: number;
}

export interface ConfirmResult {
  order: OrderResponse;
  /** false when the proposal had already been confirmed: the same order, answered with 200. */
  created: boolean;
}

/** Thrown inside the transaction when the claim finds no row; explained after the rollback. */
class ProposalClaimFailed extends Error {
  constructor(readonly proposalId: string) {
    super(`Could not claim proposal ${proposalId}`);
  }
}

interface ProductRow {
  id: string;
  name: string;
  price_cents: number;
  stock: number;
  is_active: boolean;
}

@Injectable()
export class ProposalsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly ordersService: OrdersService,
  ) {}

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

  /**
   * Turns an open proposal into an order at exactly the proposal's prices, all or nothing.
   * Any failure rolls back the whole transaction, so the proposal stays OPEN and stock is unchanged.
   */
  async confirm(id: string, user: AuthUser): Promise<ConfirmResult> {
    try {
      const order = await withTransactionRetry(() =>
        this.dataSource.transaction((manager) =>
          this.confirmInTransaction(runnerOf(manager), id, user.id),
        ),
      );
      return { order, created: true };
    } catch (error) {
      if (error instanceof ProposalClaimFailed) {
        return this.existingOrderAfterFailedClaim(id, user);
      }
      if (error instanceof StockReservationFailed) {
        throw await explainReservationFailure(this.dataSource, error);
      }
      throw error;
    }
  }

  /** Idempotent: cancelling a cancelled proposal answers 200 with it again. */
  async cancel(id: string, user: AuthUser): Promise<ProposalResponse> {
    const [cancelled] = await queryRowsOnce<ProposalRow>(
      this.dataSource,
      CANCEL_PROPOSAL_SQL,
      [id, user.id],
    );
    const proposal =
      cancelled ??
      cancelledProposalAfterFailedCancel(await this.readState(id), user.id);
    return new ProposalResponse(proposal, await this.loadItems(proposal.id));
  }

  private async confirmInTransaction(
    runner: QueryRunner,
    id: string,
    userId: string,
  ): Promise<OrderResponse> {
    const [claimed] = await queryRows<{ id: string }>(
      runner,
      CLAIM_PROPOSAL_SQL,
      [id, userId],
    );
    if (!claimed) {
      throw new ProposalClaimFailed(id);
    }
    const proposalLines = await queryRows<ProposalLineRow>(
      runner,
      PROPOSAL_LINES_SQL,
      [id],
    );
    const order = await reserveAndInsertOrder(
      runner,
      userId,
      proposalLines.map((line) => ({
        productId: line.product_id,
        quantity: line.quantity,
      })),
      new Map(
        proposalLines.map((line) => [line.product_id, line.unit_price_cents]),
      ),
    );
    await queryRows(runner, FINISH_CONFIRM_SQL, [id, order.id]);
    return order;
  }

  private async existingOrderAfterFailedClaim(
    id: string,
    user: AuthUser,
  ): Promise<ConfirmResult> {
    const orderId = existingOrderIdAfterFailedClaim(
      await this.readState(id),
      user.id,
    );
    return {
      order: await this.ordersService.getById(orderId, user),
      created: false,
    };
  }

  private async readState(id: string): Promise<ProposalStateRow | undefined> {
    const [state] = await queryRowsOnce<ProposalStateRow>(
      this.dataSource,
      PROPOSAL_STATE_SQL,
      [id],
    );
    return state;
  }

  private loadItems(proposalId: string): Promise<ProposalItemRow[]> {
    return queryRowsOnce<ProposalItemRow>(this.dataSource, PROPOSAL_ITEMS_SQL, [
      proposalId,
    ]);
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
