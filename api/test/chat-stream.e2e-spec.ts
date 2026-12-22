import { randomUUID } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import type { INestApplication } from '@nestjs/common';
import request, { type Response } from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import type { ErrorResponseBody } from '../src/common/filters/all-exceptions.filter.js';
import { CHAT_RATE_LIMIT } from '../src/modules/chat/chat.constants.js';
import type { ToolCall } from '../src/modules/chat/llm/llm-client.js';
import {
  LlmBlockedError,
  LlmTimeoutError,
} from '../src/modules/chat/llm/llm-errors.js';
import { MockLlmClient } from '../src/modules/chat/llm/mock.client.js';
import { UserRole } from '../src/modules/users/entities/user-role.enum.js';
import { createTestApp } from './support/create-test-app.js';
import { tokenFor } from './support/tokens.js';

interface StreamEvent {
  id: number;
  event: string;
  data: Record<string, unknown>;
}

const toolCall = (...calls: ToolCall[]) => ({
  type: 'tool_calls' as const,
  calls,
  usage: { totalTokens: 0 },
});

/** Splits a whole event-stream body into events; comment lines (`: ping`) are skipped. */
function parseEvents(body: string): StreamEvent[] {
  return body
    .split('\n\n')
    .filter((block) => block.trim() && !block.startsWith(':'))
    .map((block) => {
      const field = (name: string) =>
        block
          .split('\n')
          .find((line) => line.startsWith(`${name}: `))
          ?.slice(name.length + 2) ?? '';
      return {
        id: Number(field('id')),
        event: field('event'),
        data: JSON.parse(field('data')) as Record<string, unknown>,
      };
    });
}

/** Reads the whole response body as text, whatever its content type. */
function asText(
  res: Response,
  done: (error: Error | null, body: string) => void,
) {
  // Supertest hands the parser the raw Node response.
  const raw = res as unknown as IncomingMessage;
  let body = '';
  raw.setEncoding('utf8');
  raw.on('data', (chunk: string) => (body += chunk));
  raw.on('end', () => done(null, body));
}

describe('Chat stream (e2e, scripted MockLlmClient — never the real model)', () => {
  const llm = new MockLlmClient();
  let app: INestApplication<App>;
  let dataSource: DataSource;

  beforeAll(async () => {
    app = await createTestApp([], llm);
    dataSource = app.get(DataSource);
  });

  beforeEach(() => {
    llm.reset();
  });

  afterAll(async () => {
    await app.close();
  });

  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
  const ask = (content: string) => ({
    messages: [{ role: 'user', content }],
  });

  function stream(token: string | undefined, body: unknown) {
    const req = request(app.getHttpServer()).post('/chat/stream');
    if (token) void req.set(auth(token));
    return req
      .send(body as object)
      .buffer(true)
      .parse(asText);
  }

  const events = (res: Response) => parseEvents(res.body as string);
  const terminals = (all: StreamEvent[]) =>
    all.filter((e) => e.event === 'done' || e.event === 'error');

  async function createProduct(): Promise<{ id: string; name: string }> {
    const name = `Stream test ${randomUUID()}`;
    const rows: { id: string }[] = await dataSource.query(
      `INSERT INTO products (name, price_cents, stock) VALUES ($1, 4500, 10) RETURNING id`,
      [name],
    );
    const id = rows[0]?.id;
    if (!id) throw new Error('product insert failed');
    return { id, name };
  }

  it('streams steps, products, proposal and text with increasing ids and one done at the end (ST5)', async () => {
    const token = await tokenFor(app, UserRole.CUSTOMER);
    const product = await createProduct();
    llm.enqueue(
      toolCall({ name: 'search_products', args: { query: product.name } }),
      toolCall({
        name: 'propose_order',
        args: { items: [{ productId: product.id, quantity: 2 }] },
      }),
      {
        chunks: [
          { type: 'text', text: 'Please review ' },
          { type: 'text', text: 'the card.' },
        ],
      },
    );

    const res = await stream(token, ask('buy 2')).expect(200);

    expect(res.headers['content-type']).toBe(
      'text/event-stream; charset=utf-8',
    );
    expect(res.headers['cache-control']).toBe('no-cache');
    expect(res.headers['x-accel-buffering']).toBe('no');
    const all = events(res);
    expect(all.map((e) => e.id)).toEqual(all.map((_e, i) => i + 1));
    expect(
      all.map((e) =>
        e.event === 'status' ? `status:${String(e.data.step)}` : e.event,
      ),
    ).toEqual([
      'status:thinking',
      'status:searching_products',
      'products',
      'status:preparing_proposal',
      'proposal',
      'delta',
      'delta',
      'done',
    ]);
    const products = all.find((e) => e.event === 'products')?.data.products as {
      productId: string;
    }[];
    expect(products.map((p) => p.productId)).toEqual([product.id]);
    const proposal = all.find((e) => e.event === 'proposal')?.data.proposal as {
      totalCents: number;
      status: string;
    };
    expect(proposal).toMatchObject({ totalCents: 9000, status: 'OPEN' });
    expect(all.at(-1)?.data).toEqual({ reply: 'Please review the card.' });
  });

  it('turns a model failure into one error event on a 200 stream (ST2, ST5)', async () => {
    const token = await tokenFor(app, UserRole.CUSTOMER);
    llm.enqueue({
      chunks: [{ type: 'text', text: 'Partial' }, new LlmTimeoutError()],
    });

    const res = await stream(token, ask('x')).expect(200);

    const all = events(res);
    expect(all.map((e) => e.event)).toEqual(['status', 'delta', 'error']);
    expect(terminals(all)).toHaveLength(1);
    expect(all.at(-1)?.data).toEqual({
      code: 'CHAT_UNAVAILABLE',
      message: 'The assistant took too long to answer. Please try again.',
    });
  });

  it('reports an unexpected error as an event on the started stream, never through the JSON filter', async () => {
    const token = await tokenFor(app, UserRole.CUSTOMER);
    llm.enqueue(new Error('unexpected, with internal details'));

    const res = await stream(token, ask('x')).expect(200);

    expect(res.headers['content-type']).toBe(
      'text/event-stream; charset=utf-8',
    );
    const all = events(res);
    expect(terminals(all)).toHaveLength(1);
    expect(all.at(-1)).toMatchObject({
      event: 'error',
      data: { code: 'INTERNAL_ERROR', message: 'An unexpected error occurred' },
    });
  });

  it('marks a safety block with reason "blocked"', async () => {
    const token = await tokenFor(app, UserRole.CUSTOMER);
    llm.enqueue(new LlmBlockedError('SAFETY'));

    const res = await stream(token, ask('x')).expect(200);

    expect(events(res).at(-1)?.data).toMatchObject({
      code: 'CHAT_UNAVAILABLE',
      details: { reason: 'blocked' },
    });
  });

  describe('errors before the stream starts are normal JSON (ST3)', () => {
    const expectJsonError = (res: Response, code: string) => {
      expect(res.headers['content-type']).toMatch(/^application\/json/);
      expect((res.body as ErrorResponseBody).code).toBe(code);
    };

    it('400 for an invalid body; the model is never called', async () => {
      const token = await tokenFor(app, UserRole.CUSTOMER);
      const res = await request(app.getHttpServer())
        .post('/chat/stream')
        .set(auth(token))
        .send({ messages: [{ role: 'tool', content: 'x' }] })
        .expect(400);
      expectJsonError(res, 'VALIDATION_ERROR');
      expect(llm.requests).toHaveLength(0);
    });

    it('401 without a token', async () => {
      const res = await request(app.getHttpServer())
        .post('/chat/stream')
        .send(ask('x'))
        .expect(401);
      expectJsonError(res, 'UNAUTHORIZED');
    });

    it('403 for an admin', async () => {
      const token = await tokenFor(app, UserRole.ADMIN);
      const res = await request(app.getHttpServer())
        .post('/chat/stream')
        .set(auth(token))
        .send(ask('x'))
        .expect(403);
      expectJsonError(res, 'FORBIDDEN');
      expect(llm.requests).toHaveLength(0);
    });

    it(`429 once ${CHAT_RATE_LIMIT} streams were sent (each stream counts as one message)`, async () => {
      const token = await tokenFor(app, UserRole.CUSTOMER);
      for (let i = 0; i < CHAT_RATE_LIMIT; i += 1) {
        await stream(token, ask(`message ${i}`)).expect(200);
      }
      const res = await request(app.getHttpServer())
        .post('/chat/stream')
        .set(auth(token))
        .send(ask('one more'))
        .expect(429);
      expectJsonError(res, 'CHAT_RATE_LIMITED');
      expect(llm.requests).toHaveLength(CHAT_RATE_LIMIT);
    });
  });
});
