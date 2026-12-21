import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import type { AuthUser } from '../src/common/auth/auth-user.js';
import type { ErrorResponseBody } from '../src/common/filters/all-exceptions.filter.js';
import type { OrderResponse } from '../src/modules/orders/dto/order.response.js';
import type { ProposalResponse } from '../src/modules/proposals/dto/proposal.response.js';
import { ProposalStatus } from '../src/modules/proposals/entities/proposal-status.enum.js';
import { PROPOSAL_TTL_MINUTES } from '../src/modules/proposals/proposals.constants.js';
import { ProposalsService } from '../src/modules/proposals/proposals.service.js';
import { UserRole } from '../src/modules/users/entities/user-role.enum.js';
import { createTestApp } from './support/create-test-app.js';
import { tokenFor } from './support/tokens.js';

interface Customer {
  user: AuthUser;
  token: string;
}

interface Item {
  productId: string;
  quantity: number;
}

describe('Order proposals (e2e)', () => {
  let app: INestApplication<App>;
  let dataSource: DataSource;
  let proposals: ProposalsService;

  beforeAll(async () => {
    app = await createTestApp();
    dataSource = app.get(DataSource);
    proposals = app.get(ProposalsService);
  });

  afterAll(async () => {
    await app.close();
  });

  const http = () => request(app.getHttpServer());
  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

  async function newCustomer(): Promise<Customer> {
    const token = await tokenFor(app, UserRole.CUSTOMER);
    const res = await http().get('/auth/me').set(auth(token)).expect(200);
    return { user: res.body as AuthUser, token };
  }

  async function createProduct({ priceCents = 1000, stock = 10 } = {}) {
    const rows: { id: string }[] = await dataSource.query(
      `INSERT INTO products (name, price_cents, stock) VALUES ($1, $2, $3) RETURNING id`,
      [`Proposal test ${randomUUID()}`, priceCents, stock],
    );
    const id = rows[0]?.id;
    if (!id) throw new Error('product insert failed');
    return id;
  }

  /** Created the way F7's propose_order tool will create it: straight through the service. */
  function propose(customer: Customer, items: Item[]) {
    return proposals.create(customer.user, items);
  }

  const confirm = (token: string, id: string) =>
    http().post(`/order-proposals/${id}/confirm`).set(auth(token));
  const cancel = (token: string, id: string) =>
    http().post(`/order-proposals/${id}/cancel`).set(auth(token));

  async function one<T>(sql: string, params: unknown[]): Promise<T> {
    const rows: T[] = await dataSource.query(sql, params);
    const [row] = rows;
    if (!row) throw new Error(`no row for: ${sql}`);
    return row;
  }

  const stockOf = async (productId: string) =>
    (
      await one<{ stock: number }>('SELECT stock FROM products WHERE id = $1', [
        productId,
      ])
    ).stock;

  const proposalRow = (id: string) =>
    one<{
      status: string;
      order_id: string | null;
      confirmed_at: Date | null;
    }>(
      'SELECT status, order_id, confirmed_at FROM order_proposals WHERE id = $1',
      [id],
    );

  const ordersOf = async (userId: string) =>
    (
      await one<{ count: number }>(
        'SELECT count(*)::int AS count FROM orders WHERE user_id = $1',
        [userId],
      )
    ).count;

  const orderItemsFor = async (productId: string) =>
    (
      await one<{ count: number }>(
        'SELECT count(*)::int AS count FROM order_items WHERE product_id = $1',
        [productId],
      )
    ).count;

  const errorOf = (res: request.Response) => res.body as ErrorResponseBody;

  describe('create (ProposalsService, used by the chat tool in F7)', () => {
    it('stores current DB prices, sets expires_at to now + TTL and never touches stock', async () => {
      const customer = await newCustomer();
      const productId = await createProduct({ priceCents: 4990, stock: 3 });

      const proposal = await propose(customer, [{ productId, quantity: 5 }]);

      expect(proposal).toMatchObject({
        status: 'OPEN',
        totalCents: 24_950,
        totalFormatted: '₪249.50',
        items: [
          {
            productId,
            quantity: 5,
            unitPriceCents: 4990,
            lineTotalCents: 24_950,
            availableStock: 3,
          },
        ],
      });
      expect(proposal.warnings).toEqual([
        `Only 3 left of ${proposal.items[0]?.productName}`,
      ]);
      const ttlMs = new Date(proposal.expiresAt).getTime() - Date.now();
      expect(ttlMs).toBeGreaterThan((PROPOSAL_TTL_MINUTES - 1) * 60_000);
      expect(ttlMs).toBeLessThanOrEqual(PROPOSAL_TTL_MINUTES * 60_000);
      expect(await stockOf(productId)).toBe(3);
      const stored = await one<{ unit_price_cents: number; user_id: string }>(
        `SELECT i.unit_price_cents, p.user_id FROM order_proposal_items i
         JOIN order_proposals p ON p.id = i.proposal_id WHERE p.id = $1`,
        [proposal.id],
      );
      expect(stored).toEqual({
        unit_price_cents: 4990,
        user_id: customer.user.id,
      });
    });
  });

  describe('confirm', () => {
    it('X1: confirming twice returns 201 then 200 with the same order; one order row', async () => {
      const customer = await newCustomer();
      const productId = await createProduct({ stock: 5 });
      const proposal = await propose(customer, [{ productId, quantity: 2 }]);

      const first = await confirm(customer.token, proposal.id).expect(201);
      const second = await confirm(customer.token, proposal.id).expect(200);

      const firstOrder = first.body as OrderResponse;
      expect((second.body as OrderResponse).id).toBe(firstOrder.id);
      expect(second.body).toEqual(first.body);
      expect(await ordersOf(customer.user.id)).toBe(1);
      expect(await stockOf(productId)).toBe(3);
      expect(await proposalRow(proposal.id)).toMatchObject({
        status: 'CONFIRMED',
        order_id: firstOrder.id,
      });
    });

    it('X2: 10 concurrent confirms of one proposal → exactly one order; every response has its id', async () => {
      const customer = await newCustomer();
      const productId = await createProduct({ stock: 10 });
      const proposal = await propose(customer, [{ productId, quantity: 3 }]);

      const responses = await Promise.all(
        Array.from({ length: 10 }, () => confirm(customer.token, proposal.id)),
      );

      const statuses = responses.map((res) => res.status).sort((a, b) => a - b);
      expect(statuses).toEqual([
        200, 200, 200, 200, 200, 200, 200, 200, 200, 201,
      ]);
      const orderIds = new Set(
        responses.map((res) => (res.body as OrderResponse).id),
      );
      expect(orderIds.size).toBe(1);
      expect(await ordersOf(customer.user.id)).toBe(1);
      expect(await orderItemsFor(productId)).toBe(1);
      expect(await stockOf(productId)).toBe(7);
      expect((await proposalRow(proposal.id)).order_id).toBe([...orderIds][0]);
    });

    it('X3: an expired proposal → 409 PROPOSAL_EXPIRED; stock unchanged; still OPEN', async () => {
      const customer = await newCustomer();
      const productId = await createProduct({ stock: 5 });
      const proposal = await propose(customer, [{ productId, quantity: 1 }]);
      await dataSource.query(
        `UPDATE order_proposals SET expires_at = now() - interval '1 second' WHERE id = $1`,
        [proposal.id],
      );

      const res = await confirm(customer.token, proposal.id).expect(409);

      expect(errorOf(res).code).toBe('PROPOSAL_EXPIRED');
      expect(await stockOf(productId)).toBe(5);
      expect(await proposalRow(proposal.id)).toMatchObject({
        status: 'OPEN',
        order_id: null,
      });
    });

    it('X4: a changed price → 409 PRICE_CHANGED with old/new prices; stock unchanged; still OPEN', async () => {
      const customer = await newCustomer();
      const productId = await createProduct({ priceCents: 1000, stock: 5 });
      const proposal = await propose(customer, [{ productId, quantity: 2 }]);
      await dataSource.query(
        'UPDATE products SET price_cents = 1200 WHERE id = $1',
        [productId],
      );

      const res = await confirm(customer.token, proposal.id).expect(409);

      expect(errorOf(res)).toMatchObject({
        code: 'PRICE_CHANGED',
        details: { productId, oldPriceCents: 1000, newPriceCents: 1200 },
      });
      expect(await stockOf(productId)).toBe(5);
      // The claim's confirmed_at was rolled back with everything else.
      expect(await proposalRow(proposal.id)).toEqual({
        status: 'OPEN',
        order_id: null,
        confirmed_at: null,
      });
      expect(await ordersOf(customer.user.id)).toBe(0);
    });

    it('X5: stock dropped below the proposal quantity → 409 INSUFFICIENT_STOCK; still OPEN', async () => {
      const customer = await newCustomer();
      const productId = await createProduct({ stock: 5 });
      const proposal = await propose(customer, [{ productId, quantity: 3 }]);
      await dataSource.query('UPDATE products SET stock = 2 WHERE id = $1', [
        productId,
      ]);

      const res = await confirm(customer.token, proposal.id).expect(409);

      expect(errorOf(res)).toMatchObject({
        code: 'INSUFFICIENT_STOCK',
        details: { productId, requested: 3, available: 2 },
      });
      expect(await stockOf(productId)).toBe(2);
      expect((await proposalRow(proposal.id)).status).toBe('OPEN');
    });

    it('X6: a deactivated product → 409 PRODUCT_UNAVAILABLE', async () => {
      const customer = await newCustomer();
      const productId = await createProduct({ stock: 5 });
      const proposal = await propose(customer, [{ productId, quantity: 1 }]);
      await dataSource.query(
        'UPDATE products SET is_active = false WHERE id = $1',
        [productId],
      );

      const res = await confirm(customer.token, proposal.id).expect(409);

      expect(errorOf(res)).toMatchObject({
        code: 'PRODUCT_UNAVAILABLE',
        details: { productId },
      });
      expect(await stockOf(productId)).toBe(5);
      expect((await proposalRow(proposal.id)).status).toBe('OPEN');
    });

    it('X9: two customers confirm proposals for the last unit concurrently → one 201, one 409; stock 0', async () => {
      const [alice, bob] = await Promise.all([newCustomer(), newCustomer()]);
      const productId = await createProduct({ stock: 1 });
      const [aliceProposal, bobProposal] = await Promise.all([
        propose(alice, [{ productId, quantity: 1 }]),
        propose(bob, [{ productId, quantity: 1 }]),
      ]);

      const responses = await Promise.all([
        confirm(alice.token, aliceProposal.id),
        confirm(bob.token, bobProposal.id),
      ]);

      expect(responses.map((res) => res.status).sort((a, b) => a - b)).toEqual([
        201, 409,
      ]);
      const loser = responses.find((res) => res.status === 409);
      expect(errorOf(loser as request.Response)).toMatchObject({
        code: 'INSUFFICIENT_STOCK',
        details: { productId, requested: 1, available: 0 },
      });
      expect(await stockOf(productId)).toBe(0);
      expect(await orderItemsFor(productId)).toBe(1);
      const statuses = await Promise.all(
        [aliceProposal, bobProposal].map(
          async (p) => (await proposalRow(p.id)).status,
        ),
      );
      expect(statuses.sort()).toEqual(['CONFIRMED', 'OPEN']);
    });

    it('X12: when the second item fails, neither item changes and no order rows exist', async () => {
      const customer = await newCustomer();
      const ids = await Promise.all([
        createProduct({ stock: 5 }),
        createProduct({ stock: 5 }),
      ]);
      // Lock order is by productId, so the larger id is reserved second.
      const [first, second] = ids.sort();
      if (!first || !second) throw new Error('products missing');
      const proposal = await propose(customer, [
        { productId: first, quantity: 2 },
        { productId: second, quantity: 2 },
      ]);
      await dataSource.query('UPDATE products SET stock = 1 WHERE id = $1', [
        second,
      ]);

      const res = await confirm(customer.token, proposal.id).expect(409);

      expect(errorOf(res)).toMatchObject({
        code: 'INSUFFICIENT_STOCK',
        details: { productId: second, requested: 2, available: 1 },
      });
      expect(await stockOf(first)).toBe(5);
      expect(await stockOf(second)).toBe(1);
      expect(await orderItemsFor(first)).toBe(0);
      expect(await orderItemsFor(second)).toBe(0);
      expect(await ordersOf(customer.user.id)).toBe(0);
      expect((await proposalRow(proposal.id)).status).toBe('OPEN');
    });

    it('the confirmed order appears in GET /orders with the proposal prices', async () => {
      const customer = await newCustomer();
      const productId = await createProduct({ priceCents: 2590, stock: 5 });
      const proposal = await propose(customer, [{ productId, quantity: 2 }]);

      const placed = await confirm(customer.token, proposal.id).expect(201);
      const list = await http()
        .get('/orders')
        .set(auth(customer.token))
        .expect(200);

      const orders = (list.body as { data: OrderResponse[] }).data;
      expect(orders).toHaveLength(1);
      expect(orders[0]).toEqual(placed.body);
      expect(orders[0]).toMatchObject({
        userId: customer.user.id,
        totalCents: 5180,
        items: [{ productId, quantity: 2, unitPriceCents: 2590 }],
      });
    });
  });

  describe('cancel', () => {
    it('returns the proposal as CANCELLED, twice (idempotent); confirm then gets PROPOSAL_CANCELLED (X8)', async () => {
      const customer = await newCustomer();
      const productId = await createProduct({ priceCents: 4990, stock: 5 });
      const proposal = await propose(customer, [{ productId, quantity: 2 }]);

      const first = await cancel(customer.token, proposal.id).expect(200);
      const second = await cancel(customer.token, proposal.id).expect(200);
      const confirmed = await confirm(customer.token, proposal.id).expect(409);

      // The service returns a class instance; compare its JSON, as the client receives it.
      const asJson = JSON.parse(JSON.stringify(proposal)) as Record<
        string,
        unknown
      >;
      expect(first.body).toEqual({
        ...asJson,
        status: ProposalStatus.CANCELLED,
        warnings: [],
      });
      expect(second.body).toEqual(first.body);
      expect(errorOf(confirmed).code).toBe('PROPOSAL_CANCELLED');
      expect(await stockOf(productId)).toBe(5);
    });

    it('cancelling a confirmed proposal → 409 PROPOSAL_ALREADY_CONFIRMED (X8)', async () => {
      const customer = await newCustomer();
      const productId = await createProduct({ stock: 5 });
      const proposal = await propose(customer, [{ productId, quantity: 1 }]);
      await confirm(customer.token, proposal.id).expect(201);

      const res = await cancel(customer.token, proposal.id).expect(409);

      expect(errorOf(res).code).toBe('PROPOSAL_ALREADY_CONFIRMED');
      expect((await proposalRow(proposal.id)).status).toBe('CONFIRMED');
    });

    it('allows cancelling an expired open proposal', async () => {
      const customer = await newCustomer();
      const productId = await createProduct();
      const proposal = await propose(customer, [{ productId, quantity: 1 }]);
      await dataSource.query(
        `UPDATE order_proposals SET expires_at = now() - interval '1 second' WHERE id = $1`,
        [proposal.id],
      );

      const res = await cancel(customer.token, proposal.id).expect(200);

      expect((res.body as ProposalResponse).status).toBe('CANCELLED');
    });
  });

  describe('access', () => {
    it('X7: another customer confirming or cancelling my proposal gets 404; nothing changes', async () => {
      const [owner, other] = await Promise.all([newCustomer(), newCustomer()]);
      const productId = await createProduct({ stock: 5 });
      const proposal = await propose(owner, [{ productId, quantity: 1 }]);

      const confirmRes = await confirm(other.token, proposal.id).expect(404);
      const cancelRes = await cancel(other.token, proposal.id).expect(404);

      expect(errorOf(confirmRes).code).toBe('NOT_FOUND');
      expect(errorOf(cancelRes).code).toBe('NOT_FOUND');
      expect(await proposalRow(proposal.id)).toEqual({
        status: 'OPEN',
        order_id: null,
        confirmed_at: null,
      });
      expect(await stockOf(productId)).toBe(5);
      expect(await ordersOf(other.user.id)).toBe(0);
    });

    it('answers 404 for a proposal that does not exist', async () => {
      const customer = await newCustomer();
      const res = await confirm(customer.token, randomUUID()).expect(404);
      expect(errorOf(res).code).toBe('NOT_FOUND');
      await cancel(customer.token, randomUUID()).expect(404);
    });

    it('L1: an admin token on confirm or cancel → 403', async () => {
      const adminToken = await tokenFor(app, UserRole.ADMIN);
      const customer = await newCustomer();
      const productId = await createProduct();
      const proposal = await propose(customer, [{ productId, quantity: 1 }]);

      const confirmRes = await confirm(adminToken, proposal.id).expect(403);
      await cancel(adminToken, proposal.id).expect(403);

      expect(errorOf(confirmRes).code).toBe('FORBIDDEN');
      expect((await proposalRow(proposal.id)).status).toBe('OPEN');
    });

    it('rejects a non-UUID id with 400 VALIDATION_ERROR', async () => {
      const customer = await newCustomer();

      const confirmRes = await confirm(customer.token, 'not-a-uuid').expect(
        400,
      );
      const cancelRes = await cancel(customer.token, 'not-a-uuid').expect(400);

      expect(errorOf(confirmRes).code).toBe('VALIDATION_ERROR');
      expect(errorOf(cancelRes).code).toBe('VALIDATION_ERROR');
    });

    it('requires a token', async () => {
      await http().post(`/order-proposals/${randomUUID()}/confirm`).expect(401);
    });
  });
});
