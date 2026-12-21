import type { Product } from '../../../core/api/api.models';
import { productChanges, stockAfter, stockDeltaError } from './product-form';

const product: Product = {
  id: 'p1',
  name: 'Desk Mat',
  description: 'Felt, 90 cm',
  priceCents: 4990,
  stock: 3,
  isActive: true,
  createdAt: '2026-12-21T10:00:00.000Z',
  updatedAt: '2026-12-21T10:00:00.000Z',
};

describe('productChanges', () => {
  it('is empty when nothing changed, ignoring surrounding spaces', () => {
    expect(
      productChanges(product, {
        name: ' Desk Mat ',
        description: 'Felt, 90 cm ',
        priceCents: 4990,
      }),
    ).toEqual({});
  });

  it('sends only the changed fields', () => {
    expect(
      productChanges(product, { name: 'Desk Mat', description: 'Felt, 90 cm', priceCents: 5490 }),
    ).toEqual({ priceCents: 5490 });
  });

  it('clears the description with null when it is emptied', () => {
    expect(
      productChanges(product, { name: 'Desk Mat XL', description: '  ', priceCents: 4990 }),
    ).toEqual({ name: 'Desk Mat XL', description: null });
  });
});

describe('stock dialog math', () => {
  it('previews the new stock', () => {
    expect(stockAfter(3, 10)).toBe(13);
    expect(stockAfter(3, -3)).toBe(0);
    expect(stockAfter(3, null)).toBe(3);
  });

  it('accepts a change that keeps stock at 0 or above', () => {
    expect(stockDeltaError(3, -3)).toBeNull();
    expect(stockDeltaError(3, 100_000)).toBeNull();
  });

  it.each([
    [null, 'Enter a whole number'],
    [1.5, 'Enter a whole number'],
    [0, 'Enter a change other than 0'],
    [100_001, 'Change at most 100,000 units at a time'],
    [-100_001, 'Change at most 100,000 units at a time'],
    [-4, "Stock can't go below 0 (current: 3)"],
  ])('rejects %s', (delta, message) => {
    expect(stockDeltaError(3, delta)).toBe(message);
  });
});
