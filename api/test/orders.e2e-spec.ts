import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import type { OrderResponse } from '../src/modules/orders/dto/order.response.js';
import { UserRole } from '../src/modules/users/entities/user-role.enum.js';
import { createTestApp } from './support/create-test-app.js';
import { tokenFor } from './support/tokens.js';

/** Same byte-wise comparison the service uses to order its row locks. */
const byteOrder = (x: string, y: string): number =>
  x < y ? -1 : x > y ? 1 : 0;

interface Customer {
  id: string;
  token: string;
}

interface Page {
  data: OrderResponse[];
  nextCursor: string | null;
}

interface Item {
  productId: string;
  quantity: number;
}

describe('Orders (e2e)', () => {
  let app: INestApplication<App>;
  let dataSource: DataSource;
  let adminToken: string;

  beforeAll(async () => {
    app = await createTestApp();
    dataSource = app.get(DataSource);
    adminToken = await tokenFor(app, UserRole.ADMIN);
  });

  afterAll(async () => {
    await app.close();
  });

  const http = () => request(app.getHttpServer());
  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

  async function newCustomer(): Promise<Customer> {
    const token = await tokenFor(app, UserRole.CUSTOMER);
    const res = await http().get('/auth/me').set(auth(token)).expect(200);
    return { id: (res.body as { id: string }).id, token };
  }

  async function newCustomers(count: number): Promise<Customer[]> {
    return Promise.all(Array.from({ length: count }, () => newCustomer()));
  }

  async function createProduct({
    priceCents = 1000,
    stock = 10,
    isActive = true,
  } = {}): Promise<string> {
    const rows: { id: string }[] = await dataSource.query(
      `INSERT INTO products (name, price_cents, stock, is_active)
       VALUES ($1, $2, $3, $4) RETURNING id`,
      [`Order test ${randomUUID()}`, priceCents, stock, isActive],
    );
    const id = rows[0]?.id;
    if (!id) throw new Error('product insert failed');
    return id;
  }

  async function stockOf(id: string): Promise<number> {
    const rows: { stock: number }[] = await dataSource.query(
      'SELECT stock FROM products WHERE id = $1',
      [id],
    );
    return rows[0]?.stock ?? Number.NaN;
  }

  async function count(sql: string, params: unknown[]): Promise<number> {
    const rows: { count: number }[] = await dataSource.query(sql, params);
    return rows[0]?.count ?? Number.NaN;
  }

  const orderItemsFor = (productId: string) =>
    count(
      'SELECT count(*)::int AS count FROM order_items WHERE product_id = $1',
      [productId],
    );
  const ordersOf = (userId: string) =>
    count('SELECT count(*)::int AS count FROM orders WHERE user_id = $1', [
      userId,
    ]);

  function placeOrder(token: string, items: unknown) {
    return http().post('/orders').set(auth(token)).send({ items });
  }

  async function placeOk(token: string, items: Item[]): Promise<OrderResponse> {
    const res = await placeOrder(token, items).expect(201);
    return res.body as OrderResponse;
  }

  async function listOrders(
    token: string,
    query: Record<string, string> = {},
  ): Promise<Page> {
    const res = await http()
      .get('/orders')
      .query(query)
      .set(auth(token))
      .expect(200);
    return res.body as Page;
  }

  describe('concurrency', () => {
    it('C1: 20 customers race for the last unit → one 201, 19 INSUFFICIENT_STOCK, stock 0, one order', async () => {
      const productId = await createProduct({ stock: 1 });
      const customers = await newCustomers(20);

      const responses = await Promise.all(
        customers.map((c) => placeOrder(c.token, [{ productId, quantity: 1 }])),
      );

      const created = responses.filter((r) => r.status === 201);
      const rejected = responses.filter((r) => r.status === 409);
      expect(created).toHaveLength(1);
      expect(rejected).toHaveLength(19);
      for (const r of rejected) {
        expect(r.body).toMatchObject({
          code: 'INSUFFICIENT_STOCK',
          details: { productId, requested: 1, available: 0 },
        });
      }
      expect(await stockOf(productId)).toBe(0);
      expect(await orderItemsFor(productId)).toBe(1);
    });

    it('C2: stock 5, two concurrent orders of 3 → one 201, one 409, stock 2', async () => {
      const productId = await createProduct({ stock: 5 });
      const [a, b] = await newCustomers(2);

      const responses = await Promise.all(
        [a, b].map((c) => placeOrder(c!.token, [{ productId, quantity: 3 }])),
      );

      expect(responses.map((r) => r.status).sort((x, y) => x - y)).toEqual([
        201, 409,
      ]);
      expect(await stockOf(productId)).toBe(2);
      expect(await orderItemsFor(productId)).toBe(1);
    });

    it('C3: [A ×1, B ×10] with B stock 2 → 409, A unchanged, no order rows at all', async () => {
      // Make A sort first so its UPDATE really runs before B fails: the rollback is what we test.
      const [productA, productB] = (
        await Promise.all([createProduct(), createProduct()])
      ).sort(byteOrder);
      await dataSource.query('UPDATE products SET stock = 5 WHERE id = $1', [
        productA,
      ]);
      await dataSource.query('UPDATE products SET stock = 2 WHERE id = $1', [
        productB,
      ]);
      const customer = await newCustomer();

      const res = await placeOrder(customer.token, [
        { productId: productA!, quantity: 1 },
        { productId: productB!, quantity: 10 },
      ]).expect(409);

      expect(res.body).toMatchObject({
        code: 'INSUFFICIENT_STOCK',
        details: { productId: productB, requested: 10, available: 2 },
      });
      expect(await stockOf(productA!)).toBe(5);
      expect(await stockOf(productB!)).toBe(2);
      expect(await ordersOf(customer.id)).toBe(0);
      expect(await orderItemsFor(productA!)).toBe(0);
      expect(await orderItemsFor(productB!)).toBe(0);
    });

    it('C4: 10 orders of (A, B) and 10 of (B, A) at once → all 201, no 500/503, stocks correct', async () => {
      const productA = await createProduct({ stock: 100 });
      const productB = await createProduct({ stock: 100 });
      const customers = await newCustomers(20);

      const responses = await Promise.all(
        customers.map((c, i) => {
          const pair: Item[] = [
            { productId: productA, quantity: 1 },
            { productId: productB, quantity: 1 },
          ];
          return placeOrder(c.token, i % 2 === 0 ? pair : [...pair].reverse());
        }),
      );

      expect(responses.map((r) => r.status)).toEqual(Array(20).fill(201));
      expect(await stockOf(productA)).toBe(80);
      expect(await stockOf(productB)).toBe(80);
    });

    it('C8: the order uses the current DB price, not the price the customer saw', async () => {
      const productId = await createProduct({ priceCents: 1000, stock: 10 });
      const customer = await newCustomer();
      const seen = await http()
        .get(`/products/${productId}`)
        .set(auth(customer.token))
        .expect(200);
      expect((seen.body as { priceCents: number }).priceCents).toBe(1000);

      await http()
        .patch(`/products/${productId}`)
        .set(auth(adminToken))
        .send({ priceCents: 1500 })
        .expect(200);

      const order = await placeOk(customer.token, [{ productId, quantity: 2 }]);
      expect(order.items[0]).toMatchObject({
        unitPriceCents: 1500,
        lineTotalCents: 3000,
      });
      expect(order.totalCents).toBe(3000);
    });
  });

  describe('placing orders: input and authorization', () => {
    it('creates an order and returns it with items, snapshot prices and totals', async () => {
      const mug = await createProduct({ priceCents: 4000, stock: 10 });
      const tea = await createProduct({ priceCents: 2500, stock: 10 });
      const customer = await newCustomer();

      const order = await placeOk(customer.token, [
        { productId: mug, quantity: 2 },
        { productId: tea, quantity: 2 },
      ]);

      expect(order).toMatchObject({
        userId: customer.id,
        status: 'CREATED',
        totalCents: 13000,
      });
      expect(order.items).toHaveLength(2);
      expect(order.items.find((i) => i.productId === mug)).toMatchObject({
        productName: expect.stringContaining('Order test'),
        quantity: 2,
        unitPriceCents: 4000,
        lineTotalCents: 8000,
      });
      expect(await stockOf(mug)).toBe(8);
    });

    it.each([
      ['O1: empty items', []],
      ['O2: quantity 0', [{ quantity: 0 }]],
      ['O2: negative quantity', [{ quantity: -1 }]],
      ['O2: decimal quantity', [{ quantity: 1.5 }]],
      ['O2: string quantity', [{ quantity: '2' }]],
      ['O3: quantity above 100', [{ quantity: 101 }]],
      [
        'O5: productId that is not a UUID',
        [{ productId: 'not-a-uuid', quantity: 1 }],
      ],
      ['O8: a price field on an item', [{ quantity: 1, price: 1 }]],
    ])('%s → 400 VALIDATION_ERROR', async (_label, partialItems) => {
      const customer = await newCustomer();
      const productId = randomUUID();
      const items = (partialItems as Record<string, unknown>[]).map((i) => ({
        productId,
        ...i,
      }));
      const res = await placeOrder(customer.token, items).expect(400);
      expect(res.body).toMatchObject({ code: 'VALIDATION_ERROR' });
    });

    it('O3: more than 50 lines → 400', async () => {
      const customer = await newCustomer();
      const items = Array.from({ length: 51 }, () => ({
        productId: randomUUID(),
        quantity: 1,
      }));
      await placeOrder(customer.token, items).expect(400);
    });

    it('O8: a userId in the body → 400 (the owner always comes from the token)', async () => {
      const customer = await newCustomer();
      const res = await http()
        .post('/orders')
        .set(auth(customer.token))
        .send({
          items: [{ productId: randomUUID(), quantity: 1 }],
          userId: randomUUID(),
        })
        .expect(400);
      expect(res.body).toMatchObject({
        code: 'VALIDATION_ERROR',
        details: [
          { field: 'userId', messages: ['property userId should not exist'] },
        ],
      });
    });

    it('O4: the same product twice (1 + 2) becomes one line with quantity 3', async () => {
      const productId = await createProduct({ stock: 10 });
      const customer = await newCustomer();
      const order = await placeOk(customer.token, [
        { productId, quantity: 1 },
        { productId, quantity: 2 },
      ]);
      expect(order.items).toEqual([
        expect.objectContaining({ productId, quantity: 3 }),
      ]);
      expect(await stockOf(productId)).toBe(7);
    });

    it('O6: unknown product → 404 PRODUCT_NOT_FOUND, other stock unchanged', async () => {
      const existing = await createProduct({ stock: 5 });
      const missing = randomUUID();
      const customer = await newCustomer();

      const res = await placeOrder(customer.token, [
        { productId: existing, quantity: 1 },
        { productId: missing, quantity: 1 },
      ]).expect(404);

      expect(res.body).toEqual({
        code: 'PRODUCT_NOT_FOUND',
        message: expect.any(String),
        details: { productId: missing },
      });
      expect(await stockOf(existing)).toBe(5);
      expect(await ordersOf(customer.id)).toBe(0);
    });

    it('O7: inactive product → 409 PRODUCT_UNAVAILABLE, stock unchanged', async () => {
      const inactive = await createProduct({ stock: 5, isActive: false });
      const customer = await newCustomer();

      const res = await placeOrder(customer.token, [
        { productId: inactive, quantity: 1 },
      ]).expect(409);
      expect(res.body).toMatchObject({
        code: 'PRODUCT_UNAVAILABLE',
        details: { productId: inactive },
      });
      expect(await stockOf(inactive)).toBe(5);
    });

    it('rejects a total above the Postgres INTEGER max with 400 and changes no stock', async () => {
      const ids = await Promise.all(
        [1, 2, 3].map(() =>
          createProduct({ priceCents: 10_000_000, stock: 100 }),
        ),
      );
      const customer = await newCustomer();

      const res = await placeOrder(
        customer.token,
        ids.map((productId) => ({ productId, quantity: 100 })),
      ).expect(400);

      expect(res.body).toMatchObject({
        code: 'VALIDATION_ERROR',
        details: [{ field: 'items', messages: ['ORDER_TOTAL_TOO_LARGE'] }],
      });
      for (const id of ids) {
        expect(await stockOf(id)).toBe(100);
      }
      expect(await ordersOf(customer.id)).toBe(0);
    });

    it('A7: an admin placing an order → 403', async () => {
      const productId = await createProduct();
      const res = await placeOrder(adminToken, [
        { productId, quantity: 1 },
      ]).expect(403);
      expect(res.body).toMatchObject({ code: 'FORBIDDEN' });
      expect(await stockOf(productId)).toBe(10);
    });
  });

  describe('reading orders', () => {
    it("A2: a customer gets 404 for another customer's order; owner and admin get 200", async () => {
      const productId = await createProduct();
      const [owner, other] = await newCustomers(2);
      const order = await placeOk(owner!.token, [{ productId, quantity: 1 }]);

      const res = await http()
        .get(`/orders/${order.id}`)
        .set(auth(other!.token))
        .expect(404);
      expect(res.body).toEqual({
        code: 'NOT_FOUND',
        message: expect.any(String),
      });
      await http()
        .get(`/orders/${randomUUID()}`)
        .set(auth(owner!.token))
        .expect(404);
      await http()
        .get('/orders/not-a-uuid')
        .set(auth(owner!.token))
        .expect(400);

      const mine = await http()
        .get(`/orders/${order.id}`)
        .set(auth(owner!.token))
        .expect(200);
      expect(mine.body).toEqual(order);
      await http().get(`/orders/${order.id}`).set(auth(adminToken)).expect(200);
    });

    it('A3: a customer passing ?userId=<someone else> still gets only their own orders', async () => {
      const productId = await createProduct();
      const [a, b] = await newCustomers(2);
      await placeOk(a!.token, [{ productId, quantity: 1 }]);
      const bOrder = await placeOk(b!.token, [{ productId, quantity: 1 }]);

      const page = await listOrders(b!.token, { userId: a!.id, limit: '100' });
      expect(page.data.map((o) => o.id)).toEqual([bOrder.id]);
      expect(page.data.every((o) => o.userId === b!.id)).toBe(true);
    });

    it('admins see orders of several customers, and ?userId= filters to one', async () => {
      const productId = await createProduct();
      const [a, b] = await newCustomers(2);
      const aOrder = await placeOk(a!.token, [{ productId, quantity: 1 }]);
      const bOrder = await placeOk(b!.token, [{ productId, quantity: 1 }]);

      const all = await listOrders(adminToken, { limit: '100' });
      const allIds = all.data.map((o) => o.id);
      expect(allIds).toEqual(expect.arrayContaining([aOrder.id, bOrder.id]));

      const onlyA = await listOrders(adminToken, {
        userId: a!.id,
        limit: '100',
      });
      expect(onlyA.data.map((o) => o.id)).toEqual([aOrder.id]);
    });

    it('P8: a product deactivated (and repriced) after ordering still shows with its snapshot price', async () => {
      const productId = await createProduct({ priceCents: 1200 });
      const customer = await newCustomer();
      const order = await placeOk(customer.token, [{ productId, quantity: 1 }]);

      await http()
        .patch(`/products/${productId}`)
        .set(auth(adminToken))
        .send({ isActive: false, priceCents: 9999 })
        .expect(200);

      const one = await http()
        .get(`/orders/${order.id}`)
        .set(auth(customer.token))
        .expect(200);
      expect((one.body as OrderResponse).items).toEqual([
        expect.objectContaining({ productId, unitPriceCents: 1200 }),
      ]);
      const page = await listOrders(customer.token);
      expect(page.data[0]?.items).toEqual([
        expect.objectContaining({ productId, unitPriceCents: 1200 }),
      ]);
    });

    it('pagination: 15 orders with limit=4 → each exactly once, items included', async () => {
      const productId = await createProduct({ stock: 100 });
      const customer = await newCustomer();
      const placed: string[] = [];
      for (let i = 0; i < 15; i += 1) {
        placed.push(
          (await placeOk(customer.token, [{ productId, quantity: 1 }])).id,
        );
      }

      const seen: OrderResponse[] = [];
      let cursor: string | null = null;
      let pages = 0;
      do {
        const query: Record<string, string> = { limit: '4' };
        if (cursor) query.cursor = cursor;
        const page = await listOrders(customer.token, query);
        seen.push(...page.data);
        cursor = page.nextCursor;
        pages += 1;
      } while (cursor && pages < 10);

      expect(pages).toBe(4);
      expect(seen).toHaveLength(15);
      expect(new Set(seen.map((o) => o.id)).size).toBe(15);
      expect(seen.map((o) => o.id).sort()).toEqual([...placed].sort());
      expect(
        seen.every(
          (o) => o.items.length === 1 && o.items[0]?.productId === productId,
        ),
      ).toBe(true);
    });

    it('rejects a tampered cursor with 400 INVALID_CURSOR', async () => {
      const customer = await newCustomer();
      const res = await http()
        .get('/orders')
        .query({ cursor: 'tampered!!' })
        .set(auth(customer.token))
        .expect(400);
      expect(res.body).toMatchObject({ code: 'INVALID_CURSOR' });
    });
  });
});
