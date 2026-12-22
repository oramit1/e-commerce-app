import { Location } from '@angular/common';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Router } from '@angular/router';
import { Observable, type Subscriber } from 'rxjs';
import { environment } from '../../../environments/environment';
import { AuthService } from '../auth/auth.service';
import { handleUnauthorized } from '../auth/auth.interceptor';
import type { ChatMessageDto, ChatResponse, ChatStreamEvent } from './api.models';
import { SseParser, type SseMessage } from './sse-parser';

const UNAUTHORIZED_STATUS = 401;
const NOT_FOUND_STATUS = 404;

@Injectable({ providedIn: 'root' })
export class ChatApi {
  private readonly http = inject(HttpClient);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly location = inject(Location);
  private readonly url = `${environment.apiUrl}/chat`;
  private readonly streamUrl = `${environment.apiUrl}/chat/stream`;

  send(messages: ChatMessageDto[]): Observable<ChatResponse> {
    return this.http.post<ChatResponse>(this.url, { messages });
  }

  /**
   * POST /chat/stream as events. Unsubscribing aborts the request. Failures before the stream
   * starts (and a dropped connection) error like HttpClient does, with an HttpErrorResponse;
   * failures after it started arrive as an `error` event. Falls back to POST /chat (same events,
   * all at the end) when the endpoint doesn't exist or the browser can't read a stream.
   */
  stream(messages: ChatMessageDto[]): Observable<ChatStreamEvent> {
    return new Observable<ChatStreamEvent>((subscriber) => {
      const controller = new AbortController();
      void this.run(messages, controller.signal, subscriber);
      return () => controller.abort();
    });
  }

  private async run(
    messages: ChatMessageDto[],
    signal: AbortSignal,
    subscriber: Subscriber<ChatStreamEvent>,
  ): Promise<void> {
    let response: Response;
    try {
      // fetch, not HttpClient: it can read the body as it arrives. So no interceptor: the token
      // and the 401 handling are added here.
      response = await fetch(this.streamUrl, {
        method: 'POST',
        headers: this.headers(),
        body: JSON.stringify({ messages }),
        signal,
      });
    } catch (error) {
      if (!signal.aborted) subscriber.error(this.networkError(error));
      return;
    }

    if (response.status === NOT_FOUND_STATUS || (response.ok && !response.body)) {
      subscriber.add(this.sendAsEvents(messages, subscriber));
      return;
    }
    if (!response.ok) {
      await this.failWith(response, subscriber);
      return;
    }
    await this.read(response.body as ReadableStream<Uint8Array>, signal, subscriber);
  }

  private headers(): Record<string, string> {
    const token = this.auth.token();
    return {
      'Content-Type': 'application/json',
      Accept: 'text/event-stream',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    };
  }

  private async read(
    body: ReadableStream<Uint8Array>,
    signal: AbortSignal,
    subscriber: Subscriber<ChatStreamEvent>,
  ): Promise<void> {
    const reader = body.getReader();
    // Streaming mode keeps a multi-byte character (e.g. Hebrew) split between chunks intact.
    const decoder = new TextDecoder();
    const parser = new SseParser();
    let ended = false;
    const emit = (messages: SseMessage[]) => {
      for (const message of messages) {
        const event = toStreamEvent(message);
        if (!event || ended) continue;
        ended = event.type === 'done' || event.type === 'error';
        subscriber.next(event);
      }
    };
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        emit(parser.push(decoder.decode(value, { stream: true })));
      }
      emit(parser.push(decoder.decode()));
    } catch (error) {
      if (!signal.aborted) subscriber.error(this.networkError(error));
      return;
    }
    // Every stream ends with done or error; without one the connection dropped.
    if (ended) {
      subscriber.complete();
    } else {
      subscriber.error(this.networkError(new Error('The stream ended early')));
    }
  }

  /** A JSON error before the stream started: the same error HttpClient would give. */
  private async failWith(
    response: Response,
    subscriber: Subscriber<ChatStreamEvent>,
  ): Promise<void> {
    const body: unknown = await response.json().catch(() => null);
    if (response.status === UNAUTHORIZED_STATUS) {
      handleUnauthorized(this.auth, this.router, this.location);
    }
    subscriber.error(
      new HttpErrorResponse({
        status: response.status,
        statusText: response.statusText,
        url: this.streamUrl,
        error: body,
      }),
    );
  }

  private sendAsEvents(messages: ChatMessageDto[], subscriber: Subscriber<ChatStreamEvent>) {
    return this.send(messages).subscribe({
      next: (reply) => {
        for (const event of responseAsEvents(reply)) subscriber.next(event);
        subscriber.complete();
      },
      error: (error: unknown) => subscriber.error(error),
    });
  }

  private networkError(error: unknown): HttpErrorResponse {
    return new HttpErrorResponse({ status: 0, url: this.streamUrl, error });
  }
}

/** A whole POST /chat reply as the events a stream would have ended with. */
export function responseAsEvents(reply: ChatResponse): ChatStreamEvent[] {
  return [
    ...(reply.products?.length ? [{ type: 'products', products: reply.products } as const] : []),
    ...(reply.proposal ? [{ type: 'proposal', proposal: reply.proposal } as const] : []),
    { type: 'done', reply: reply.reply },
  ];
}

/** Unknown events and malformed data are ignored: the stream format may grow. */
function toStreamEvent(message: SseMessage): ChatStreamEvent | undefined {
  let data: unknown;
  try {
    data = JSON.parse(message.data);
  } catch {
    return undefined;
  }
  if (typeof data !== 'object' || data === null) return undefined;
  const fields = data as Record<string, unknown>;
  switch (message.event) {
    case 'status':
      return typeof fields['step'] === 'string'
        ? ({ type: 'status', step: fields['step'] } as ChatStreamEvent)
        : undefined;
    case 'products':
      return Array.isArray(fields['products'])
        ? ({ type: 'products', products: fields['products'] } as ChatStreamEvent)
        : undefined;
    case 'proposal':
      return typeof fields['proposal'] === 'object' && fields['proposal'] !== null
        ? ({ type: 'proposal', proposal: fields['proposal'] } as ChatStreamEvent)
        : undefined;
    case 'delta':
      return typeof fields['text'] === 'string'
        ? { type: 'delta', text: fields['text'] }
        : undefined;
    case 'done':
      return typeof fields['reply'] === 'string'
        ? { type: 'done', reply: fields['reply'] }
        : undefined;
    case 'error':
      return typeof fields['code'] === 'string' && typeof fields['message'] === 'string'
        ? {
            type: 'error',
            error: {
              code: fields['code'],
              message: fields['message'],
              ...(fields['details'] === undefined ? {} : { details: fields['details'] }),
            },
          }
        : undefined;
    default:
      return undefined;
  }
}
