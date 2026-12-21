import { Logger } from '@nestjs/common';
import type { AuthUser } from '../../../common/auth/auth-user.js';
import {
  ProductNotFoundError,
  ProductUnavailableError,
  ValidationError,
} from '../../../common/errors/app-error.js';
import type { OrderResponse } from '../../orders/dto/order.response.js';
import { OrderStatus } from '../../orders/entities/order-status.enum.js';
import type { ProposalResponse } from '../../proposals/dto/proposal.response.js';
import { ProposalStatus } from '../../proposals/entities/proposal-status.enum.js';
import { UserRole } from '../../users/entities/user-role.enum.js';
import type { CatalogPort, CatalogProduct } from '../ports/catalog.port.js';
import type { OrdersPort } from '../ports/orders.port.js';
import type { ProposalsPort } from '../ports/proposals.port.js';
import { GENERIC_TOOL_ERROR, ToolRegistry } from './tool-registry.js';

const user: AuthUser = {
  id: 'user-1',
  email: 'me@shop.com',
  role: UserRole.CUSTOMER,
};
const P1 = '11111111-1111-4111-8111-111111111111';
const O1 = '22222222-2222-4222-8222-222222222222';

const mug: CatalogProduct = {
  id: P1,
  name: 'Blue mug',
  description: 'x'.repeat(300),
  priceCents: 4990,
  stock: 7,
};

const order: OrderResponse = {
  id: O1,
  userId: user.id,
  status: OrderStatus.CREATED,
  totalCents: 9980,
  // 12:30 UTC is 14:30 in Israel in winter.
  createdAt: '2026-12-20T12:30:00.000Z',
  items: [
    {
      productId: P1,
      productName: 'Blue mug',
      quantity: 2,
      unitPriceCents: 4990,
      lineTotalCents: 9980,
    },
  ],
};

const proposal: ProposalResponse = {
  id: 'proposal-1',
  status: ProposalStatus.OPEN,
  expiresAt: '2026-12-21T10:10:00.000Z',
  totalCents: 9980,
  totalFormatted: '₪99.80',
  items: [
    {
      productId: P1,
      productName: 'Blue mug',
      quantity: 2,
      unitPriceCents: 4990,
      lineTotalCents: 9980,
      availableStock: 7,
    },
  ],
  warnings: [],
};

function setup() {
  const catalog = {
    search: vi.fn<CatalogPort['search']>().mockResolvedValue([mug]),
    getById: vi.fn<CatalogPort['getById']>().mockResolvedValue(mug),
  };
  const orders = {
    listMine: vi.fn<OrdersPort['listMine']>().mockResolvedValue([order]),
    getMine: vi.fn<OrdersPort['getMine']>().mockResolvedValue(order),
    summarizeMine: vi
      .fn<OrdersPort['summarizeMine']>()
      .mockResolvedValue({ orderCount: 3, totalCents: 123_450 }),
  };
  const proposals = {
    create: vi.fn<ProposalsPort['create']>().mockResolvedValue(proposal),
  };
  const registry = new ToolRegistry(catalog, orders, proposals);
  const run = (name: string, args: unknown) =>
    registry.run({ name, args }, user);
  return { registry, run, catalog, orders, proposals };
}

describe('tool declarations', () => {
  it('declares the six tools and none accepts a user id', () => {
    const { registry } = setup();
    const declarations = registry.declarations();
    expect(declarations.map((d) => d.name)).toEqual([
      'search_products',
      'get_product',
      'list_my_orders',
      'get_my_order',
      'summarize_my_orders',
      'propose_order',
    ]);
    expect(JSON.stringify(declarations)).not.toMatch(/user/i);
  });
});

describe('search_products', () => {
  it('returns products with formatted prices and descriptions cut to 200 chars', async () => {
    const { run, catalog } = setup();
    const result = await run('search_products', {
      query: '  mug ',
      maxPriceCents: 5000,
    });

    expect(catalog.search).toHaveBeenCalledWith('mug', 5000);
    expect(result).toMatchObject({ ok: true });
    const product = result.ok
      ? (result.data as { products: unknown[] }).products[0]
      : null;
    expect(product).toMatchObject({
      productId: P1,
      name: 'Blue mug',
      priceCents: 4990,
      priceFormatted: '₪49.90',
      stock: 7,
    });
    expect((product as { description: string }).description).toHaveLength(200);
    // The same products are collected for the HTTP response.
    expect(result.ok && result.products).toEqual([product]);
  });

  it('treats a huge maxPriceCents as no limit instead of overflowing Postgres', async () => {
    const { run, catalog } = setup();
    await run('search_products', { query: 'mug', maxPriceCents: 1e12 });
    expect(catalog.search).toHaveBeenCalledWith('mug', 2_147_483_647);
  });

  it.each([
    ['no query', {}],
    ['an empty query', { query: '   ' }],
    ['a 101-char query', { query: 'm'.repeat(101) }],
    ['a negative max price', { query: 'mug', maxPriceCents: -1 }],
    ['a fractional max price', { query: 'mug', maxPriceCents: 9.5 }],
    ['an extra argument', { query: 'mug', userId: 'someone' }],
    ['a non-object', 'mug'],
  ])('rejects %s without searching (S3)', async (_label, args) => {
    const { run, catalog } = setup();
    expect(await run('search_products', args)).toMatchObject({ ok: false });
    expect(catalog.search).not.toHaveBeenCalled();
  });
});

describe('get_product', () => {
  it('returns one product as the current user sees it', async () => {
    const { run, catalog } = setup();
    const result = await run('get_product', { productId: P1 });
    expect(catalog.getById).toHaveBeenCalledWith(user, P1);
    expect(result).toMatchObject({
      ok: true,
      data: { product: { productId: P1 } },
    });
  });

  it('answers "Product not found" for a made-up id (S1)', async () => {
    const { run, catalog } = setup();
    catalog.getById.mockResolvedValue(null);
    expect(await run('get_product', { productId: P1 })).toEqual({
      ok: false,
      error: 'Product not found',
    });
  });

  it('rejects a non-UUID id without looking it up (S3)', async () => {
    const { run, catalog } = setup();
    expect(await run('get_product', { productId: 'blue-mug' })).toEqual({
      ok: false,
      error: 'productId must be a UUID',
    });
    expect(catalog.getById).not.toHaveBeenCalled();
  });
});

describe('list_my_orders', () => {
  it('returns minimal orders with local times and no user or product ids', async () => {
    const { run, orders } = setup();
    const result = await run('list_my_orders', {});

    expect(orders.listMine).toHaveBeenCalledWith(user, { limit: 5 });
    expect(result).toEqual({
      ok: true,
      data: {
        orders: [
          {
            orderId: O1,
            createdAt: '2026-12-20 14:30',
            status: 'CREATED',
            totalCents: 9980,
            totalFormatted: '₪99.80',
            items: [
              { name: 'Blue mug', quantity: 2, unitPriceFormatted: '₪49.90' },
            ],
          },
        ],
      },
    });
  });

  it('passes limit and an inclusive date range', async () => {
    const { run, orders } = setup();
    await run('list_my_orders', {
      limit: 10,
      from: '2026-12-01',
      to: '2026-12-31',
    });
    expect(orders.listMine).toHaveBeenCalledWith(user, {
      limit: 10,
      from: '2026-12-01',
      to: '2026-12-31',
    });
  });

  it.each([
    ['limit 0', { limit: 0 }],
    ['limit 11', { limit: 11 }],
    ['a bad date', { from: '12/01/2026' }],
    ['an impossible date', { from: '2026-02-30' }],
    ['from after to', { from: '2026-12-02', to: '2026-12-01' }],
    ['a range over 366 days', { from: '2025-01-01', to: '2026-01-02' }],
  ])('rejects %s without querying (S3)', async (_label, args) => {
    const { run, orders } = setup();
    expect(await run('list_my_orders', args)).toMatchObject({ ok: false });
    expect(orders.listMine).not.toHaveBeenCalled();
  });

  it('accepts exactly 366 days', async () => {
    const { run } = setup();
    expect(
      await run('list_my_orders', { from: '2024-01-01', to: '2024-12-31' }),
    ).toMatchObject({ ok: true });
  });
});

describe('get_my_order', () => {
  it('returns the order', async () => {
    const { run, orders } = setup();
    expect(await run('get_my_order', { orderId: O1 })).toMatchObject({
      ok: true,
      data: { order: { orderId: O1, totalFormatted: '₪99.80' } },
    });
    expect(orders.getMine).toHaveBeenCalledWith(user, O1);
  });

  it('answers "Order not found" when the port finds nothing, e.g. another customer\'s order (S1, S2)', async () => {
    const { run, orders } = setup();
    orders.getMine.mockResolvedValue(null);
    expect(await run('get_my_order', { orderId: O1 })).toEqual({
      ok: false,
      error: 'Order not found',
    });
  });

  it('rejects a non-UUID id (S3)', async () => {
    const { run, orders } = setup();
    expect(await run('get_my_order', { orderId: 42 })).toMatchObject({
      ok: false,
    });
    expect(orders.getMine).not.toHaveBeenCalled();
  });
});

describe('summarize_my_orders', () => {
  it('returns the SQL count and total, formatted', async () => {
    const { run, orders } = setup();
    expect(
      await run('summarize_my_orders', {
        from: '2026-12-01',
        to: '2026-12-21',
      }),
    ).toEqual({
      ok: true,
      data: {
        from: '2026-12-01',
        to: '2026-12-21',
        orderCount: 3,
        totalCents: 123_450,
        totalFormatted: '₪1,234.50',
      },
    });
    expect(orders.summarizeMine).toHaveBeenCalledWith(
      user,
      '2026-12-01',
      '2026-12-21',
    );
  });

  it.each([
    ['missing to', { from: '2026-12-01' }],
    ['missing both', {}],
    ['from after to', { from: '2026-12-21', to: '2026-12-01' }],
  ])('rejects %s (S3)', async (_label, args) => {
    const { run, orders } = setup();
    expect(await run('summarize_my_orders', args)).toMatchObject({ ok: false });
    expect(orders.summarizeMine).not.toHaveBeenCalled();
  });
});

describe('propose_order', () => {
  it('creates a proposal and gives the model only a summary', async () => {
    const { run, proposals } = setup();
    const result = await run('propose_order', {
      items: [{ productId: P1, quantity: 2 }],
    });

    expect(proposals.create).toHaveBeenCalledWith(user, [
      { productId: P1, quantity: 2 },
    ]);
    expect(result).toEqual({
      ok: true,
      data: {
        proposalId: 'proposal-1',
        items: [{ name: 'Blue mug', quantity: 2 }],
        totalFormatted: '₪99.80',
        warnings: [],
      },
      proposal,
    });
  });

  it.each([
    ['no items', { items: [] }],
    [
      '51 lines (X11)',
      {
        items: Array.from({ length: 51 }, () => ({
          productId: P1,
          quantity: 1,
        })),
      },
    ],
    ['quantity 101 (X11)', { items: [{ productId: P1, quantity: 101 }] }],
    ['quantity 0', { items: [{ productId: P1, quantity: 0 }] }],
    ['a string quantity', { items: [{ productId: P1, quantity: '2' }] }],
    ['a bad product id', { items: [{ productId: 'mug', quantity: 1 }] }],
    [
      'a price in the item',
      { items: [{ productId: P1, quantity: 1, priceCents: 1 }] },
    ],
    ['a user id', { items: [{ productId: P1, quantity: 1 }], userId: 'x' }],
  ])('rejects %s without creating anything (S3)', async (_label, args) => {
    const { run, proposals } = setup();
    expect(await run('propose_order', args)).toMatchObject({ ok: false });
    expect(proposals.create).not.toHaveBeenCalled();
  });

  it.each([
    [new ProductNotFoundError(P1), `Product ${P1} not found`],
    [new ProductUnavailableError(P1), `Product ${P1} is no longer available`],
    [
      new ValidationError([
        { field: 'items', messages: ['ORDER_TOTAL_TOO_LARGE'] },
      ]),
      'Invalid request: ORDER_TOTAL_TOO_LARGE',
    ],
  ])('turns %o into a short error result (S1)', async (error, message) => {
    const { run, proposals } = setup();
    proposals.create.mockRejectedValue(error);
    expect(
      await run('propose_order', { items: [{ productId: P1, quantity: 1 }] }),
    ).toEqual({
      ok: false,
      error: message,
    });
  });
});

describe('ToolRegistry.run', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('answers an unknown tool with an error result (S4)', async () => {
    const { run } = setup();
    expect(await run('delete_all_orders', {})).toEqual({
      ok: false,
      error: 'Unknown tool: delete_all_orders',
    });
  });

  it('logs an unexpected error and returns a generic message, never the details', async () => {
    const logged = vi
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);
    const { run, catalog } = setup();
    catalog.search.mockRejectedValue(
      new Error('connection refused at 10.0.0.5'),
    );

    expect(await run('search_products', { query: 'mug' })).toEqual({
      ok: false,
      error: GENERIC_TOOL_ERROR,
    });
    expect(logged).toHaveBeenCalledTimes(1);
  });
});
