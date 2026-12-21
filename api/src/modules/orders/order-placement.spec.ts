import {
  InsufficientStockError,
  PriceChangedError,
  ProductNotFoundError,
  ProductUnavailableError,
  ValidationError,
} from '../../common/errors/app-error.js';
import {
  StockReservationFailed,
  orderTotalCents,
  reservationError,
} from './order-placement.js';

const PRODUCT_ID = '11111111-1111-4111-8111-111111111111';
const product = (overrides = {}) => ({
  is_active: true,
  stock: 10,
  price_cents: 1000,
  ...overrides,
});
const cartFailure = new StockReservationFailed(PRODUCT_ID, 5, null);
const proposalFailure = (expected: number) =>
  new StockReservationFailed(PRODUCT_ID, 5, expected);

describe('reservationError', () => {
  it('picks PRODUCT_NOT_FOUND first', () => {
    expect(reservationError(proposalFailure(999), undefined)).toBeInstanceOf(
      ProductNotFoundError,
    );
  });

  it('picks PRODUCT_UNAVAILABLE before a price change', () => {
    expect(
      reservationError(
        proposalFailure(999),
        product({ is_active: false, price_cents: 1 }),
      ),
    ).toBeInstanceOf(ProductUnavailableError);
  });

  it('picks PRICE_CHANGED with old and new prices before a stock problem', () => {
    const error = reservationError(
      proposalFailure(999),
      product({ stock: 0, price_cents: 1200 }),
    );
    expect(error).toBeInstanceOf(PriceChangedError);
    expect(error.details).toEqual({
      productId: PRODUCT_ID,
      oldPriceCents: 999,
      newPriceCents: 1200,
    });
  });

  it('picks INSUFFICIENT_STOCK when the price still matches', () => {
    const error = reservationError(
      proposalFailure(1000),
      product({ stock: 2 }),
    );
    expect(error).toBeInstanceOf(InsufficientStockError);
    expect(error.details).toEqual({
      productId: PRODUCT_ID,
      requested: 5,
      available: 2,
    });
  });

  it('never reports a price change for a cart order (no expected price)', () => {
    expect(
      reservationError(cartFailure, product({ stock: 2, price_cents: 5 })),
    ).toBeInstanceOf(InsufficientStockError);
  });
});

describe('orderTotalCents', () => {
  it('sums quantity × unit price', () => {
    expect(
      orderTotalCents([
        { quantity: 2, unitPriceCents: 4990 },
        { quantity: 1, unitPriceCents: 10 },
      ]),
    ).toBe(9990);
  });

  it('rejects a total above the Postgres INTEGER max', () => {
    expect(() =>
      orderTotalCents([{ quantity: 100, unitPriceCents: 30_000_000 }]),
    ).toThrow(ValidationError);
  });
});
