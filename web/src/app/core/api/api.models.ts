/** Types mirror the API response DTOs (architecture §5, F1–F3 specs). */
export type UserRole = 'ADMIN' | 'CUSTOMER';

export interface AuthUser {
  id: string;
  email: string;
  role: UserRole;
}

export interface TokenResponse {
  token: string;
}

export interface CursorPage<T> {
  data: T[];
  nextCursor: string | null;
}

export interface Product {
  id: string;
  name: string;
  description: string | null;
  priceCents: number;
  stock: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export type OrderStatus = 'CREATED';

export interface OrderItem {
  productId: string;
  productName: string;
  quantity: number;
  unitPriceCents: number;
  lineTotalCents: number;
}

export interface Order {
  id: string;
  userId: string;
  status: OrderStatus;
  totalCents: number;
  createdAt: string;
  items: OrderItem[];
}

export interface PlaceOrderItem {
  productId: string;
  quantity: number;
}
