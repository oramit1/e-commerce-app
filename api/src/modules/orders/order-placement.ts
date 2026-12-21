import type { DataSource, EntityManager, QueryRunner } from 'typeorm';
import { queryRows, queryRowsOnce } from '../../common/database/query-rows.js';
import {
  InsufficientStockError,
  PriceChangedError,
  ProductNotFoundError,
  ProductUnavailableError,
  ValidationError,
  type AppError,
} from '../../common/errors/app-error.js';
import {
  OrderResponse,
  type OrderItemRow,
  type OrderRow,
} from './dto/order.response.js';
import type { OrderLineInput } from './order-items.js';
import { ORDER_TOTAL_TOO_LARGE, PG_INTEGER_MAX } from './orders.constants.js';

/**
 * The heart of the app, shared by POST /orders and proposal confirm. Under READ COMMITTED, if
 * another transaction holds this row, the UPDATE waits and then re-checks the WHERE against the
 * newly committed row. The second buyer of the last unit therefore sees stock = 0 and gets no row
 * back. No SELECT ... FOR UPDATE needed. $3 is NULL for a cart order; for a proposal it is the
 * price the customer saw, so stock and price are checked in the same atomic statement.
 */
const RESERVE_STOCK_SQL = `
  UPDATE products
  SET stock = stock - $2, updated_at = now()
  WHERE id = $1 AND is_active = true AND stock >= $2
    AND ($3::int IS NULL OR price_cents = $3::int)
  RETURNING id, name, price_cents`;

/** Runs only after the transaction rolled back, to pick the error. It never decides a sale. */
const PRODUCT_STATE_SQL = `SELECT is_active, stock, price_cents FROM products WHERE id = $1`;

const INSERT_ORDER_SQL = `
  INSERT INTO orders (user_id, total_cents) VALUES ($1, $2)
  RETURNING id, user_id, status, total_cents, created_at`;

/** One statement for all lines; the SQL text is the same whatever the number of items. */
const INSERT_ORDER_ITEMS_SQL = `
  INSERT INTO order_items (order_id, product_id, quantity, unit_price_cents)
  SELECT $1, product_id, quantity, unit_price_cents
  FROM unnest($2::uuid[], $3::int[], $4::int[]) AS t(product_id, quantity, unit_price_cents)`;

interface ReservedRow {
  id: string;
  name: string;
  price_cents: number;
}

export interface ProductStateRow {
  is_active: boolean;
  stock: number;
  price_cents: number;
}

/** Thrown inside the transaction to force a rollback; translated to a client error afterwards. */
export class StockReservationFailed extends Error {
  constructor(
    readonly productId: string,
    readonly requested: number,
    /** Set when buying at a fixed price (a proposal); null for a cart order. */
    readonly expectedPriceCents: number | null,
  ) {
    super(`Could not reserve ${requested} of product ${productId}`);
  }
}

/** Sum of quantity × unit price; rejects totals that do not fit orders.total_cents (INTEGER). */
export function orderTotalCents(
  lines: readonly { quantity: number; unitPriceCents: number }[],
): number {
  const totalCents = lines.reduce(
    (sum, line) => sum + line.quantity * line.unitPriceCents,
    0,
  );
  if (totalCents > PG_INTEGER_MAX) {
    throw new ValidationError([
      { field: 'items', messages: [ORDER_TOTAL_TOO_LARGE] },
    ]);
  }
  return totalCents;
}

/**
 * Reserves stock for every line and inserts the order, inside the caller's transaction.
 * `lines` must already be merged and sorted by productId (mergeAndSortItems) so that every
 * transaction locks product rows in the same order. With `expectedPrices` (productId → cents),
 * a line is bought only at exactly that price. Throws StockReservationFailed on the first line
 * that cannot be reserved; the caller's transaction then rolls back everything.
 */
export async function reserveAndInsertOrder(
  runner: QueryRunner,
  userId: string,
  lines: readonly OrderLineInput[],
  expectedPrices?: ReadonlyMap<string, number>,
): Promise<OrderResponse> {
  const items: OrderItemRow[] = [];
  for (const line of lines) {
    const expectedPriceCents = expectedPrices?.get(line.productId) ?? null;
    const [reserved] = await queryRows<ReservedRow>(runner, RESERVE_STOCK_SQL, [
      line.productId,
      line.quantity,
      expectedPriceCents,
    ]);
    if (!reserved) {
      throw new StockReservationFailed(
        line.productId,
        line.quantity,
        expectedPriceCents,
      );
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

  const totalCents = orderTotalCents(
    items.map((item) => ({
      quantity: item.quantity,
      unitPriceCents: item.unit_price_cents,
    })),
  );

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

/** Call after the rollback: one read of the product picks the client error. */
export async function explainReservationFailure(
  dataSource: DataSource,
  failure: StockReservationFailed,
): Promise<AppError> {
  const [product] = await queryRowsOnce<ProductStateRow>(
    dataSource,
    PRODUCT_STATE_SQL,
    [failure.productId],
  );
  return reservationError(failure, product);
}

/** Checked in this order: not found, unavailable, price changed (fixed-price only), stock. */
export function reservationError(
  failure: StockReservationFailed,
  product: ProductStateRow | undefined,
): AppError {
  const { productId, requested, expectedPriceCents } = failure;
  if (!product) {
    return new ProductNotFoundError(productId);
  }
  if (!product.is_active) {
    return new ProductUnavailableError(productId);
  }
  if (
    expectedPriceCents !== null &&
    product.price_cents !== expectedPriceCents
  ) {
    return new PriceChangedError({
      productId,
      oldPriceCents: expectedPriceCents,
      newPriceCents: product.price_cents,
    });
  }
  return new InsufficientStockError({
    productId,
    requested,
    available: product.stock,
  });
}

/** dataSource.transaction always provides a manager bound to the transaction's query runner. */
export function runnerOf(manager: EntityManager): QueryRunner {
  if (!manager.queryRunner) {
    throw new Error('Transaction manager has no query runner');
  }
  return manager.queryRunner;
}
