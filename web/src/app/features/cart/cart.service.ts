import { Injectable, computed, inject, signal } from '@angular/core';
import type { Product } from '../../core/api/api.models';
import { SafeStorage } from '../../core/storage/safe-storage';

/** Mirrors the API's per-line limit (orders: quantity 1–100). */
export const MAX_QUANTITY_PER_PRODUCT = 100;
const STORAGE_PREFIX = 'stockwise.cart.';

/** Set after a failed order (U1) or a refresh; sold-out/unavailable lines block checkout. */
export type CartLineIssue = 'low-stock' | 'sold-out' | 'unavailable';

export interface CartLine {
  productId: string;
  name: string;
  unitPriceCents: number;
  quantity: number;
  /** Last known available stock; caps the quantity stepper. */
  stock: number;
  issue: CartLineIssue | null;
}

export function maxQuantity(stock: number): number {
  return Math.max(0, Math.min(stock, MAX_QUANTITY_PER_PRODUCT));
}

/** Signal-based cart, saved per user so two accounts on one browser never share a cart. */
@Injectable({ providedIn: 'root' })
export class CartService {
  private readonly storage = inject(SafeStorage);
  private readonly state = signal<CartLine[]>([]);
  private userId: string | null = null;

  readonly lines = this.state.asReadonly();
  readonly itemCount = computed(() => this.state().reduce((sum, line) => sum + line.quantity, 0));
  readonly totalCents = computed(() =>
    this.state().reduce((sum, line) => sum + line.quantity * line.unitPriceCents, 0),
  );
  readonly isEmpty = computed(() => this.state().length === 0);
  readonly hasBlockingIssue = computed(() =>
    this.state().some((line) => line.issue === 'sold-out' || line.issue === 'unavailable'),
  );
  readonly drawerOpen = signal(false);

  useUser(userId: string | null): void {
    if (userId === this.userId) {
      return;
    }
    this.userId = userId;
    this.state.set(userId ? this.read(userId) : []);
  }

  quantityOf(productId: string): number {
    return this.state().find((line) => line.productId === productId)?.quantity ?? 0;
  }

  canAdd(product: Product): boolean {
    return product.isActive && this.quantityOf(product.id) < maxQuantity(product.stock);
  }

  /** Adds one unit (or increments). Returns false when stock or the 100 limit is reached. */
  add(product: Product): boolean {
    if (!this.canAdd(product)) {
      return false;
    }
    const existing = this.state().some((line) => line.productId === product.id);
    this.update((lines) =>
      existing
        ? lines.map((line) =>
            line.productId === product.id
              ? { ...line, quantity: line.quantity + 1, stock: product.stock }
              : line,
          )
        : [
            ...lines,
            {
              productId: product.id,
              name: product.name,
              unitPriceCents: product.priceCents,
              quantity: 1,
              stock: product.stock,
              issue: null,
            },
          ],
    );
    return true;
  }

  setQuantity(productId: string, quantity: number): void {
    this.updateLine(productId, (line) => ({
      ...line,
      quantity: clamp(Math.trunc(quantity), 1, Math.max(1, maxQuantity(line.stock))),
    }));
  }

  remove(productId: string): void {
    this.update((lines) => lines.filter((line) => line.productId !== productId));
  }

  clear(): void {
    this.update(() => []);
  }

  /** U1: someone bought it first. Cap the line at what's left and label it. */
  markInsufficient(productId: string, available: number): void {
    this.updateLine(productId, (line) =>
      available > 0
        ? {
            ...line,
            stock: available,
            quantity: Math.min(line.quantity, maxQuantity(available)),
            issue: 'low-stock',
          }
        : { ...line, stock: 0, issue: 'sold-out' },
    );
  }

  markUnavailable(productId: string): void {
    this.updateLine(productId, (line) => ({ ...line, issue: 'unavailable' }));
  }

  /** Applies fresh product data (after a failed order) to the matching line. */
  applyProduct(product: Product): void {
    this.updateLine(product.id, (line) => {
      const refreshed = {
        ...line,
        name: product.name,
        unitPriceCents: product.priceCents,
        stock: product.stock,
      };
      if (!product.isActive) return { ...refreshed, issue: 'unavailable' };
      if (product.stock <= 0) return { ...refreshed, issue: 'sold-out' };
      if (line.quantity > maxQuantity(product.stock)) {
        return { ...refreshed, quantity: maxQuantity(product.stock), issue: 'low-stock' };
      }
      return line.issue === 'low-stock' ? refreshed : { ...refreshed, issue: null };
    });
  }

  private updateLine(productId: string, change: (line: CartLine) => CartLine): void {
    this.update((lines) =>
      lines.map((line) => (line.productId === productId ? change(line) : line)),
    );
  }

  private update(change: (lines: CartLine[]) => CartLine[]): void {
    this.state.update(change);
    if (this.userId) {
      this.storage.set(STORAGE_PREFIX + this.userId, JSON.stringify(this.state()));
    }
  }

  private read(userId: string): CartLine[] {
    const raw = this.storage.get(STORAGE_PREFIX + userId);
    if (!raw) {
      return [];
    }
    try {
      const parsed: unknown = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.filter(isCartLine) : [];
    } catch {
      return [];
    }
  }
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

const ISSUES: ReadonlySet<unknown> = new Set(['low-stock', 'sold-out', 'unavailable', null]);

/** Stored data is untrusted (old versions, manual edits): keep only well-formed lines. */
function isCartLine(value: unknown): value is CartLine {
  if (typeof value !== 'object' || value === null) return false;
  const line = value as Record<string, unknown>;
  return (
    typeof line['productId'] === 'string' &&
    typeof line['name'] === 'string' &&
    Number.isInteger(line['unitPriceCents']) &&
    Number.isInteger(line['quantity']) &&
    (line['quantity'] as number) > 0 &&
    Number.isInteger(line['stock']) &&
    ISSUES.has(line['issue'])
  );
}
