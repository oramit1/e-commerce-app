import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import type { AuthUser } from '../../common/auth/auth-user.js';
import { queryRowsOnce } from '../../common/database/query-rows.js';
import { withTransactionRetry } from '../../common/database/transaction-retry.js';
import { NotFoundError } from '../../common/errors/app-error.js';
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
import { mergeAndSortItems } from './order-items.js';
import {
  StockReservationFailed,
  explainReservationFailure,
  reserveAndInsertOrder,
  runnerOf,
} from './order-placement.js';

const LIST_ORDERS_SQL = `
  SELECT id, user_id, status, total_cents, created_at,
         ${CURSOR_CREATED_AT_SQL} AS cursor_created_at
  FROM orders
  WHERE ($1::uuid IS NULL OR user_id = $1::uuid)
    AND ($2::timestamptz IS NULL OR (created_at, id) < ($2::timestamptz, $3::uuid))
    AND ($5::date IS NULL OR created_at >= ($5::date)::timestamp AT TIME ZONE $7::text)
    AND ($6::date IS NULL OR created_at < ($6::date + 1)::timestamp AT TIME ZONE $7::text)
  ORDER BY created_at DESC, id DESC
  LIMIT $4`;

/**
 * Count and sum in SQL, never in the model (S10). The SUM of INTEGERs is a BIGINT, which node-postgres
 * returns as a string. Days are whole local days: [from 00:00, to + 1 day 00:00) in the given zone.
 */
const SUMMARIZE_ORDERS_SQL = `
  SELECT count(*)::int AS order_count, COALESCE(sum(total_cents), 0)::bigint AS total_cents
  FROM orders
  WHERE user_id = $1
    AND created_at >= ($2::date)::timestamp AT TIME ZONE $4::text
    AND created_at < ($3::date + 1)::timestamp AT TIME ZONE $4::text`;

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

/** Whole local days (`YYYY-MM-DD`, both included) in an IANA time zone such as Asia/Jerusalem. */
export interface OrderDateRange {
  from?: string;
  to?: string;
  timeZone: string;
}

export interface OrderSummary {
  orderCount: number;
  totalCents: number;
}

interface OrderSummaryRow {
  order_count: number;
  total_cents: string;
}

interface OrderPageRow extends OrderRow {
  cursor_created_at: string;
}

@Injectable()
export class OrdersService {
  constructor(private readonly dataSource: DataSource) {}

  async placeOrder(user: AuthUser, dto: PlaceOrderDto): Promise<OrderResponse> {
    const lines = mergeAndSortItems(dto.items);
    try {
      return await withTransactionRetry(() =>
        this.dataSource.transaction((manager) =>
          reserveAndInsertOrder(runnerOf(manager), user.id, lines),
        ),
      );
    } catch (error) {
      if (error instanceof StockReservationFailed) {
        throw await explainReservationFailure(this.dataSource, error);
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
      [
        userFilter,
        cursor?.createdAt ?? null,
        cursor?.id ?? null,
        limit + 1,
        null,
        null,
        null,
      ],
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

  /** The user's own newest orders, optionally within local days. Used by the chat assistant. */
  async listOwn(
    user: AuthUser,
    limit: number,
    range: OrderDateRange,
  ): Promise<OrderResponse[]> {
    const rows = await queryRowsOnce<OrderPageRow>(
      this.dataSource,
      LIST_ORDERS_SQL,
      [
        user.id,
        null,
        null,
        limit,
        range.from ?? null,
        range.to ?? null,
        range.timeZone,
      ],
    );
    const itemsByOrder = await this.loadItems(rows.map((row) => row.id));
    return rows.map(
      (row) => new OrderResponse(row, itemsByOrder.get(row.id) ?? []),
    );
  }

  /** Count and total of the user's own orders over whole local days, in one query. */
  async summarize(
    user: AuthUser,
    range: Required<OrderDateRange>,
  ): Promise<OrderSummary> {
    const [row] = await queryRowsOnce<OrderSummaryRow>(
      this.dataSource,
      SUMMARIZE_ORDERS_SQL,
      [user.id, range.from, range.to, range.timeZone],
    );
    return {
      orderCount: row?.order_count ?? 0,
      // Exact as a JS number: far below 2^53 for any real history.
      totalCents: Number(row?.total_cents ?? 0),
    };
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
