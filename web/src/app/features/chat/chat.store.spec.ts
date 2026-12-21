import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { Subject, of, throwError, type Observable } from 'rxjs';
import type {
  ChatMessageDto,
  ChatResponse,
  Order,
  ProposalResponse,
} from '../../core/api/api.models';
import { ChatApi } from '../../core/api/chat.api';
import { ProposalsApi } from '../../core/api/proposals.api';
import { CHAT_ERROR_TEXT, ChatStore, MAX_MESSAGE_CHARS } from './chat.store';

const proposal: ProposalResponse = {
  id: 'proposal-1',
  status: 'OPEN',
  expiresAt: '2030-01-01T00:00:00.000Z',
  totalCents: 9980,
  totalFormatted: '₪99.80',
  items: [
    {
      productId: 'p-1',
      productName: 'Blue mug',
      quantity: 2,
      unitPriceCents: 4990,
      lineTotalCents: 9980,
      availableStock: 5,
    },
  ],
  warnings: [],
};

function httpError(status: number, body?: unknown): HttpErrorResponse {
  return new HttpErrorResponse({ status, error: body });
}

describe('ChatStore', () => {
  let store: ChatStore;
  let send: ReturnType<typeof vi.fn<(messages: ChatMessageDto[]) => Observable<ChatResponse>>>;
  let confirm: ReturnType<typeof vi.fn<(id: string) => Observable<Order>>>;
  let cancel: ReturnType<typeof vi.fn<(id: string) => Observable<ProposalResponse>>>;

  beforeEach(() => {
    sessionStorage.clear();
    send = vi.fn();
    confirm = vi.fn();
    cancel = vi.fn();
    TestBed.configureTestingModule({
      providers: [
        { provide: ChatApi, useValue: { send } },
        { provide: ProposalsApi, useValue: { confirm, cancel } },
      ],
    });
    store = TestBed.inject(ChatStore);
    store.useUser('user-1');
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const roles = () => store.messages().map((m) => m.role);
  const sentHistory = (call = 0) => send.mock.calls[call]?.[0];

  it('appends the user message at once, then the assistant reply (UC1)', async () => {
    const reply = new Subject<ChatResponse>();
    send.mockReturnValue(reply);

    const done = store.send('  hello  ');
    expect(store.messages()).toMatchObject([{ role: 'user', text: 'hello' }]);
    expect(store.isSending()).toBe(true);

    reply.next({ reply: 'Hi!', products: [], proposal });
    reply.complete();
    await done;

    expect(roles()).toEqual(['user', 'assistant']);
    expect(store.messages()[1]).toMatchObject({
      text: 'Hi!',
      proposal: { data: proposal, state: 'open' },
    });
    expect(store.messages()[1]?.products).toBeUndefined();
    expect(store.isSending()).toBe(false);
  });

  it('ignores empty and too-long messages', async () => {
    await store.send('   ');
    await store.send('x'.repeat(MAX_MESSAGE_CHARS + 1));
    expect(send).not.toHaveBeenCalled();
    expect(store.messages()).toEqual([]);
  });

  it('allows one request at a time', async () => {
    const reply = new Subject<ChatResponse>();
    send.mockReturnValue(reply);

    const first = store.send('one');
    await store.send('two');
    expect(send).toHaveBeenCalledTimes(1);
    expect(roles()).toEqual(['user']);

    reply.next({ reply: 'ok' });
    reply.complete();
    await first;
  });

  it('sends only the last 20 user/assistant texts, never errors, products or proposals (UC9, S8)', async () => {
    send.mockReturnValueOnce(throwError(() => httpError(0)));
    await store.send('first');
    send.mockReturnValue(of({ reply: 'answer', products: [], proposal }));
    for (let i = 0; i < 12; i += 1) {
      await store.send(`question ${i}`);
    }

    const history = sentHistory(12) ?? [];
    expect(history).toHaveLength(20);
    expect(history.at(-1)).toEqual({ role: 'user', content: 'question 11' });
    for (const message of history) {
      expect(Object.keys(message).sort()).toEqual(['content', 'role']);
      expect(['user', 'assistant']).toContain(message.role);
    }
    expect(JSON.stringify(history)).not.toContain(CHAT_ERROR_TEXT.generic);
    expect(JSON.stringify(history)).not.toContain('proposal-1');
  });

  it('cuts a long assistant reply to the API limit when sending it back', async () => {
    send.mockReturnValueOnce(of({ reply: 'y'.repeat(5000) }));
    await store.send('tell me everything');
    send.mockReturnValueOnce(of({ reply: 'ok' }));
    await store.send('thanks');

    expect(sentHistory(1)?.[1]?.content).toHaveLength(MAX_MESSAGE_CHARS);
  });

  it('appends an error bubble on failure, and Retry resends without duplicating the message (UC5)', async () => {
    send.mockReturnValueOnce(
      throwError(() => httpError(503, { code: 'CHAT_UNAVAILABLE', message: 'x' })),
    );
    await store.send('hello');

    expect(roles()).toEqual(['user', 'error']);
    expect(store.messages()[1]?.text).toBe(CHAT_ERROR_TEXT.unavailable);

    send.mockReturnValueOnce(of({ reply: 'Hi!' }));
    await store.retry(store.messages()[1]?.id ?? '');

    expect(roles()).toEqual(['user', 'assistant']);
    expect(sentHistory(1)).toEqual([{ role: 'user', content: 'hello' }]);
  });

  it('explains a 429 with the wait time and enables Retry after it', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(1_000_000);
    send.mockReturnValueOnce(
      throwError(() =>
        httpError(429, {
          code: 'CHAT_RATE_LIMITED',
          message: 'x',
          details: { retryAfterSeconds: 42 },
        }),
      ),
    );
    await store.send('hello');

    expect(store.messages()[1]).toMatchObject({
      role: 'error',
      text: CHAT_ERROR_TEXT.rateLimited(42),
      retryAt: 1_042_000,
    });
  });

  it('shows a generic error for a network failure or a 500', async () => {
    send.mockReturnValueOnce(throwError(() => httpError(0)));
    await store.send('a');
    send.mockReturnValueOnce(
      throwError(() => httpError(500, { code: 'INTERNAL_ERROR', message: 'x' })),
    );
    await store.send('b');
    expect(
      store
        .messages()
        .filter((m) => m.role === 'error')
        .map((m) => m.text),
    ).toEqual([CHAT_ERROR_TEXT.generic, CHAT_ERROR_TEXT.generic]);
  });

  it('keeps the conversation per user in sessionStorage', async () => {
    send.mockReturnValue(of({ reply: 'Hi!' }));
    await store.send('hello');

    store.useUser('user-2');
    expect(store.messages()).toEqual([]);
    store.useUser('user-1');
    expect(roles()).toEqual(['user', 'assistant']);
    expect(sessionStorage.getItem('stockwise.chat.user-1')).toContain('hello');
  });

  it('keeps working in memory when sessionStorage throws', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('SecurityError');
    });
    send.mockReturnValue(of({ reply: 'Hi!' }));

    await store.send('hello');
    store.useUser(null);
    store.useUser('user-1');

    expect(roles()).toEqual(['user', 'assistant']);
  });

  it('forgets the conversation on logout, but not when the user only becomes null (401, UC6)', async () => {
    send.mockReturnValue(of({ reply: 'Hi!' }));
    await store.send('hello');

    store.useUser(null); // What a 401 does: the session is cleared, the chat is kept.
    store.useUser('user-1');
    expect(store.messages()).toHaveLength(2);

    store.forgetUser('user-1');
    expect(store.messages()).toEqual([]);
    expect(sessionStorage.getItem('stockwise.chat.user-1')).toBeNull();
  });

  it('clear() starts a new conversation', async () => {
    send.mockReturnValue(of({ reply: 'Hi!' }));
    await store.send('hello');
    store.clear();
    expect(store.messages()).toEqual([]);
  });

  it('reopens a proposal left "confirming" by a reload (confirm is safe to repeat)', async () => {
    send.mockReturnValue(of({ reply: 'Card below', proposal }));
    await store.send('buy');
    const messageId = store.messages()[1]?.id ?? '';
    confirm.mockReturnValue(new Subject<Order>()); // Never answers: the page "reloads".
    void store.confirmProposal(messageId);
    expect(store.messages()[1]?.proposal?.state).toBe('confirming');

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        { provide: ChatApi, useValue: { send } },
        { provide: ProposalsApi, useValue: { confirm, cancel } },
      ],
    });
    const reloaded = TestBed.inject(ChatStore);
    reloaded.useUser('user-1');
    expect(reloaded.messages()[1]?.proposal?.state).toBe('open');
  });
});
