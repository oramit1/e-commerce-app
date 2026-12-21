import type { Product, UpdateProductBody } from '../../../core/api/api.models';

/** Mirrors the API's limits (products.constants.ts) so most mistakes never leave the browser. */
export const PRODUCT_NAME_MAX_LENGTH = 200;
export const PRODUCT_DESCRIPTION_MAX_LENGTH = 2000;
export const PRODUCT_MAX_PRICE_CENTS = 10_000_000;
export const PRODUCT_MAX_STOCK = 1_000_000;
export const STOCK_ADJUSTMENT_MAX_ABS_DELTA = 100_000;

export interface ProductFormValues {
  name: string;
  description: string;
  priceCents: number;
}

/**
 * Only the fields that actually changed (M2: an empty PATCH is a 400, so the UI never sends one).
 * Text is compared trimmed; an emptied description becomes `null`, which clears it.
 */
export function productChanges(original: Product, values: ProductFormValues): UpdateProductBody {
  const changes: UpdateProductBody = {};
  const name = values.name.trim();
  const description = values.description.trim() || null;
  if (name !== original.name) changes.name = name;
  if (description !== (original.description?.trim() || null)) changes.description = description;
  if (values.priceCents !== original.priceCents) changes.priceCents = values.priceCents;
  return changes;
}

/** Why a stock change can't be sent, or `null` if it can. Mirrors the API rules (M4, C6). */
export function stockDeltaError(currentStock: number, delta: number | null): string | null {
  if (delta === null || !Number.isInteger(delta)) return 'Enter a whole number';
  if (delta === 0) return 'Enter a change other than 0';
  if (Math.abs(delta) > STOCK_ADJUSTMENT_MAX_ABS_DELTA) {
    return 'Change at most 100,000 units at a time';
  }
  if (currentStock + delta < 0) return `Stock can't go below 0 (current: ${currentStock})`;
  return null;
}

/** The "New: Y" preview in the stock dialog. */
export function stockAfter(currentStock: number, delta: number | null): number {
  return delta !== null && Number.isInteger(delta) ? currentStock + delta : currentStock;
}

/** Maps API field names to form control names (the price field is typed in ₪, sent as cents). */
export const API_FIELD_TO_CONTROL: Record<string, string> = {
  name: 'name',
  description: 'description',
  priceCents: 'price',
  stock: 'stock',
  delta: 'delta',
};
