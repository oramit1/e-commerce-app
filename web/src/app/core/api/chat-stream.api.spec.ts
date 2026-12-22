import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { firstValueFrom, lastValueFrom, toArray } from 'rxjs';
import { environment } from '../../../environments/environment';
import { AuthService } from '../auth/auth.service';
import type { ChatStreamEvent } from './api.models';
import { ChatApi } from './chat.api';

const STREAM_URL = `${environment.apiUrl}/chat/stream`;
const messages = [{ role: 'user' as const, content: 'hi' }];
const encoder = new TextEncoder();

/** A streamed body delivered in exactly these byte chunks. */
function body(...chunks: (string | Uint8Array)[]): ReadableStream<Uint8Array> {
  return new ReadableStream({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(typeof chunk === 'string' ? encoder.encode(chunk) : chunk);
      }
      controller.close();
    },
  });
}

const sse = (id: number, event: string, data: unknown) =>
  `id: ${id}\nevent: ${event}\ndata: ${JSON.stringify(data)}\n\n`;

describe('ChatApi.stream', () => {
  let api: ChatApi;
  let fetchMock: ReturnType<typeof vi.fn<typeof fetch>>;

  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem('stockwise.token', 'jwt-123');
    fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal('fetch', fetchMock);
    TestBed.configureTestingModule({
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    });
    api = TestBed.inject(ChatApi);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const events = () => lastValueFrom(api.stream(messages).pipe(toArray()));

  it('POSTs the messages with the token and reads the events in order', async () => {
    fetchMock.mockResolvedValue(
      new Response(
        body(
          sse(1, 'status', { step: 'thinking' }),
          ': ping\n\n',
          sse(2, 'delta', { text: 'Hel' }) + sse(3, 'delta', { text: 'lo' }),
          sse(4, 'done', { reply: 'Hello' }),
        ),
        { status: 200, headers: { 'Content-Type': 'text/event-stream' } },
      ),
    );

    await expect(events()).resolves.toEqual([
      { type: 'status', step: 'thinking' },
      { type: 'delta', text: 'Hel' },
      { type: 'delta', text: 'lo' },
      { type: 'done', reply: 'Hello' },
    ]);
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe(STREAM_URL);
    expect(init?.method).toBe('POST');
    expect(init?.body).toBe(JSON.stringify({ messages }));
    expect((init?.headers as Record<string, string>)['Authorization']).toBe('Bearer jwt-123');
  });

  it('keeps Hebrew intact when a character is split between chunks (ST4)', async () => {
    const bytes = encoder.encode(
      sse(1, 'delta', { text: 'שלום' }) + sse(2, 'done', { reply: 'שלום' }),
    );
    // 'ש' is two bytes in UTF-8: cut between them.
    const cut = bytes.indexOf(0xd7) + 1;
    fetchMock.mockResolvedValue(
      new Response(body(bytes.slice(0, cut), bytes.slice(cut)), { status: 200 }),
    );

    const all = await events();
    expect(all[0]).toEqual({ type: 'delta', text: 'שלום' });
  });

  it('passes an error event through as data (the stream had started)', async () => {
    fetchMock.mockResolvedValue(
      new Response(
        body(
          sse(1, 'delta', { text: 'Part' }),
          sse(2, 'error', {
            code: 'CHAT_UNAVAILABLE',
            message: 'x',
            details: { reason: 'blocked' },
          }),
        ),
        { status: 200 },
      ),
    );

    await expect(events()).resolves.toEqual([
      { type: 'delta', text: 'Part' },
      {
        type: 'error',
        error: { code: 'CHAT_UNAVAILABLE', message: 'x', details: { reason: 'blocked' } },
      },
    ]);
  });

  it('errors with the JSON body, like HttpClient, when the stream never started (429)', async () => {
    const error = {
      code: 'CHAT_RATE_LIMITED',
      message: 'Too many',
      details: { retryAfterSeconds: 30 },
    };
    fetchMock.mockResolvedValue(Response.json(error, { status: 429 }));

    const failure = await events().catch((e: unknown) => e);
    expect(failure).toBeInstanceOf(HttpErrorResponse);
    expect((failure as HttpErrorResponse).status).toBe(429);
    expect((failure as HttpErrorResponse).error).toEqual(error);
  });

  it('logs out and redirects on 401, like the interceptor', async () => {
    const auth = TestBed.inject(AuthService);
    const router = TestBed.inject(Router);
    const navigate = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    vi.spyOn(router, 'url', 'get').mockReturnValue('/catalog');
    fetchMock.mockResolvedValue(
      Response.json({ code: 'UNAUTHORIZED', message: 'Authentication required' }, { status: 401 }),
    );

    await expect(events()).rejects.toBeInstanceOf(HttpErrorResponse);
    expect(auth.token()).toBeNull();
    expect(navigate).toHaveBeenCalledWith(['/login'], { queryParams: { returnUrl: '/catalog' } });
  });

  it('errors as a network failure (status 0) when the stream ends without done or error', async () => {
    fetchMock.mockResolvedValue(
      new Response(body(sse(1, 'delta', { text: 'Par' })), { status: 200 }),
    );

    const failure = await events().catch((e: unknown) => e);
    expect((failure as HttpErrorResponse).status).toBe(0);
  });

  it('errors as a network failure when fetch itself fails', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));

    const failure = await events().catch((e: unknown) => e);
    expect((failure as HttpErrorResponse).status).toBe(0);
  });

  it('aborts the request when unsubscribed', async () => {
    let signal: AbortSignal | undefined;
    fetchMock.mockImplementation((_url, init) => {
      signal = init?.signal ?? undefined;
      return new Promise<Response>(() => undefined);
    });

    const subscription = api.stream(messages).subscribe();
    await vi.waitFor(() => expect(signal).toBeDefined());
    subscription.unsubscribe();

    expect(signal?.aborted).toBe(true);
  });

  it('falls back to POST /chat when /chat/stream is not there (404)', async () => {
    fetchMock.mockResolvedValue(
      Response.json({ code: 'NOT_FOUND', message: 'x' }, { status: 404 }),
    );
    const http = TestBed.inject(HttpTestingController);

    const result = lastValueFrom(api.stream(messages).pipe(toArray()));
    await vi.waitFor(() =>
      http.expectOne(`${environment.apiUrl}/chat`).flush({
        reply: 'Hi',
        products: [
          {
            productId: 'p',
            name: 'Mug',
            description: null,
            priceCents: 1,
            priceFormatted: '',
            stock: 1,
          },
        ],
      }),
    );

    const all: ChatStreamEvent[] = await result;
    expect(all.map((e) => e.type)).toEqual(['products', 'done']);
    expect(all.at(-1)).toEqual({ type: 'done', reply: 'Hi' });
    http.verify();
  });

  it('first event arrives before the stream ends', async () => {
    let push: ((text: string) => void) | undefined;
    const live = new ReadableStream<Uint8Array>({
      start(controller) {
        push = (text) => controller.enqueue(encoder.encode(text));
      },
    });
    fetchMock.mockResolvedValue(new Response(live, { status: 200 }));

    const first = firstValueFrom(api.stream(messages));
    await vi.waitFor(() => expect(push).toBeDefined());
    push?.(sse(1, 'status', { step: 'searching_products' }));

    await expect(first).resolves.toEqual({ type: 'status', step: 'searching_products' });
  });
});
