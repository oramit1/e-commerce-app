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

/** POST /products. Stock is the initial value only; later changes go through stock adjustments. */
export interface CreateProductBody {
  name: string;
  description?: string;
  priceCents: number;
  stock: number;
}

/** PATCH /products/:id. Only changed fields; `description: null` clears it. Never `stock`. */
export interface UpdateProductBody {
  name?: string;
  description?: string | null;
  priceCents?: number;
  isActive?: boolean;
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

/** POST /chat (F7). History is plain text only: never ids, products or proposals. */
export type ChatRole = 'user' | 'assistant';

export interface ChatMessageDto {
  role: ChatRole;
  content: string;
}

/** A product as the assistant saw it (active only). */
export interface ChatProduct {
  productId: string;
  name: string;
  description: string | null;
  priceCents: number;
  priceFormatted: string;
  stock: number;
}

export type ProposalStatus = 'OPEN' | 'CONFIRMED' | 'CANCELLED';

export interface ProposalItem {
  productId: string;
  productName: string;
  quantity: number;
  /** The price the customer is shown; confirm buys only at this price. */
  unitPriceCents: number;
  lineTotalCents: number;
  availableStock: number;
}

/** Architecture §8.2. The proposal card is built only from this, never from the reply text. */
export interface ProposalResponse {
  id: string;
  status: ProposalStatus;
  expiresAt: string;
  totalCents: number;
  totalFormatted: string;
  items: ProposalItem[];
  warnings: string[];
}

export interface ChatResponse {
  reply: string;
  products?: ChatProduct[];
  proposal?: ProposalResponse;
}

/** What the assistant is doing while a reply streams (POST /chat/stream `status` events). */
export type ChatStep = 'thinking' | 'searching_products' | 'checking_orders' | 'preparing_proposal';

/** The API error shape, as sent inside a stream's `error` event. */
export interface ApiErrorBody {
  code: string;
  message: string;
  details?: unknown;
}

/** One event of POST /chat/stream, in order; `done` or `error` ends the stream. */
export type ChatStreamEvent =
  | { type: 'status'; step: ChatStep }
  /** The full current list: replaces earlier ones. */
  | { type: 'products'; products: ChatProduct[] }
  | { type: 'proposal'; proposal: ProposalResponse }
  | { type: 'delta'; text: string }
  /** All the turn's text, joined. */
  | { type: 'done'; reply: string }
  | { type: 'error'; error: ApiErrorBody };
