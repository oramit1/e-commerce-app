import { ValidationError } from '../../common/errors/app-error.js';
import { mergeAndSortItems } from './order-items.js';

const A = '11111111-1111-4111-8111-111111111111';
const B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const C = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

describe('mergeAndSortItems', () => {
  it('merges duplicate products by summing their quantities', () => {
    expect(
      mergeAndSortItems([
        { productId: A, quantity: 1 },
        { productId: A, quantity: 2 },
      ]),
    ).toEqual([{ productId: A, quantity: 3 }]);
  });

  it('sorts by productId so lock order is the same for every order', () => {
    const result = mergeAndSortItems([
      { productId: C, quantity: 1 },
      { productId: A, quantity: 1 },
      { productId: B, quantity: 1 },
    ]);
    expect(result.map((l) => l.productId)).toEqual([A, B, C]);
  });

  it('treats different UUID casing as the same product', () => {
    expect(
      mergeAndSortItems([
        { productId: B.toUpperCase(), quantity: 1 },
        { productId: B, quantity: 1 },
      ]),
    ).toEqual([{ productId: B, quantity: 2 }]);
  });

  it('rejects a merged quantity above the per-line limit', () => {
    expect(() =>
      mergeAndSortItems([
        { productId: A, quantity: 60 },
        { productId: A, quantity: 41 },
      ]),
    ).toThrow(ValidationError);
  });

  it('allows exactly the limit after merging', () => {
    expect(
      mergeAndSortItems([
        { productId: A, quantity: 60 },
        { productId: A, quantity: 40 },
      ]),
    ).toEqual([{ productId: A, quantity: 100 }]);
  });
});
