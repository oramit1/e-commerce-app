import type { OrderStatus } from '../entities/order-status.enum.js';

export interface OrderRow {
  id: string;
  user_id: string;
  status: OrderStatus;
  total_cents: number;
  created_at: Date;
}

export interface OrderItemRow {
  order_id: string;
  product_id: string;
  product_name: string;
  quantity: number;
  unit_price_cents: number;
}

export class OrderItemResponse {
  readonly productId: string;
  readonly productName: string;
  readonly quantity: number;
  /** Snapshot taken when the order was placed, never the current product price. */
  readonly unitPriceCents: number;
  readonly lineTotalCents: number;

  constructor(row: OrderItemRow) {
    this.productId = row.product_id;
    this.productName = row.product_name;
    this.quantity = row.quantity;
    this.unitPriceCents = row.unit_price_cents;
    this.lineTotalCents = row.quantity * row.unit_price_cents;
  }
}

export class OrderResponse {
  readonly id: string;
  readonly userId: string;
  readonly status: OrderStatus;
  readonly totalCents: number;
  readonly createdAt: string;
  readonly items: OrderItemResponse[];

  constructor(row: OrderRow, items: readonly OrderItemRow[]) {
    this.id = row.id;
    this.userId = row.user_id;
    this.status = row.status;
    this.totalCents = row.total_cents;
    this.createdAt = row.created_at.toISOString();
    this.items = items.map((item) => new OrderItemResponse(item));
  }
}
