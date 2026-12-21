import { Inject, Injectable, Logger } from '@nestjs/common';
import type { AuthUser } from '../../common/auth/auth-user.js';
import { ChatUnavailableError } from '../../common/errors/app-error.js';
import type { ProposalResponse } from '../proposals/dto/proposal.response.js';
import {
  CHAT_TIMEOUTS,
  FALLBACK_REPLY,
  MAX_HISTORY_MESSAGES,
  type ChatTimeouts,
  MAX_PRODUCTS_IN_REPLY,
  MAX_TOOL_CALLS_PER_ROUND,
  MAX_TOOL_ROUNDS,
} from './chat.constants.js';
import { CLOCK, type Clock } from './clock.js';
import type { ChatProduct } from './dto/chat-product.js';
import type { ChatMessageDto } from './dto/chat-request.dto.js';
import type { ChatResponse } from './dto/chat.response.js';
import {
  LLM_CLIENT,
  type LlmClient,
  type LlmMessage,
  type LlmRequest,
  type LlmResult,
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

/** What one /chat request did; only metadata, so it is safe to log (L7). */
class Turn {
  rounds = 0;
  tokens = 0;
  /** Duration of each model call, in order. */
  readonly roundMs: number[] = [];
  readonly toolNames: string[] = [];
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

/**
 * The tool-calling loop (architecture §9.4). The model only sees text history plus this request's
 * own tool calls; it never sees emails or user ids, and it can only propose orders.
 * No database transaction is open while the model is called: each tool runs its own queries.
 */
@Injectable()
export class ChatService {
  private readonly logger = new Logger(ChatService.name);

  constructor(
    @Inject(LLM_CLIENT) private readonly llm: LlmClient,
    private readonly tools: ToolRegistry,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(CHAT_TIMEOUTS) private readonly timeouts: ChatTimeouts,
  ) {}

  async reply(
    user: AuthUser,
    messages: readonly ChatMessageDto[],
  ): Promise<ChatResponse> {
    const startedAt = this.clock.now();
    const deadline = startedAt + this.timeouts.turnBudgetMs;
    const turn = new Turn();
    let outcome = 'fallback';
    let httpStatus: number | undefined;
    try {
      const response = await this.runLoop(user, messages, turn, deadline);
      outcome = response.reply === FALLBACK_REPLY ? 'fallback' : 'reply';
      return response;
    } catch (error) {
      if (error instanceof LlmError) {
        outcome = `llm_error:${error.name}`;
        if (error instanceof LlmUnavailableError) httpStatus = error.status;
        throw new ChatUnavailableError(friendlyMessage(error));
      }
      outcome = 'error';
      throw error;
    } finally {
      // Metadata only: never message content or tool data (L7).
      this.logger.log(
        `chat userId=${user.id} rounds=${turn.rounds} roundMs=${turn.roundMs.join(',') || '-'} ` +
          `tools=${turn.toolNames.join(',') || '-'} tokens=${turn.tokens} ` +
          `durationMs=${this.clock.now() - startedAt} outcome=${outcome}` +
          (httpStatus === undefined ? '' : ` httpStatus=${httpStatus}`),
      );
    }
  }

  private async runLoop(
    user: AuthUser,
    messages: readonly ChatMessageDto[],
    turn: Turn,
    deadline: number,
  ): Promise<ChatResponse> {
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
      const roundStartedAt = this.clock.now();
      const result = await this.generate(
        { system, messages: history, tools },
        deadline,
      ).finally(() => turn.roundMs.push(this.clock.now() - roundStartedAt));
      turn.tokens += result.usage.totalTokens;
      if (result.type === 'text') {
        return toResponse(result.text, turn);
      }
      // Out of time: no further tools (and so no proposal) once the budget is spent.
      if (this.clock.now() >= deadline) {
        throw new ChatTurnBudgetError();
      }
      const results = await this.runCalls(result.calls, user, turn);
      history.push(
        {
          role: 'assistant',
          toolCalls: result.calls,
          providerData: result.providerData,
        },
        { role: 'tool', results },
      );
    }
    return toResponse(FALLBACK_REPLY, turn); // S5
  }

  /**
   * One model call. Its deadline is the call timeout or what is left of the turn budget,
   * whichever comes first. The race makes it hold even if a client ignores the abort signal.
   */
  private async generate(
    request: LlmRequest,
    turnDeadline: number,
  ): Promise<LlmResult> {
    const remainingMs = turnDeadline - this.clock.now();
    if (remainingMs <= 0) {
      throw new ChatTurnBudgetError();
    }
    const budgetLimited = remainingMs < this.timeouts.callTimeoutMs;
    const controller = new AbortController();
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(
        () => {
          controller.abort();
          reject(
            budgetLimited ? new ChatTurnBudgetError() : new LlmTimeoutError(),
          );
        },
        Math.min(remainingMs, this.timeouts.callTimeoutMs),
      );
    });
    try {
      return await Promise.race([
        this.llm.generate(request, controller.signal),
        timeout,
      ]);
    } finally {
      clearTimeout(timer);
    }
  }

  /** Sequential on purpose: at most one proposal per reply needs a defined order. */
  private async runCalls(
    calls: readonly ToolCall[],
    user: AuthUser,
    turn: Turn,
  ): Promise<ToolResultMessage[]> {
    const results: ToolResultMessage[] = [];
    for (const [index, call] of calls.entries()) {
      const result = await this.runCall(call, index, user, turn);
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
  ): Promise<ToolResult> {
    if (index >= MAX_TOOL_CALLS_PER_ROUND) {
      return fail(TOO_MANY_CALLS_ERROR);
    }
    if (call.name === PROPOSE_ORDER_TOOL && turn.proposal) {
      return fail(SECOND_PROPOSAL_ERROR); // S6
    }
    turn.toolNames.push(call.name);
    const result = await this.tools.run(call, user);
    if (result.ok) {
      if (result.products) turn.addProducts(result.products);
      if (result.proposal) turn.proposal = result.proposal;
    }
    return result;
  }
}

function toResponse(reply: string, turn: Turn): ChatResponse {
  return {
    reply,
    ...(turn.products.length > 0 ? { products: turn.products } : {}),
    ...(turn.proposal ? { proposal: turn.proposal } : {}),
  };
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
