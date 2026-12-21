import { Injectable } from '@nestjs/common';
import { DataSource, type EntityManager, type QueryRunner } from 'typeorm';
import type { AuthUser } from '../../common/auth/auth-user.js';
import { queryRows, queryRowsOnce } from '../../common/database/query-rows.js';
import { withTransactionRetry } from '../../common/database/transaction-retry.js';
import {
  InsufficientStockError,
  NotFoundError,
  ProductNotFoundError,
  ProductUnavailableError,
  ValidationError,
  type AppError,
} from '../../common/errors/app-error.js';
import {
  CURSOR_CREATED_AT_SQL,
  decodeCursor,
  encodeCursor,
} from '../../common/pagination/cursor.js';
import {
  DEFAULT_PAGE_LIMIT,
  toCursorPage,
  type CursorPage,
} from '../../common/pagination/cursor-page.js';
import { UserRole } from '../users/entities/user-role.enum.js';
import type { ListOrdersQuery } from './dto/list-orders.query.js';
import {
  OrderResponse,
  type OrderItemRow,
  type OrderRow,
} from './dto/order.response.js';
import type { PlaceOrderDto } from './dto/place-order.dto.js';
import { mergeAndSortItems, type OrderLineInput } from './order-items.js';
import { ORDER_TOTAL_TOO_LARGE, PG_INTEGER_MAX } from './orders.constants.js';

/**
 * The heart of the app. Under READ COMMITTED, if another transaction holds this row, the UPDATE
 * waits and then re-checks the WHERE against the newly committed row. The second buyer of the
 * last unit therefore sees stock = 0 and gets no row back. No SELECT ... FOR UPDATE needed.
 */
const RESERVE_STOCK_SQL = `
  UPDATE products
  SET stock = stock - $2, updated_at = now()
  WHERE id = $1 AND is_active = true AND stock >= $2
  RETURNING id, name, price_cents`;

/** Runs only after the transaction rolled back, to pick the error. It never decides a sale. */
const PRODUCT_STATE_SQL = `SELECT is_active, stock FROM products WHERE id = $1`;

const INSERT_ORDER_SQL = `
  INSERT INTO orders (user_id, total_cents) VALUES ($1, $2)
  RETURNING id, user_id, status, total_cents, created_at`;

/** One statement for all lines; the SQL text is the same whatever the number of items. */
const INSERT_ORDER_ITEMS_SQL = `
  INSERT INTO order_items (order_id, product_id, quantity, unit_price_cents)
  SELECT $1, product_id, quantity, unit_price_cents
  FROM unnest($2::uuid[], $3::int[], $4::int[]) AS t(product_id, quantity, unit_price_cents)`;

const LIST_ORDERS_SQL = `
  SELECT id, user_id, status, total_cents, created_at,
         ${CURSOR_CREATED_AT_SQL} AS cursor_created_at
  FROM orders
  WHERE ($1::uuid IS NULL OR user_id = $1::uuid)
    AND ($2::timestamptz IS NULL OR (created_at, id) < ($2::timestamptz, $3::uuid))
  ORDER BY created_at DESC, id DESC
  LIMIT $4`;

const GET_ORDER_SQL = `
  SELECT id, user_id, status, total_cents, created_at
  FROM orders
  WHERE id = $1 AND ($2::uuid IS NULL OR user_id = $2::uuid)`;

/** Items for a whole page in one query (no N+1). No is_active filter: history stays complete (P8). */
const ITEMS_FOR_ORDERS_SQL = `
  SELECT oi.order_id, oi.product_id, p.name AS product_name, oi.quantity, oi.unit_price_cents
  FROM order_items oi
  JOIN products p ON p.id = oi.product_id
  WHERE oi.order_id = ANY($1::uuid[])
  ORDER BY oi.order_id, oi.product_id`;

const ORDER_NOT_FOUND_MESSAGE = 'Order not found';

interface ReservedRow {
  id: string;
  name: string;
  price_cents: number;
}

interface ProductStateRow {
  is_active: boolean;
  stock: number;
}

interface OrderPageRow extends OrderRow {
  cursor_created_at: string;
}

/** Thrown inside the transaction to force a rollback; translated to a client error afterwards. */
class StockReservationFailed extends Error {
  constructor(
    readonly productId: string,
    readonly requested: number,
  ) {
    super(`Could not reserve ${requested} of product ${productId}`);
  }
}

@Injectable()
export class OrdersService {
  constructor(private readonly dataSource: DataSource) {}

  async placeOrder(user: AuthUser, dto: PlaceOrderDto): Promise<OrderResponse> {
    const lines = mergeAndSortItems(dto.items);
    try {
      return await withTransactionRetry(() =>
        this.dataSource.transaction((manager) =>
          this.placeInTransaction(runnerOf(manager), user.id, lines),
        ),
      );
    } catch (error) {
      if (error instanceof StockReservationFailed) {
        throw await this.explainReservationFailure(error);
      }
      throw error;
    }
  }

  async list(
    query: ListOrdersQuery,
    user: AuthUser,
  ): Promise<CursorPage<OrderResponse>> {
    const limit = query.limit ?? DEFAULT_PAGE_LIMIT;
    const cursor =
      query.cursor === undefined ? null : decodeCursor(query.cursor);
    // Customers: always their own orders, whatever userId they send (A3).
    const userFilter = isAdmin(user) ? (query.userId ?? null) : user.id;

    const rows = await queryRowsOnce<OrderPageRow>(
      this.dataSource,
      LIST_ORDERS_SQL,
      [userFilter, cursor?.createdAt ?? null, cursor?.id ?? null, limit + 1],
    );
    const page = rows.slice(0, limit);
    const itemsByOrder = await this.loadItems(page.map((row) => row.id));

    return toCursorPage(
      rows,
      limit,
      (row) => new OrderResponse(row, itemsByOrder.get(row.id) ?? []),
      (row) => encodeCursor({ createdAt: row.cursor_created_at, id: row.id }),
    );
  }

  /** Someone else's order is a 404, not a 403, so its existence is not revealed (A2). */
  async getById(id: string, user: AuthUser): Promise<OrderResponse> {
    const ownerFilter = isAdmin(user) ? null : user.id;
    const [row] = await queryRowsOnce<OrderRow>(
      this.dataSource,
      GET_ORDER_SQL,
      [id, ownerFilter],
    );
    if (!row) {
      throw new NotFoundError(ORDER_NOT_FOUND_MESSAGE);
    }
    const itemsByOrder = await this.loadItems([row.id]);
    return new OrderResponse(row, itemsByOrder.get(row.id) ?? []);
  }

  private async placeInTransaction(
    runner: QueryRunner,
    userId: string,
    lines: readonly OrderLineInput[],
  ): Promise<OrderResponse> {
    const items: OrderItemRow[] = [];
    for (const line of lines) {
      const [reserved] = await queryRows<ReservedRow>(
        runner,
        RESERVE_STOCK_SQL,
        [line.productId, line.quantity],
      );
      if (!reserved) {
        throw new StockReservationFailed(line.productId, line.quantity);
      }
      items.push({
        order_id: '',
        product_id: reserved.id,
        product_name: reserved.name,
        quantity: line.quantity,
        // The price comes from the row we just locked, never from the client (C8).
        unit_price_cents: reserved.price_cents,
      });
    }

    const totalCents = items.reduce(
      (sum, item) => sum + item.quantity * item.unit_price_cents,
      0,
    );
    if (totalCents > PG_INTEGER_MAX) {
      throw new ValidationError([
        { field: 'items', messages: [ORDER_TOTAL_TOO_LARGE] },
      ]);
    }

    const [order] = await queryRows<OrderRow>(runner, INSERT_ORDER_SQL, [
      userId,
      totalCents,
    ]);
    if (!order) {
      throw new Error('INSERT INTO orders returned no row');
    }
    await queryRows(runner, INSERT_ORDER_ITEMS_SQL, [
      order.id,
      items.map((item) => item.product_id),
      items.map((item) => item.quantity),
      items.map((item) => item.unit_price_cents),
    ]);
    return new OrderResponse(
      order,
      items.map((item) => ({ ...item, order_id: order.id })),
    );
  }

  private async explainReservationFailure(
    failure: StockReservationFailed,
  ): Promise<AppError> {
    const { productId, requested } = failure;
    const [product] = await queryRowsOnce<ProductStateRow>(
      this.dataSource,
      PRODUCT_STATE_SQL,
      [productId],
    );
    if (!product) {
      return new ProductNotFoundError(productId);
    }
    if (!product.is_active) {
      return new ProductUnavailableError(productId);
    }
    return new InsufficientStockError({
      productId,
      requested,
      available: product.stock,
    });
  }

  private async loadItems(
    orderIds: string[],
  ): Promise<Map<string, OrderItemRow[]>> {
    const byOrder = new Map<string, OrderItemRow[]>();
    if (orderIds.length === 0) {
      return byOrder;
    }
    const rows = await queryRowsOnce<OrderItemRow>(
      this.dataSource,
      ITEMS_FOR_ORDERS_SQL,
      [orderIds],
    );
    for (const row of rows) {
      const items = byOrder.get(row.order_id) ?? [];
      items.push(row);
      byOrder.set(row.order_id, items);
    }
    return byOrder;
  }
}

function isAdmin(user: AuthUser): boolean {
  return user.role === UserRole.ADMIN;
}

/** dataSource.transaction always provides a manager bound to the transaction's query runner. */
function runnerOf(manager: EntityManager): QueryRunner {
  if (!manager.queryRunner) {
    throw new Error('Transaction manager has no query runner');
  }
  return manager.queryRunner;
}
