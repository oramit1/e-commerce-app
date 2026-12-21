import { ValidationError } from '../../common/errors/app-error.js';
import { MAX_QUANTITY_PER_LINE } from './orders.constants.js';

export interface OrderLineInput {
  productId: string;
  quantity: number;
}

/**
 * Merges duplicate products (O4) and sorts by productId so that every transaction locks product
 * rows in the same order. Two orders for (A, B) and (B, A) then queue instead of deadlocking (C4).
 */
export function mergeAndSortItems(
  items: readonly OrderLineInput[],
): OrderLineInput[] {
  const quantities = new Map<string, number>();
  for (const { productId, quantity } of items) {
    // Postgres prints UUIDs in lowercase; normalize so "ABC..." and "abc..." merge and sort alike.
    const key = productId.toLowerCase();
    quantities.set(key, (quantities.get(key) ?? 0) + quantity);
  }

  const merged = [...quantities]
    .map(([productId, quantity]) => ({ productId, quantity }))
    .sort((a, b) =>
      a.productId < b.productId ? -1 : a.productId > b.productId ? 1 : 0,
    );

  const tooLarge = merged.filter(
    (line) => line.quantity > MAX_QUANTITY_PER_LINE,
  );
  if (tooLarge.length > 0) {
    throw new ValidationError(
      tooLarge.map((line) => ({
        field: 'items',
        messages: [
          `quantity for product ${line.productId} must not be greater than ${MAX_QUANTITY_PER_LINE} after merging duplicates`,
        ],
      })),
    );
  }
  return merged;
}
