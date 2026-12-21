import { formatCents } from './format-cents.js';

describe('formatCents', () => {
  it.each([
    [123450, '₪1,234.50'],
    [9980, '₪99.80'],
    [4500, '₪45.00'],
    [5, '₪0.05'],
    [0, '₪0.00'],
    [2_147_483_647, '₪21,474,836.47'],
  ])('formats %i cents as %s', (cents, expected) => {
    expect(formatCents(cents)).toBe(expected);
  });
});
