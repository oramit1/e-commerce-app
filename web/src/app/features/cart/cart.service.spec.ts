import { TestBed } from '@angular/core/testing';
import type { Product } from '../../core/api/api.models';
import { CartService, MAX_QUANTITY_PER_PRODUCT } from './cart.service';

const product = (overrides: Partial<Product> = {}): Product => ({
  id: 'p1',
  name: 'Mug',
  description: null,
  priceCents: 4000,
  stock: 10,
  isActive: true,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  ...overrides,
});

describe('CartService', () => {
  let cart: CartService;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({});
    cart = TestBed.inject(CartService);
    cart.useUser('user-1');
  });

  it('adds a product, then increments the same line', () => {
    expect(cart.add(product())).toBe(true);
    expect(cart.add(product())).toBe(true);
    expect(cart.lines()).toEqual([expect.objectContaining({ productId: 'p1', quantity: 2 })]);
    expect(cart.itemCount()).toBe(2);
  });

  it('never exceeds the shown stock', () => {
    const lowStock = product({ stock: 2 });
    cart.add(lowStock);
    cart.add(lowStock);
    expect(cart.add(lowStock)).toBe(false);
    expect(cart.quantityOf('p1')).toBe(2);
  });

  it(`never exceeds ${MAX_QUANTITY_PER_PRODUCT} per product`, () => {
    const plenty = product({ stock: 500 });
    for (let i = 0; i < MAX_QUANTITY_PER_PRODUCT + 5; i += 1) cart.add(plenty);
    expect(cart.quantityOf('p1')).toBe(MAX_QUANTITY_PER_PRODUCT);
    cart.setQuantity('p1', 1000);
    expect(cart.quantityOf('p1')).toBe(MAX_QUANTITY_PER_PRODUCT);
  });

  it('refuses sold-out and inactive products', () => {
    expect(cart.add(product({ stock: 0 }))).toBe(false);
    expect(cart.add(product({ isActive: false }))).toBe(false);
    expect(cart.isEmpty()).toBe(true);
  });

  it('clamps the stepper between 1 and the max', () => {
    cart.add(product({ stock: 3 }));
    cart.setQuantity('p1', 0);
    expect(cart.quantityOf('p1')).toBe(1);
    cart.setQuantity('p1', 9);
    expect(cart.quantityOf('p1')).toBe(3);
  });

  it('removes a line and computes the total in cents', () => {
    cart.add(product());
    cart.add(product());
    cart.add(product({ id: 'p2', priceCents: 2500 }));
    expect(cart.totalCents()).toBe(2 * 4000 + 2500);
    cart.remove('p1');
    expect(cart.totalCents()).toBe(2500);
    cart.clear();
    expect(cart.isEmpty()).toBe(true);
  });

  it('U1: marks a line low-stock and caps it, or sold out, after INSUFFICIENT_STOCK', () => {
    const p = product({ stock: 10 });
    for (let i = 0; i < 4; i += 1) cart.add(p);
    cart.markInsufficient('p1', 2);
    expect(cart.lines()[0]).toMatchObject({ quantity: 2, stock: 2, issue: 'low-stock' });
    expect(cart.hasBlockingIssue()).toBe(false);

    cart.markInsufficient('p1', 0);
    expect(cart.lines()[0]).toMatchObject({ stock: 0, issue: 'sold-out' });
    expect(cart.hasBlockingIssue()).toBe(true);
  });

  it('marks a line unavailable and blocks checkout until removed', () => {
    cart.add(product());
    cart.markUnavailable('p1');
    expect(cart.hasBlockingIssue()).toBe(true);
    cart.remove('p1');
    expect(cart.hasBlockingIssue()).toBe(false);
  });

  it('keeps a separate cart per user and restores it', () => {
    cart.add(product());
    cart.useUser('user-2');
    expect(cart.isEmpty()).toBe(true);
    cart.useUser('user-1');
    expect(cart.quantityOf('p1')).toBe(1);
  });

  it('ignores corrupt stored data', () => {
    localStorage.setItem('stockwise.cart.user-3', '{not json');
    cart.useUser('user-3');
    expect(cart.isEmpty()).toBe(true);
    localStorage.setItem('stockwise.cart.user-4', JSON.stringify([{ productId: 1 }]));
    cart.useUser('user-4');
    expect(cart.isEmpty()).toBe(true);
  });
});
