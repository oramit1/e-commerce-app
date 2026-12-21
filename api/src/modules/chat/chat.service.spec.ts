import { Logger } from '@nestjs/common';
import type { AuthUser } from '../../common/auth/auth-user.js';
import { ChatUnavailableError } from '../../common/errors/app-error.js';
import type { OrderResponse } from '../orders/dto/order.response.js';
import { OrderStatus } from '../orders/entities/order-status.enum.js';
import type { ProposalResponse } from '../proposals/dto/proposal.response.js';
import { ProposalStatus } from '../proposals/entities/proposal-status.enum.js';
import { UserRole } from '../users/entities/user-role.enum.js';
import {
  FALLBACK_REPLY,
  MAX_TOOL_ROUNDS,
  type ChatTimeouts,
} from './chat.constants.js';
import {
  ChatService,
  SECOND_PROPOSAL_ERROR,
  TOO_MANY_CALLS_ERROR,
} from './chat.service.js';
import type { ChatMessageDto } from './dto/chat-request.dto.js';
import type {
  LlmClient,
  LlmMessage,
  LlmResult,
  ToolCall,
} from './llm/llm-client.js';
import {
  LlmBlockedError,
  LlmRateLimitedError,
  LlmTimeoutError,
  LlmUnavailableError,
} from './llm/llm-errors.js';
import { MockLlmClient } from './llm/mock.client.js';
import type { CatalogPort, CatalogProduct } from './ports/catalog.port.js';
import type { OrdersPort } from './ports/orders.port.js';
import type { ProposalsPort } from './ports/proposals.port.js';
import { ToolRegistry } from './tools/tool-registry.js';

const user: AuthUser = {
  id: '99999999-9999-4999-8999-999999999999',
  email: 'secret.customer@shop.com',
  role: UserRole.CUSTOMER,
};
// 2026-12-21 10:00 in Israel (UTC+2 in winter).
const NOW = Date.parse('2026-12-21T08:00:00.000Z');

const product = (n: number): CatalogProduct => ({
  id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
  name: `Mug ${n}`,
  description: null,
  priceCents: 1000 + n,
  stock: 5,
});

const order: OrderResponse = {
  id: '22222222-2222-4222-8222-222222222222',
  userId: user.id,
  status: OrderStatus.CREATED,
  totalCents: 2000,
  createdAt: '2026-12-20T10:00:00.000Z',
  items: [
    {
      productId: product(1).id,
      productName: 'Mug 1',
      quantity: 2,
      unitPriceCents: 1000,
      lineTotalCents: 2000,
    },
  ],
};

const proposal: ProposalResponse = {
  id: 'proposal-1',
  status: ProposalStatus.OPEN,
  expiresAt: '2026-12-21T08:10:00.000Z',
  totalCents: 1001,
  totalFormatted: '₪10.01',
  items: [],
  warnings: [],
};

const text = (reply: string): LlmResult => ({
  type: 'text',
  text: reply,
  usage: { totalTokens: 10 },
});
const calls = (
  ...toolCalls: ToolCall[]
): Extract<LlmResult, { type: 'tool_calls' }> => ({
  type: 'tool_calls',
  calls: toolCalls,
  usage: { totalTokens: 20 },
});
const ask = (content: string): ChatMessageDto[] => [{ role: 'user', content }];

const TIMEOUTS: ChatTimeouts = { callTimeoutMs: 30_000, turnBudgetMs: 60_000 };

function setup(
  script: (LlmResult | Error)[],
  llm?: LlmClient,
  clock: { now(): number } = { now: () => NOW },
  timeouts: ChatTimeouts = TIMEOUTS,
) {
  const mock = new MockLlmClient(script);
  const catalog = {
    search: vi
      .fn<CatalogPort['search']>()
      .mockResolvedValue([product(1), product(2)]),
    getById: vi
      .fn<CatalogPort['getById']>()
      .mockImplementation((_u, id) =>
        Promise.resolve(id === product(3).id ? product(3) : null),
      ),
  };
  const orders = {
    listMine: vi.fn<OrdersPort['listMine']>().mockResolvedValue([order]),
    getMine: vi.fn<OrdersPort['getMine']>().mockResolvedValue(order),
    summarizeMine: vi
      .fn<OrdersPort['summarizeMine']>()
      .mockResolvedValue({ orderCount: 1, totalCents: 2000 }),
  };
  const proposals = {
    create: vi.fn<ProposalsPort['create']>().mockResolvedValue(proposal),
  };
  const service = new ChatService(
    llm ?? mock,
    new ToolRegistry(catalog, orders, proposals),
    clock,
    timeouts,
  );
  return { service, mock, catalog, orders, proposals };
}

/** The tool results the model received in its N-th request (0-based). */
function toolResultsSentIn(mock: MockLlmClient, request: number) {
  const messages: LlmMessage[] = mock.requests[request]?.messages ?? [];
  const last = messages.at(-1);
  return last?.role === 'tool' ? last.results : [];
}

describe('ChatService.reply', () => {
  let logs: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    logs = vi
      .spyOn(Logger.prototype, 'log')
      .mockImplementation(() => undefined);
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('returns a text reply with the prompt, the tools and the text history', async () => {
    const { service, mock } = setup([text('Hello!')]);

    const response = await service.reply(user, [
      { role: 'user', content: 'hi' },
      { role: 'assistant', content: 'Hi, how can I help?' },
      { role: 'user', content: 'anything new?' },
    ]);

    expect(response).toEqual({ reply: 'Hello!' });
    const [request] = mock.requests;
    expect(request?.system).toContain('Today is Monday, 2026-12-21');
    expect(request?.tools).toHaveLength(6);
    expect(request?.messages).toEqual([
      { role: 'user', text: 'hi' },
      { role: 'assistant', text: 'Hi, how can I help?' },
      { role: 'user', text: 'anything new?' },
    ]);
  });

  it('runs one tool round, sends the results back, then returns the products', async () => {
    const { service, mock, catalog } = setup([
      {
        ...calls({ id: 'c1', name: 'search_products', args: { query: 'mug' } }),
        providerData: { opaque: 'signature' },
      },
      text('I found two mugs.'),
    ]);

    const response = await service.reply(user, ask('mugs?'));

    expect(catalog.search).toHaveBeenCalledWith('mug', undefined);
    expect(response.reply).toBe('I found two mugs.');
    expect(response.products?.map((p) => p.name)).toEqual(['Mug 1', 'Mug 2']);
    const second = mock.requests[1]?.messages ?? [];
    // The provider's opaque data goes back unchanged with the tool call.
    expect(second[1]).toEqual({
      role: 'assistant',
      toolCalls: [
        { id: 'c1', name: 'search_products', args: { query: 'mug' } },
      ],
      providerData: { opaque: 'signature' },
    });
    expect(toolResultsSentIn(mock, 1)).toEqual([
      {
        callId: 'c1',
        name: 'search_products',
        response: {
          output: { products: response.products },
        },
      },
    ]);
  });

  it('answers an unknown tool with an error result and carries on (S4)', async () => {
    const { service, mock } = setup([
      calls({ name: 'drop_tables', args: {} }),
      text('Sorry.'),
    ]);

    await expect(service.reply(user, ask('x'))).resolves.toEqual({
      reply: 'Sorry.',
    });
    expect(toolResultsSentIn(mock, 1)).toEqual([
      { name: 'drop_tables', response: { error: 'Unknown tool: drop_tables' } },
    ]);
  });

  it(`stops after ${MAX_TOOL_ROUNDS} tool rounds with the fallback reply (S5)`, async () => {
    const loop = Array.from({ length: 10 }, () =>
      calls({ name: 'search_products', args: { query: 'mug' } }),
    );
    const { service, mock } = setup(loop);

    const response = await service.reply(user, ask('x'));

    expect(response.reply).toBe(FALLBACK_REPLY);
    expect(mock.requests).toHaveLength(MAX_TOOL_ROUNDS);
  });

  it('creates only one proposal when the model proposes twice in one reply (S6)', async () => {
    const items = [{ productId: product(1).id, quantity: 1 }];
    const { service, mock, proposals } = setup([
      calls(
        { name: 'propose_order', args: { items } },
        { name: 'propose_order', args: { items } },
      ),
      calls({ name: 'propose_order', args: { items } }),
      text('Please review the card.'),
    ]);

    const response = await service.reply(user, ask('buy it'));

    expect(proposals.create).toHaveBeenCalledTimes(1);
    expect(response.proposal).toBe(proposal);
    expect(toolResultsSentIn(mock, 1)[1]?.response).toEqual({
      error: SECOND_PROPOSAL_ERROR,
    });
    // A later round in the same reply is refused too.
    expect(toolResultsSentIn(mock, 2)[0]?.response).toEqual({
      error: SECOND_PROPOSAL_ERROR,
    });
  });

  it('runs at most 5 calls in one round and answers the rest with an error', async () => {
    const seven = Array.from({ length: 7 }, () => ({
      name: 'search_products',
      args: { query: 'mug' },
    }));
    const { service, mock, catalog } = setup([calls(...seven), text('done')]);

    await service.reply(user, ask('x'));

    expect(catalog.search).toHaveBeenCalledTimes(5);
    const results = toolResultsSentIn(mock, 1);
    expect(results).toHaveLength(7);
    expect(results.slice(5).map((r) => r.response)).toEqual([
      { error: TOO_MANY_CALLS_ERROR },
      { error: TOO_MANY_CALLS_ERROR },
    ]);
  });

  it('returns products newest first, without duplicates, at most 10', async () => {
    const many = Array.from({ length: 12 }, (_, i) => product(i + 10));
    const { service, catalog } = setup([
      calls({ name: 'search_products', args: { query: 'a' } }),
      calls({ name: 'get_product', args: { productId: product(3).id } }),
      calls({ name: 'search_products', args: { query: 'b' } }),
      text('ok'),
    ]);
    catalog.search
      .mockResolvedValueOnce([product(1), product(2)])
      .mockResolvedValueOnce([product(2), ...many]);

    const response = await service.reply(user, ask('x'));

    const names = response.products?.map((p) => p.name) ?? [];
    expect(names).toHaveLength(10);
    expect(names.slice(0, 3)).toEqual(['Mug 2', 'Mug 10', 'Mug 11']);
    expect(new Set(names).size).toBe(10);
  });

  it('never sends the email or the user id to the model', async () => {
    const { service, mock } = setup([
      calls(
        { name: 'list_my_orders', args: {} },
        { name: 'get_my_order', args: { orderId: order.id } },
        {
          name: 'summarize_my_orders',
          args: { from: '2026-12-01', to: '2026-12-21' },
        },
      ),
      text('ok'),
    ]);

    await service.reply(user, ask('my orders?'));

    const sent = JSON.stringify(mock.requests);
    expect(sent).toContain(order.id);
    expect(sent).not.toContain(user.email);
    expect(sent).not.toContain(user.id);
  });

  it('logs metadata once, never the message content', async () => {
    const { service } = setup([
      calls({ name: 'search_products', args: { query: 'mug' } }),
      text('Two mugs.'),
    ]);

    await service.reply(user, ask('my secret question'));

    expect(logs).toHaveBeenCalledTimes(1);
    const line = String(logs.mock.calls[0]?.[0]);
    expect(line).toContain(`userId=${user.id}`);
    expect(line).toContain('rounds=2');
    expect(line).toContain('tools=search_products');
    expect(line).toContain('tokens=30');
    expect(line).toContain('roundMs=0,0');
    expect(line).toContain('outcome=reply');
    expect(line).not.toContain('secret');
    expect(line).not.toContain('mug');
  });

  it.each([
    ['a timeout', new LlmTimeoutError()],
    ['a 429', new LlmRateLimitedError()],
    ['a 5xx', new LlmUnavailableError(503)],
    ['a safety block', new LlmBlockedError('SAFETY')],
  ])('turns %s into 503 CHAT_UNAVAILABLE (L4, L5)', async (_label, error) => {
    const { service } = setup([error]);
    await expect(service.reply(user, ask('x'))).rejects.toThrow(
      ChatUnavailableError,
    );
  });

  it('logs the provider HTTP status when there is one', async () => {
    const { service } = setup([new LlmUnavailableError(503)]);
    await expect(service.reply(user, ask('x'))).rejects.toThrow(
      ChatUnavailableError,
    );
    const line = String(logs.mock.calls[0]?.[0]);
    expect(line).toContain('outcome=llm_error:LlmUnavailableError');
    expect(line).toContain('httpStatus=503');
  });

  it('stops the loop once the turn budget is spent: no further tools run', async () => {
    // Each model call "takes" 40 s on the clock; the budget is 60 s.
    let now = NOW;
    const search = { name: 'search_products', args: { query: 'mug' } };
    const slow: LlmClient = {
      generate: () => {
        now += 40_000;
        return Promise.resolve(calls(search));
      },
    };
    const { service, catalog } = setup([], slow, { now: () => now });

    await expect(service.reply(user, ask('mugs'))).rejects.toThrow(
      ChatUnavailableError,
    );
    // Round 1 (0–40 s) ran its tool; round 2 ended at 80 s, past the budget, so its tool didn't run.
    expect(catalog.search).toHaveBeenCalledTimes(1);
    const line = String(logs.mock.calls[0]?.[0]);
    expect(line).toContain('rounds=2');
    expect(line).toContain('roundMs=40000,40000');
    expect(line).toContain('outcome=llm_error:ChatTurnBudgetError');
  });

  it('caps a model call at what is left of the turn budget', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    const search = { name: 'search_products', args: { query: 'mug' } };
    let generated = 0;
    // Round 1 takes 25 s. Round 2 hangs: with a 45 s budget only 20 s are left, which is less
    // than the 30 s call timeout, so the call is cut at 45 s as a budget error.
    const slow: LlmClient = {
      generate: () => {
        generated += 1;
        return generated === 1
          ? new Promise((resolve) =>
              setTimeout(() => resolve(calls(search)), 25_000),
            )
          : new Promise<LlmResult>(() => undefined);
      },
    };
    const { service } = setup(
      [],
      slow,
      { now: () => Date.now() },
      {
        callTimeoutMs: 30_000,
        turnBudgetMs: 45_000,
      },
    );

    const reply = service.reply(user, ask('mugs'));
    const assertion = expect(reply).rejects.toThrow(ChatUnavailableError);
    await vi.advanceTimersByTimeAsync(44_999);
    expect(logs).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await assertion;
    const line = String(logs.mock.calls[0]?.[0]);
    expect(line).toContain('roundMs=25000,20000');
    expect(line).toContain('outcome=llm_error:ChatTurnBudgetError');
  });

  it('enforces the deadline even if the client ignores the abort signal (L4)', async () => {
    vi.useFakeTimers();
    let receivedSignal: AbortSignal | undefined;
    const hanging: LlmClient = {
      generate: (_request, signal) => {
        receivedSignal = signal;
        return new Promise<LlmResult>(() => undefined);
      },
    };
    const { service } = setup([], hanging);

    const reply = service.reply(user, ask('x'));
    const assertion = expect(reply).rejects.toThrow(ChatUnavailableError);
    await vi.advanceTimersByTimeAsync(TIMEOUTS.callTimeoutMs);
    await assertion;
    expect(receivedSignal?.aborted).toBe(true);
  });
});
