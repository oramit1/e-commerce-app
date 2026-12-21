import type { AuthUser } from '../../../common/auth/auth-user.js';
import type { OrderResponse } from '../../orders/dto/order.response.js';
import type { OrderSummary } from '../../orders/orders.service.js';

export const ORDERS_PORT = Symbol('ORDERS_PORT');

export interface OrderListOptions {
  limit: number;
  /** `YYYY-MM-DD` in ASSISTANT_TIME_ZONE, both days included. */
  from?: string;
  to?: string;
}

/** Read-only access to the current user's own orders. There is no way to name another user. */
export interface OrdersPort {
  listMine(user: AuthUser, options: OrderListOptions): Promise<OrderResponse[]>;
  /** null for a missing order and for someone else's order alike (S2). */
  getMine(user: AuthUser, orderId: string): Promise<OrderResponse | null>;
  summarizeMine(
    user: AuthUser,
    from: string,
    to: string,
  ): Promise<OrderSummary>;
}
