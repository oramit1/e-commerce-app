import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import type { ProductResponse } from '../src/modules/products/dto/product.response.js';
import { UserRole } from '../src/modules/users/entities/user-role.enum.js';
import { createTestApp } from './support/create-test-app.js';
import { tokenFor } from './support/tokens.js';

interface Page {
  data: ProductResponse[];
  nextCursor: string | null;
}

describe('Products (e2e)', () => {
  let app: INestApplication<App>;
  let dataSource: DataSource;
  let adminToken: string;
  let customerToken: string;
  /** Tags every product this run creates, so searches see only our own rows. */
  const runId = randomUUID();

  beforeAll(async () => {
    app = await createTestApp();
    dataSource = app.get(DataSource);
    adminToken = await tokenFor(app, UserRole.ADMIN);
    customerToken = await tokenFor(app, UserRole.CUSTOMER);
  });

  afterAll(async () => {
    await app.close();
  });

  const http = () => request(app.getHttpServer());
  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

  async function createProduct(
    overrides: Partial<{
      name: string;
      priceCents: number;
      stock: number;
    }> = {},
  ): Promise<ProductResponse> {
    const res = await http()
      .post('/products')
      .set(auth(adminToken))
      .send({
        name: `Product ${runId}`,
        priceCents: 1000,
        stock: 10,
        ...overrides,
      })
      .expect(201);
    return res.body as ProductResponse;
  }

  async function deactivate(id: string): Promise<void> {
    await http()
      .patch(`/products/${id}`)
      .set(auth(adminToken))
      .send({ isActive: false })
      .expect(200);
  }

  async function stockOf(id: string): Promise<number> {
    const rows: { stock: number }[] = await dataSource.query(
      'SELECT stock FROM products WHERE id = $1',
      [id],
    );
    return rows[0]?.stock ?? Number.NaN;
  }

  function adjust(id: string, delta: number) {
    return http()
      .post(`/products/${id}/stock-adjustments`)
      .set(auth(adminToken))
      .send({ delta });
  }

  async function list(
    token: string,
    query: Record<string, string>,
  ): Promise<Page> {
    const res = await http()
      .get('/products')
      .query(query)
      .set(auth(token))
      .expect(200);
    return res.body as Page;
  }

  describe('create and edit', () => {
    it('creates a product and returns the response DTO', async () => {
      const product = await createProduct({ name: `  Trimmed ${runId}  ` });
      expect(product).toEqual({
        id: expect.any(String),
        name: `Trimmed ${runId}`,
        description: null,
        priceCents: 1000,
        stock: 10,
        isActive: true,
        createdAt: expect.any(String),
        updatedAt: expect.any(String),
      });
    });

    it('A1: a customer gets 403 on create, edit and stock adjustment', async () => {
      const { id } = await createProduct();
      const body = { name: 'x', priceCents: 1, stock: 1 };
      await http()
        .post('/products')
        .set(auth(customerToken))
        .send(body)
        .expect(403);
      await http()
        .patch(`/products/${id}`)
        .set(auth(customerToken))
        .send({ name: 'x' })
        .expect(403);
      const res = await http()
        .post(`/products/${id}/stock-adjustments`)
        .set(auth(customerToken))
        .send({ delta: 1 })
        .expect(403);
      expect(res.body).toMatchObject({ code: 'FORBIDDEN' });
    });

    it.each([
      ['negative price', { name: 'x', priceCents: -1, stock: 1 }, 'priceCents'],
      ['empty name', { name: '   ', priceCents: 1, stock: 1 }, 'name'],
      ['negative stock', { name: 'x', priceCents: 1, stock: -1 }, 'stock'],
    ])(
      'M1: rejects %s with 400 VALIDATION_ERROR',
      async (_label, body, field) => {
        const res = await http()
          .post('/products')
          .set(auth(adminToken))
          .send(body)
          .expect(400);
        expect(res.body).toMatchObject({
          code: 'VALIDATION_ERROR',
          details: [expect.objectContaining({ field })],
        });
      },
    );

    it('M2: rejects an empty PATCH body with 400', async () => {
      const { id } = await createProduct();
      const res = await http()
        .patch(`/products/${id}`)
        .set(auth(adminToken))
        .send({})
        .expect(400);
      expect(res.body).toMatchObject({ code: 'VALIDATION_ERROR' });
    });

    it('M3: rejects a PATCH containing stock with 400 and leaves stock unchanged', async () => {
      const { id } = await createProduct({ stock: 4 });
      const res = await http()
        .patch(`/products/${id}`)
        .set(auth(adminToken))
        .send({ stock: 999 })
        .expect(400);
      expect(res.body).toMatchObject({
        code: 'VALIDATION_ERROR',
        details: [
          { field: 'stock', messages: ['property stock should not exist'] },
        ],
      });
      expect(await stockOf(id)).toBe(4);
    });

    it('M5: deactivating twice returns 200 both times', async () => {
      const { id } = await createProduct();
      await deactivate(id);
      const res = await http()
        .patch(`/products/${id}`)
        .set(auth(adminToken))
        .send({ isActive: false })
        .expect(200);
      expect(res.body).toMatchObject({ id, isActive: false });
    });

    it('returns 404 for an unknown id and 400 for an invalid UUID', async () => {
      await http()
        .patch(`/products/${randomUUID()}`)
        .set(auth(adminToken))
        .send({ name: 'x' })
        .expect(404, { code: 'NOT_FOUND', message: 'Product not found' });
      const res = await http()
        .get('/products/not-a-uuid')
        .set(auth(adminToken))
        .expect(400);
      expect(res.body).toMatchObject({
        code: 'VALIDATION_ERROR',
        details: [{ field: 'id' }],
      });
    });
  });

  describe('visibility', () => {
    it('A5: a customer gets 404 for an inactive product; an admin gets 200', async () => {
      const { id } = await createProduct();
      await deactivate(id);
      await http().get(`/products/${id}`).set(auth(customerToken)).expect(404);
      const res = await http()
        .get(`/products/${id}`)
        .set(auth(adminToken))
        .expect(200);
      expect(res.body).toMatchObject({ id, isActive: false });
    });

    it('customer lists never include inactive products, even with includeInactive=true', async () => {
      const tag = `visibility-${randomUUID()}`;
      const active = await createProduct({ name: `${tag} active` });
      const inactive = await createProduct({ name: `${tag} inactive` });
      await deactivate(inactive.id);

      const ids = (page: Page) => page.data.map((p) => p.id).sort();
      const customer = await list(customerToken, {
        search: tag,
        includeInactive: 'true',
      });
      expect(ids(customer)).toEqual([active.id]);

      const adminDefault = await list(adminToken, { search: tag });
      expect(ids(adminDefault)).toEqual([active.id]);
      const adminAll = await list(adminToken, {
        search: tag,
        includeInactive: 'true',
      });
      expect(ids(adminAll)).toEqual([active.id, inactive.id].sort());
    });
  });

  describe('search and pagination', () => {
    it('P1: % and _ are matched literally, and % alone does not match everything', async () => {
      const special = await createProduct({ name: `50% off_deal ${runId}` });
      const control = await createProduct({ name: `plain control ${runId}` });

      for (const term of ['%', '_', '50% off_deal']) {
        const page = await list(customerToken, { search: term, limit: '100' });
        expect(page.data.map((p) => p.id)).toContain(special.id);
        expect(page.data.map((p) => p.id)).not.toContain(control.id);
        expect(
          page.data.every((p) =>
            p.name.toLowerCase().includes(term.toLowerCase()),
          ),
        ).toBe(true);
      }
    });

    it('P2/P3/P5: blank search is no filter; long search and bad limits are 400', async () => {
      await list(customerToken, { search: '   ', limit: '1' });
      await http()
        .get('/products')
        .query({ search: 'x'.repeat(101) })
        .set(auth(customerToken))
        .expect(400);
      for (const limit of ['0', '101', '1.5', 'abc']) {
        await http()
          .get('/products')
          .query({ limit })
          .set(auth(customerToken))
          .expect(400);
      }
    });

    it('P4: a tampered cursor returns 400 INVALID_CURSOR', async () => {
      const tampered = Buffer.from(
        JSON.stringify({ createdAt: 'nope', id: 'x' }),
      ).toString('base64url');
      for (const cursor of [tampered, 'garbage!!']) {
        const res = await http()
          .get('/products')
          .query({ cursor })
          .set(auth(customerToken))
          .expect(400);
        expect(res.body).toEqual({
          code: 'INVALID_CURSOR',
          message: expect.any(String),
        });
      }
    });

    it('P6/P7: paging 25 products with a shared created_at returns each exactly once', async () => {
      const tag = `page-${randomUUID()}`;
      const total = 25;
      // One INSERT → one transaction → now() is identical for every row: the worst case for ties.
      const inserted: { id: string }[] = await dataSource.query(
        `INSERT INTO products (name, price_cents, stock)
         SELECT $1 || ' #' || n, 100, 1 FROM generate_series(1, $2) AS n
         RETURNING id`,
        [tag, total],
      );
      const distinctCreatedAt: { count: number }[] = await dataSource.query(
        'SELECT count(DISTINCT created_at)::int AS count FROM products WHERE name LIKE $1',
        [`${tag} #%`],
      );
      expect(distinctCreatedAt[0]?.count).toBe(1);

      const seen: string[] = [];
      let cursor: string | null = null;
      let pages = 0;
      do {
        const query: Record<string, string> = { search: tag, limit: '7' };
        if (cursor) query.cursor = cursor;
        const page = await list(customerToken, query);
        seen.push(...page.data.map((p) => p.id));
        cursor = page.nextCursor;
        pages += 1;
      } while (cursor && pages < 10);

      expect(pages).toBe(4);
      expect(seen).toHaveLength(total);
      expect(new Set(seen).size).toBe(total);
      expect([...seen].sort()).toEqual(inserted.map((r) => r.id).sort());
    });
  });

  describe('stock adjustments', () => {
    it('applies a relative delta and returns the product with the new stock', async () => {
      const { id } = await createProduct({ stock: 5 });
      const res = await adjust(id, 20).expect(200);
      expect(res.body).toMatchObject({ id, stock: 25 });
      await adjust(id, -3).expect(200);
      expect(await stockOf(id)).toBe(22);
    });

    it('C6: stock 3, delta -5 → 409 STOCK_BELOW_ZERO and stock stays 3', async () => {
      const { id } = await createProduct({ stock: 3 });
      const res = await adjust(id, -5).expect(409);
      expect(res.body).toEqual({
        code: 'STOCK_BELOW_ZERO',
        message: expect.any(String),
        details: { productId: id, currentStock: 3, delta: -5 },
      });
      expect(await stockOf(id)).toBe(3);
    });

    it('returns 404 for an unknown product and 400 for delta 0', async () => {
      await adjust(randomUUID(), 1).expect(404);
      const { id } = await createProduct();
      await adjust(id, 0).expect(400);
    });

    it('works on inactive products', async () => {
      const { id } = await createProduct({ stock: 0 });
      await deactivate(id);
      await adjust(id, 5).expect(200);
      expect(await stockOf(id)).toBe(5);
    });

    it('C5: stock 5, 20 concurrent -1 → exactly 5 succeed, 15 get 409, final stock 0', async () => {
      const { id } = await createProduct({ stock: 5 });
      const responses = await Promise.all(
        Array.from({ length: 20 }, () => adjust(id, -1)),
      );
      const statuses = responses.map((r) => r.status);

      expect(statuses.filter((s) => s === 200)).toHaveLength(5);
      expect(statuses.filter((s) => s === 409)).toHaveLength(15);
      expect(await stockOf(id)).toBe(0);
    });

    it('C5: stock 10, 10 concurrent +1 and 10 concurrent -1 → all 200, final stock 10', async () => {
      const { id } = await createProduct({ stock: 10 });
      const deltas = Array.from({ length: 20 }, (_, i) =>
        i % 2 === 0 ? 1 : -1,
      );
      const responses = await Promise.all(
        deltas.map((delta) => adjust(id, delta)),
      );

      expect(responses.map((r) => r.status)).toEqual(Array(20).fill(200));
      expect(await stockOf(id)).toBe(10);
    });
  });
});
