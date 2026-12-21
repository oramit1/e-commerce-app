import type { DataSource } from 'typeorm';
import type { AuthUser } from '../../common/auth/auth-user.js';
import {
  InsufficientStockError,
  PriceChangedError,
  ProductNotFoundError,
  ProductUnavailableError,
  ValidationError,
} from '../../common/errors/app-error.js';
import type { OrdersService } from '../orders/orders.service.js';
import { UserRole } from '../users/entities/user-role.enum.js';
import { ProposalStatus } from './entities/proposal-status.enum.js';
import { PROPOSAL_TTL_MINUTES } from './proposals.constants.js';
import { ProposalsService } from './proposals.service.js';

const A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const PROPOSAL_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const EXPIRES_AT = new Date('2026-12-21T10:10:00.000Z');
const customer: AuthUser = {
  id: 'user-1',
  email: 'c@x.com',
  role: UserRole.CUSTOMER,
};

const product = (id: string, overrides = {}) => ({
  id,
  name: `Mug ${id.slice(0, 1)}`,
  price_cents: 4990,
  stock: 10,
  is_active: true,
  ...overrides,
});

/** The transaction runner answers: the products read, the proposal insert, the items insert. */
function serviceWith(products: unknown[]) {
  const txQuery = vi
    .fn()
    .mockResolvedValueOnce({ records: products })
    .mockImplementationOnce((_sql: string, params: unknown[]) =>
      Promise.resolve({
        records: [
          {
            id: PROPOSAL_ID,
            status: ProposalStatus.OPEN,
            total_cents: params[1],
            expires_at: EXPIRES_AT,
          },
        ],
      }),
    )
    .mockResolvedValueOnce({ records: [] });
  const dataSource = {
    transaction: (work: (manager: unknown) => Promise<unknown>) =>
      work({ queryRunner: { query: txQuery } }),
  } as unknown as DataSource;
  return {
    service: new ProposalsService(dataSource, {} as OrdersService),
    txQuery,
  };
}

describe('ProposalsService.create', () => {
  it('snapshots current DB prices and computes the total from them', async () => {
    const { service, txQuery } = serviceWith([
      product(A, { price_cents: 4990 }),
      product(B, { price_cents: 1250 }),
    ]);

    const proposal = await service.create(customer, [
      { productId: B, quantity: 1 },
      { productId: A, quantity: 2 },
    ]);

    expect(proposal).toMatchObject({
      id: PROPOSAL_ID,
      status: 'OPEN',
      expiresAt: EXPIRES_AT.toISOString(),
      totalCents: 11_230,
      totalFormatted: '₪112.30',
      warnings: [],
    });
    expect(proposal.items).toEqual([
      {
        productId: A,
        productName: 'Mug a',
        quantity: 2,
        unitPriceCents: 4990,
        lineTotalCents: 9980,
        availableStock: 10,
      },
      {
        productId: B,
        productName: 'Mug b',
        quantity: 1,
        unitPriceCents: 1250,
        lineTotalCents: 1250,
        availableStock: 10,
      },
    ]);
    // Owner from the token, total from DB prices, TTL from the constant.
    expect(txQuery.mock.calls[1]?.[1]).toEqual([
      customer.id,
      11_230,
      PROPOSAL_TTL_MINUTES,
    ]);
    expect(txQuery.mock.calls[2]?.[1]).toEqual([
      PROPOSAL_ID,
      [A, B],
      [2, 1],
      [4990, 1250],
    ]);
  });

  it('warns when a quantity is above the current stock, without failing', async () => {
    const { service } = serviceWith([
      product(A, { stock: 2, name: 'Red mug' }),
    ]);

    const proposal = await service.create(customer, [
      { productId: A, quantity: 5 },
    ]);

    expect(proposal.warnings).toEqual(['Only 2 left of Red mug']);
    expect(proposal.items[0]?.availableStock).toBe(2);
  });

  it('merges duplicate products into one line', async () => {
    const { service, txQuery } = serviceWith([product(A)]);

    await service.create(customer, [
      { productId: A, quantity: 1 },
      { productId: A.toUpperCase(), quantity: 2 },
    ]);

    expect(txQuery.mock.calls[0]?.[1]).toEqual([[A]]);
    expect(txQuery.mock.calls[2]?.[1]).toEqual([PROPOSAL_ID, [A], [3], [4990]]);
  });

  it.each([
    ['no items', []],
    [
      '51 lines (X11)',
      Array.from({ length: 51 }, (_, i) => ({
        productId: `${String(i).padStart(8, '0')}-0000-4000-8000-000000000000`,
        quantity: 1,
      })),
    ],
    ['quantity 101 (X11)', [{ productId: A, quantity: 101 }]],
    ['quantity 0', [{ productId: A, quantity: 0 }]],
    ['a fractional quantity', [{ productId: A, quantity: 1.5 }]],
    ['a non-UUID product id', [{ productId: 'mug', quantity: 1 }]],
    [
      'more than 100 after merging',
      [
        { productId: A, quantity: 60 },
        { productId: A, quantity: 60 },
      ],
    ],
  ])('rejects %s before touching the database', async (_label, items) => {
    const { service, txQuery } = serviceWith([]);

    await expect(service.create(customer, items)).rejects.toThrow(
      ValidationError,
    );
    expect(txQuery).not.toHaveBeenCalled();
  });

  it('rejects a missing product with PRODUCT_NOT_FOUND and stores nothing', async () => {
    const { service, txQuery } = serviceWith([product(A)]);

    await expect(
      service.create(customer, [
        { productId: A, quantity: 1 },
        { productId: B, quantity: 1 },
      ]),
    ).rejects.toThrow(ProductNotFoundError);
    expect(txQuery).toHaveBeenCalledTimes(1);
  });

  it('rejects an inactive product with PRODUCT_UNAVAILABLE and stores nothing', async () => {
    const { service, txQuery } = serviceWith([
      product(A, { is_active: false }),
    ]);

    await expect(
      service.create(customer, [{ productId: A, quantity: 1 }]),
    ).rejects.toThrow(ProductUnavailableError);
    expect(txQuery).toHaveBeenCalledTimes(1);
  });

  it('rejects a total above the Postgres INTEGER max', async () => {
    const { service, txQuery } = serviceWith([
      product(A, { price_cents: 10_000_000 }),
      product(B, { price_cents: 10_000_000 }),
      product(PROPOSAL_ID, { price_cents: 10_000_000 }),
    ]);

    await expect(
      service.create(customer, [
        { productId: A, quantity: 100 },
        { productId: B, quantity: 100 },
        { productId: PROPOSAL_ID, quantity: 100 },
      ]),
    ).rejects.toThrow(ValidationError);
    expect(txQuery).toHaveBeenCalledTimes(1);
  });
});

describe('ProposalsService.confirm', () => {
  const ORDER_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
  const orderRow = {
    id: ORDER_ID,
    user_id: customer.id,
    status: 'CREATED',
    total_cents: 4990,
    created_at: new Date(),
  };

  /** txResults answer the transaction's queries in order; stateRecords answer the read after it. */
  function confirmServiceWith(
    txResults: unknown[][],
    stateRecords: unknown[] = [],
  ) {
    const txQuery = vi.fn();
    for (const records of txResults) {
      txQuery.mockResolvedValueOnce({ records });
    }
    const stateQuery = vi.fn().mockResolvedValue({ records: stateRecords });
    const getById = vi.fn().mockResolvedValue({ id: ORDER_ID });
    const dataSource = {
      transaction: (work: (manager: unknown) => Promise<unknown>) =>
        work({ queryRunner: { query: txQuery } }),
      createQueryRunner: () => ({
        query: stateQuery,
        release: vi.fn().mockResolvedValue(undefined),
      }),
    } as unknown as DataSource;
    const service = new ProposalsService(dataSource, {
      getById,
    } as unknown as OrdersService);
    return { service, txQuery, getById };
  }

  const line = { product_id: A, quantity: 1, unit_price_cents: 4990 };

  it('buys at the proposal price and marks the proposal confirmed (201)', async () => {
    const { service, txQuery } = confirmServiceWith([
      [{ id: PROPOSAL_ID }], // claim
      [line], // proposal lines
      [{ id: A, name: 'Mug a', price_cents: 4990 }], // reserve
      [orderRow], // insert order
      [], // insert order items
      [], // finish confirm
    ]);

    const result = await service.confirm(PROPOSAL_ID, customer);

    expect(result.created).toBe(true);
    expect(result.order.id).toBe(ORDER_ID);
    // The stock UPDATE carries the proposal price as its expected price.
    expect(txQuery.mock.calls[2]?.[1]).toEqual([A, 1, 4990]);
    expect(txQuery.mock.calls[5]?.[1]).toEqual([PROPOSAL_ID, ORDER_ID]);
  });

  it('answers PRICE_CHANGED after a failed item update and never finishes the confirm', async () => {
    const { service, txQuery } = confirmServiceWith(
      [[{ id: PROPOSAL_ID }], [line], []],
      [{ is_active: true, stock: 10, price_cents: 5990 }],
    );

    const error: unknown = await service
      .confirm(PROPOSAL_ID, customer)
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(PriceChangedError);
    expect((error as PriceChangedError).details).toEqual({
      productId: A,
      oldPriceCents: 4990,
      newPriceCents: 5990,
    });
    expect(txQuery).toHaveBeenCalledTimes(3);
  });

  it('answers INSUFFICIENT_STOCK when the price still matches', async () => {
    const { service } = confirmServiceWith(
      [[{ id: PROPOSAL_ID }], [{ ...line, quantity: 3 }], []],
      [{ is_active: true, stock: 1, price_cents: 4990 }],
    );

    await expect(service.confirm(PROPOSAL_ID, customer)).rejects.toThrow(
      InsufficientStockError,
    );
  });

  it('returns the existing order with created = false when already confirmed (200)', async () => {
    const { service, txQuery, getById } = confirmServiceWith(
      [[]],
      [
        {
          id: PROPOSAL_ID,
          user_id: customer.id,
          status: ProposalStatus.CONFIRMED,
          order_id: ORDER_ID,
          expired: false,
        },
      ],
    );

    const result = await service.confirm(PROPOSAL_ID, customer);

    expect(result.created).toBe(false);
    expect(getById).toHaveBeenCalledWith(ORDER_ID, customer);
    expect(txQuery).toHaveBeenCalledTimes(1);
  });
});
