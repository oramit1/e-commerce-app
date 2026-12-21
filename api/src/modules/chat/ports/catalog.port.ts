import type { AuthUser } from '../../../common/auth/auth-user.js';

export const CATALOG_PORT = Symbol('CATALOG_PORT');

/** What the assistant may know about a product (no timestamps, no is_active). */
export interface CatalogProduct {
  id: string;
  name: string;
  description: string | null;
  priceCents: number;
  stock: number;
}

/** Read-only catalog access for the chat tools. Active products only. */
export interface CatalogPort {
  search(query: string, maxPriceCents?: number): Promise<CatalogProduct[]>;
  /** null when the product does not exist or is not visible to this user. */
  getById(user: AuthUser, productId: string): Promise<CatalogProduct | null>;
}
