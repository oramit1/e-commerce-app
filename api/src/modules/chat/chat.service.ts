import { Inject, Injectable, Logger } from '@nestjs/common';
import type { AuthUser } from '../../common/auth/auth-user.js';
import { ChatUnavailableError } from '../../common/errors/app-error.js';
import { AllExceptionsFilter } from '../../common/filters/all-exceptions.filter.js';
import type { ProposalResponse } from '../proposals/dto/proposal.response.js';
import {
  CHAT_TIMEOUTS,
  FALLBACK_REPLY,
  MAX_HISTORY_MESSAGES,
  MAX_PRODUCTS_IN_REPLY,
  MAX_TOOL_CALLS_PER_ROUND,
  MAX_TOOL_ROUNDS,
  ROUND_TEXT_SEPARATOR,
  STREAM_IDLE_TIMEOUT_MS,
  type ChatTimeouts,
} from './chat.constants.js';
import {
  STEP_BY_TOOL,
  type ChatEvent,
  type ChatEventSink,
} from './chat-events.js';
import { CLOCK, type Clock } from './clock.js';
import type { ChatProduct } from './dto/chat-product.js';
import type { ChatMessageDto } from './dto/chat-request.dto.js';
import type { ChatResponse } from './dto/chat.response.js';
import {
  LLM_CLIENT,
  type LlmClient,
  type LlmMessage,
  type LlmRequest,
  type LlmStreamChunk,
  type ToolCall,
  type ToolResultMessage,
} from './llm/llm-client.js';
import {
  ChatTurnBudgetError,
  LlmBlockedError,
  LlmError,
  LlmRateLimitedError,
  LlmTimeoutError,
  LlmUnavailableError,
} from './llm/llm-errors.js';
import {
  buildSystemPrompt,
  todayInAssistantZone,
} from './prompt/system-prompt.js';
import { fail, type ToolResult } from './tools/chat-tool.js';
import { PROPOSE_ORDER_TOOL, ToolRegistry } from './tools/tool-registry.js';

export const TOO_MANY_CALLS_ERROR = `Too many tool calls in one step; at most ${MAX_TOOL_CALLS_PER_ROUND} run. Call the rest in the next step.`;
export const SECOND_PROPOSAL_ERROR =
  'A proposal was already created in this reply. Only one proposal per reply.';

/** The client went away mid-turn (stream only): stop everything, write nothing more. */
class ClientDisconnectedError extends Error {
  constructor() {
    super('The client disconnected');
    this.name = 'ClientDisconnectedError';
  }
}

/**
 * The provider's safety filter stopped the answer. Still 503 CHAT_UNAVAILABLE; on the stream its
 * error event says `reason: 'blocked'` so the client drops the partial text it already showed.
 */
class ChatBlockedError extends ChatUnavailableError {}

/** Added to the stream's error event when the answer was blocked. */
export const BLOCKED_DETAILS = { reason: 'blocked' } as const;

type ToolCallsChunk = Extract<LlmStreamChunk, { type: 'tool_calls' }>;

/** What one chat turn did; only metadata, so it is safe to log (L7), plus the text and products so far. */
class Turn {
  constructor(readonly startedAt: number) {}

  rounds = 0;
  tokens = 0;
  /** Duration of each model call, in order. */
  readonly roundMs: number[] = [];
  readonly toolNames: string[] = [];
  /** From the start of the turn to the first text chunk. */
  firstTokenMs: number | undefined;
  fellBack = false;
  text = '';
  products: ChatProduct[] = [];
  proposal: ProposalResponse | undefined;

  /** Newest results first, without duplicates, at most MAX_PRODUCTS_IN_REPLY. */
  addProducts(found: readonly ChatProduct[]): void {
    const foundIds = new Set(found.map((p) => p.productId));
    this.products = [
      ...found,
      ...this.products.filter((p) => !foundIds.has(p.productId)),
    ].slice(0, MAX_PRODUCTS_IN_REPLY);
  }
}

/** Builds the POST /chat response from the turn's events. */
class ReplyCollector implements ChatEventSink {
  private reply = '';
  private products: ChatProduct[] = [];
  private proposal: ProposalResponse | undefined;

  emit(event: ChatEvent): void {
    if (event.type === 'products') this.products = event.products;
    if (event.type === 'proposal') this.proposal = event.proposal;
    if (event.type === 'done') this.reply = event.reply;
  }

  response(): ChatResponse {
    return {
      reply: this.reply,
      ...(this.products.length > 0 ? { products: this.products } : {}),
      ...(this.proposal ? { proposal: this.proposal } : {}),
    };
  }
}

/**
 * The tool-calling loop (architecture §9.4), shared by POST /chat and POST /chat/stream: it emits
 * events, and each endpoint decides what to do with them. The model only sees text history plus
 * this request's own tool calls; it never sees emails or user ids, and it can only propose orders.
 * No database transaction is open while the model is called: each tool runs its own queries.
 */
@Injectable()
export class ChatService {
  private readonly logger = new Logger(ChatService.name);
  /** The same error mapping as every JSON response, for errors sent as stream events. */
  private readonly errorMapper = new AllExceptionsFilter();

  constructor(
    @Inject(LLM_CLIENT) private readonly llm: LlmClient,
    private readonly tools: ToolRegistry,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(CHAT_TIMEOUTS) private readonly timeouts: ChatTimeouts,
  ) {}

  /** POST /chat: the whole turn as one response. LLM failures throw 503 CHAT_UNAVAILABLE. */
  async reply(
    user: AuthUser,
    messages: readonly ChatMessageDto[],
  ): Promise<ChatResponse> {
    const collector = new ReplyCollector();
    await this.runTurn(user, messages, collector, new AbortController().signal);
    return collector.response();
  }

  /**
   * POST /chat/stream: every event goes to the sink as it happens, ending with exactly one `done`
   * or `error`. Never throws (the response has already started). Once `signal` aborts (the client
   * went away), nothing more is emitted and no further tools run.
   */
  async stream(
    user: AuthUser,
    messages: readonly ChatMessageDto[],
    sink: ChatEventSink,
    signal: AbortSignal,
  ): Promise<void> {
    const live: ChatEventSink = {
      emit: (event) => {
        if (!signal.aborted) sink.emit(event);
      },
    };
    try {
      await this.runTurn(user, messages, live, signal);
    } catch (error) {
      const { status, body } = this.errorMapper.map(error);
      if (status >= 500 && !(error instanceof ChatUnavailableError)) {
        this.logger.error(
          'POST /chat/stream failed',
          error instanceof Error ? error.stack : String(error),
        );
      }
      live.emit({
        type: 'error',
        error:
          error instanceof ChatBlockedError
            ? { ...body, details: BLOCKED_DETAILS }
            : body,
      });
    }
  }

  private async runTurn(
    user: AuthUser,
    messages: readonly ChatMessageDto[],
    sink: ChatEventSink,
    signal: AbortSignal,
  ): Promise<void> {
    const startedAt = this.clock.now();
    const turn = new Turn(startedAt);
    let outcome = 'error';
    let httpStatus: number | undefined;
    try {
      sink.emit({ type: 'status', step: 'thinking' });
      const deadline = startedAt + this.timeouts.turnBudgetMs;
      await this.runLoop(user, messages, turn, sink, { deadline, signal });
      sink.emit({ type: 'done', reply: turn.text.trim() });
      outcome = turn.fellBack ? 'fallback' : 'reply';
    } catch (error) {
      if (error instanceof ClientDisconnectedError || signal.aborted) {
        outcome = 'client_disconnected';
        throw error;
      }
      if (error instanceof LlmError) {
        outcome = `llm_error:${error.name}`;
        if (error instanceof LlmUnavailableError) httpStatus = error.status;
        throw error instanceof LlmBlockedError
          ? new ChatBlockedError(friendlyMessage(error))
          : new ChatUnavailableError(friendlyMessage(error));
      }
      throw error;
    } finally {
      // Metadata only: never message content or tool data (L7).
      this.logger.log(
        `chat userId=${user.id} rounds=${turn.rounds} roundMs=${turn.roundMs.join(',') || '-'} ` +
          `firstTokenMs=${turn.firstTokenMs ?? '-'} tools=${turn.toolNames.join(',') || '-'} ` +
          `tokens=${turn.tokens} durationMs=${this.clock.now() - startedAt} outcome=${outcome}` +
          (httpStatus === undefined ? '' : ` httpStatus=${httpStatus}`),
      );
    }
  }

  private async runLoop(
    user: AuthUser,
    messages: readonly ChatMessageDto[],
    turn: Turn,
    sink: ChatEventSink,
    limits: { deadline: number; signal: AbortSignal },
  ): Promise<void> {
    // Only text from the client; tool calls exist only inside this request (S8).
    const history: LlmMessage[] = messages
      .slice(-MAX_HISTORY_MESSAGES)
      .map((message): LlmMessage =>
        message.role === 'user'
          ? { role: 'user', text: message.content }
          : { role: 'assistant', text: message.content },
      );
    const system = buildSystemPrompt(todayInAssistantZone(this.clock.now()));
    const tools = this.tools.declarations();

    for (let round = 1; round <= MAX_TOOL_ROUNDS; round += 1) {
      turn.rounds = round;
      const toolCalls = await this.runRound(
        { system, messages: history, tools },
        turn,
        sink,
        limits,
      );
      if (!toolCalls) {
        return;
      }
      // Out of time or nobody listening: no further tools (and so no proposal).
      this.throwIfStopped(limits);
      const results = await this.runCalls(
        toolCalls.calls,
        user,
        turn,
        sink,
        limits.signal,
      );
      history.push(
        {
          role: 'assistant',
          toolCalls: toolCalls.calls,
          providerData: toolCalls.providerData,
        },
        { role: 'tool', results },
      );
    }
    this.appendText(FALLBACK_REPLY, turn, sink); // S5
    turn.fellBack = true;
  }

  /**
   * One streamed model call. Text is emitted as it arrives, in every round: a round is only known
   * to be the last one when it ends without tool calls. Returns the round's tool calls, if any.
   */
  private async runRound(
    request: LlmRequest,
    turn: Turn,
    sink: ChatEventSink,
    limits: { deadline: number; signal: AbortSignal },
  ): Promise<ToolCallsChunk | undefined> {
    const startedAt = this.clock.now();
    const controller = new AbortController();
    const chunks = this.llm
      .generateStream(request, controller.signal)
      [Symbol.asyncIterator]();
    let toolCalls: ToolCallsChunk | undefined;
    let roundHasText = false;
    try {
      // The first chunk may take a whole call timeout; after that, chunks come quickly.
      let limitMs = this.timeouts.callTimeoutMs;
      for (;;) {
        const next = await this.nextChunk(chunks, limitMs, controller, limits);
        limitMs = STREAM_IDLE_TIMEOUT_MS;
        if (next.done) break;
        const chunk = next.value;
        if (chunk.type === 'text' && chunk.text) {
          if (!roundHasText && turn.text) {
            this.appendText(ROUND_TEXT_SEPARATOR, turn, sink);
          }
          roundHasText = true;
          turn.firstTokenMs ??= this.clock.now() - turn.startedAt;
          this.appendText(chunk.text, turn, sink);
        } else if (chunk.type === 'tool_calls') {
          toolCalls = chunk;
        } else if (chunk.type === 'usage') {
          turn.tokens += chunk.usage.totalTokens;
        }
      }
    } finally {
      turn.roundMs.push(this.clock.now() - startedAt);
    }
    if (!toolCalls && !roundHasText) {
      throw new LlmBlockedError('empty: no text and no tool calls');
    }
    return toolCalls;
  }

  /**
   * The next chunk, within `limitMs` or what is left of the turn budget, whichever comes first.
   * The race makes the deadline hold even if a client ignores the abort signal.
   */
  private async nextChunk(
    chunks: AsyncIterator<LlmStreamChunk>,
    limitMs: number,
    controller: AbortController,
    limits: { deadline: number; signal: AbortSignal },
  ): Promise<IteratorResult<LlmStreamChunk>> {
    this.throwIfStopped(limits);
    const remainingMs = limits.deadline - this.clock.now();
    const budgetLimited = remainingMs < limitMs;
    let timer: NodeJS.Timeout | undefined;
    let onDisconnect: (() => void) | undefined;
    const stop = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(
        () =>
          reject(
            budgetLimited ? new ChatTurnBudgetError() : new LlmTimeoutError(),
          ),
        Math.min(remainingMs, limitMs),
      );
      onDisconnect = () => reject(new ClientDisconnectedError());
      limits.signal.addEventListener('abort', onDisconnect, { once: true });
    });
    try {
      return await Promise.race([chunks.next(), stop]);
    } catch (error) {
      // Stop the provider call; the stream is abandoned.
      controller.abort();
      void chunks.return?.()?.catch(() => undefined);
      throw error;
    } finally {
      clearTimeout(timer);
      if (onDisconnect)
        limits.signal.removeEventListener('abort', onDisconnect);
    }
  }

  private throwIfStopped(limits: {
    deadline: number;
    signal: AbortSignal;
  }): void {
    if (limits.signal.aborted) {
      throw new ClientDisconnectedError();
    }
    if (this.clock.now() >= limits.deadline) {
      throw new ChatTurnBudgetError();
    }
  }

  private appendText(text: string, turn: Turn, sink: ChatEventSink): void {
    turn.text += text;
    sink.emit({ type: 'delta', text });
  }

  /** Sequential on purpose: at most one proposal per reply needs a defined order. */
  private async runCalls(
    calls: readonly ToolCall[],
    user: AuthUser,
    turn: Turn,
    sink: ChatEventSink,
    signal: AbortSignal,
  ): Promise<ToolResultMessage[]> {
    const results: ToolResultMessage[] = [];
    for (const [index, call] of calls.entries()) {
      if (signal.aborted) {
        throw new ClientDisconnectedError();
      }
      const result = await this.runCall(call, index, user, turn, sink);
      results.push({
        ...(call.id === undefined ? {} : { callId: call.id }),
        name: call.name,
        response: result.ok ? { output: result.data } : { error: result.error },
      });
    }
    return results;
  }

  private async runCall(
    call: ToolCall,
    index: number,
    user: AuthUser,
    turn: Turn,
    sink: ChatEventSink,
  ): Promise<ToolResult> {
    if (index >= MAX_TOOL_CALLS_PER_ROUND) {
      return fail(TOO_MANY_CALLS_ERROR);
    }
    if (call.name === PROPOSE_ORDER_TOOL && turn.proposal) {
      return fail(SECOND_PROPOSAL_ERROR); // S6
    }
    const step = STEP_BY_TOOL[call.name];
    if (step) sink.emit({ type: 'status', step });
    turn.toolNames.push(call.name);
    const result = await this.tools.run(call, user);
    if (result.ok && result.products) {
      turn.addProducts(result.products);
      sink.emit({ type: 'products', products: turn.products });
    }
    if (result.ok && result.proposal) {
      turn.proposal = result.proposal;
      sink.emit({ type: 'proposal', proposal: result.proposal });
    }
    return result;
  }
}

/** Shown to the customer; the technical reason goes only to the logs. */
function friendlyMessage(error: LlmError): string {
  if (
    error instanceof LlmTimeoutError ||
    error instanceof ChatTurnBudgetError
  ) {
    return 'The assistant took too long to answer. Please try again.';
  }
  if (error instanceof LlmRateLimitedError) {
    return 'The assistant is busy right now. Please try again in a minute.';
  }
  if (error instanceof LlmBlockedError) {
    return "The assistant couldn't answer that. Please rephrase your message.";
  }
  return 'The assistant is unavailable right now. Please try again in a moment.';
}
