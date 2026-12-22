import { Injectable, computed, inject, isDevMode, signal } from '@angular/core';
import { firstValueFrom, type Subscription } from 'rxjs';
import {
  ApiErrorCode,
  detailNumber,
  detailString,
  toApiError,
  type ApiError,
} from '../../core/api/api-error';
import type {
  ChatMessageDto,
  ChatProduct,
  ChatStep,
  ChatStreamEvent,
  ProposalResponse,
} from '../../core/api/api.models';
import { ChatApi } from '../../core/api/chat.api';
import { ProposalsApi } from '../../core/api/proposals.api';
import { formatMoney } from '../../shared/money.pipe';

/** Mirrors the API limits on POST /chat (F7 spec §1). */
export const MAX_MESSAGE_CHARS = 2000;
export const MAX_HISTORY_MESSAGES = 20;
const STORAGE_PREFIX = 'stockwise.chat.';
const MS_PER_SECOND = 1000;

export type ChatMessageRole = 'user' | 'assistant' | 'error';

/**
 * An assistant reply that isn't complete. `streaming`: still arriving; `stopped`: the user pressed
 * Stop (or the page reloaded mid-stream); `failed`: the stream ended with an error. Absent: complete.
 * Incomplete text is shown but never sent back as history (it may be cut mid-sentence).
 */
export type ReplyState = 'streaming' | 'stopped' | 'failed';

export const STEP_TEXT: Record<ChatStep, string> = {
  thinking: 'Thinking…',
  searching_products: 'Searching products…',
  checking_orders: 'Checking your orders…',
  preparing_proposal: 'Preparing your order…',
};

/** Set by the API on an `error` event when the model's safety filter stopped the reply. */
const BLOCKED_REASON = 'blocked';

/**
 * open → confirming → confirmed; open → cancelling → cancelled; open → expired (time passed);
 * confirming → failed (409 with a reason). Kept in the store so it survives closing the panel.
 */
export type ProposalCardState =
  'open' | 'confirming' | 'cancelling' | 'confirmed' | 'cancelled' | 'expired' | 'failed';

export interface ProposalView {
  readonly data: ProposalResponse;
  readonly state: ProposalCardState;
  /** Why it failed (state `failed`), or a transient problem to retry (state `open`). */
  readonly notice?: string;
}

export interface ChatMessage {
  readonly id: string;
  readonly role: ChatMessageRole;
  readonly text: string;
  readonly createdAt: string;
  readonly products?: readonly ChatProduct[];
  readonly proposal?: ProposalView;
  /** Error bubbles after a 429: Retry is enabled from this time (epoch ms). */
  readonly retryAt?: number;
  /** Assistant replies only; see ReplyState. */
  readonly state?: ReplyState;
  /** While streaming: what the assistant is doing now. Cleared when text arrives. */
  readonly step?: ChatStep;
}

export type ChatStatus = 'idle' | 'sending';

export const CHAT_ERROR_TEXT = {
  rateLimited: (seconds: number) => `You're sending messages too fast. Try again in ${seconds} s.`,
  unavailable: "The assistant isn't available right now.",
  generic: 'Something went wrong.',
} as const;

/**
 * The conversation for the current customer. History lives in the browser only (the server is
 * stateless) and is sent as plain text: never error bubbles, products, proposals or ids (S8, UC9).
 */
@Injectable({ providedIn: 'root' })
export class ChatStore {
  private readonly chatApi = inject(ChatApi);
  private readonly proposalsApi = inject(ProposalsApi);

  private readonly state = signal<readonly ChatMessage[]>([]);
  private readonly sendStatus = signal<ChatStatus>('idle');
  /** Used when sessionStorage throws (private mode, quota). */
  private readonly memory = new Map<string, string>();
  private userId: string | null = null;
  /** Ends the reply being streamed, if any. */
  private stopStream: (() => void) | null = null;

  readonly messages = this.state.asReadonly();
  readonly status = this.sendStatus.asReadonly();
  readonly isSending = computed(() => this.sendStatus() === 'sending');
  readonly isEmpty = computed(() => this.state().length === 0);
  readonly panelOpen = signal(false);

  /** Switches to this user's saved conversation (or none). Never mixes two users' chats. */
  useUser(userId: string | null): void {
    if (userId === this.userId) {
      return;
    }
    this.stop(); // A reply still streaming stays with its user, as stopped.
    this.userId = userId;
    this.state.set(userId ? this.read(userId) : []);
    this.sendStatus.set('idle');
    if (!userId) {
      this.panelOpen.set(false);
    }
  }

  /** Explicit logout: delete the saved conversation. (A 401 keeps it, UC6.) */
  forgetUser(userId: string): void {
    this.removeStored(userId);
    if (this.userId === userId) {
      this.state.set([]);
    }
  }

  /** Appends the user's message at once (UC1), then asks the assistant. */
  async send(text: string): Promise<void> {
    const content = text.trim();
    if (!content || content.length > MAX_MESSAGE_CHARS || this.isSending()) {
      return;
    }
    this.append({ role: 'user', text: content });
    await this.requestReply();
  }

  /** Resends the same history: removes the error bubble, never duplicates the user message. */
  async retry(errorMessageId: string): Promise<void> {
    const last = this.state().at(-1);
    if (this.isSending() || last?.id !== errorMessageId || last.role !== 'error') {
      return;
    }
    this.update((messages) => messages.slice(0, -1));
    await this.requestReply();
  }

  /** The Stop button: aborts the request and keeps what arrived (text, products, proposal). */
  stop(): void {
    this.stopStream?.();
  }

  /** "New chat". */
  clear(): void {
    if (this.isSending()) {
      return;
    }
    this.update(() => []);
  }

  async confirmProposal(messageId: string): Promise<ProposalCardState | undefined> {
    const proposal = this.proposalOf(messageId);
    if (!proposal || !isActionable(proposal.state)) {
      return proposal?.state; // Double click: the first request is already running.
    }
    this.setProposal(messageId, { state: 'confirming' });
    try {
      // 201 (new order) and 200 (already confirmed) both mean the order exists.
      await firstValueFrom(this.proposalsApi.confirm(proposal.data.id));
      this.setProposal(messageId, { state: 'confirmed' });
    } catch (error) {
      this.setProposal(messageId, confirmFailure(toApiError(error), proposal.data));
    }
    return this.proposalOf(messageId)?.state;
  }

  async cancelProposal(messageId: string): Promise<void> {
    const proposal = this.proposalOf(messageId);
    if (!proposal || !isActionable(proposal.state)) {
      return;
    }
    this.setProposal(messageId, { state: 'cancelling' });
    try {
      await firstValueFrom(this.proposalsApi.cancel(proposal.data.id));
      this.setProposal(messageId, { state: 'cancelled' });
    } catch (error) {
      const apiError = toApiError(error);
      this.setProposal(
        messageId,
        apiError.code === ApiErrorCode.PROPOSAL_ALREADY_CONFIRMED
          ? { state: 'confirmed' }
          : { state: 'open', notice: "Couldn't cancel. Please try again." },
      );
    }
  }

  /** Called by the card when expiresAt passes while it is still open. */
  markExpired(messageId: string): void {
    if (this.proposalOf(messageId)?.state === 'open') {
      this.setProposal(messageId, { state: 'expired' });
    }
  }

  /**
   * Streams the reply into an assistant message created at once. Resolves when it ends: done,
   * failed, or stopped.
   */
  private requestReply(): Promise<void> {
    const history = this.history();
    const messageId = this.append({
      role: 'assistant',
      text: '',
      state: 'streaming',
      step: 'thinking',
    });
    this.sendStatus.set('sending');
    return new Promise<void>((resolve) => {
      let subscription: Subscription | undefined;
      const end = () => {
        this.stopStream = null;
        this.sendStatus.set('idle');
        resolve();
      };
      this.stopStream = () => {
        subscription?.unsubscribe();
        this.patch(messageId, { state: 'stopped', step: undefined });
        end();
      };
      subscription = this.chatApi.stream(history).subscribe({
        next: (event) => this.apply(messageId, event),
        error: (error: unknown) => {
          this.fail(messageId, toApiError(error));
          end();
        },
        complete: () => {
          // ChatApi completes only after done or error; this is a safety net.
          if (this.messageOf(messageId)?.state === 'streaming') {
            this.patch(messageId, { state: undefined, step: undefined });
          }
          end();
        },
      });
    });
  }

  private apply(messageId: string, event: ChatStreamEvent): void {
    switch (event.type) {
      case 'status':
        this.patch(messageId, { step: event.step });
        break;
      case 'products':
        // The full current list: replace, never append.
        this.patch(messageId, { products: event.products.length ? event.products : undefined });
        break;
      case 'proposal':
        this.patch(messageId, { proposal: { data: event.proposal, state: 'open' } });
        break;
      case 'delta':
        this.update((messages) =>
          messages.map((message) =>
            message.id === messageId
              ? withChanges(message, { text: message.text + event.text, step: undefined })
              : message,
          ),
        );
        break;
      case 'done':
        this.patch(messageId, { text: event.reply, state: undefined, step: undefined });
        break;
      case 'error':
        this.fail(messageId, {
          status: 0,
          code: event.error.code,
          message: event.error.message,
          ...(event.error.details !== undefined && { details: event.error.details }),
        });
        break;
    }
  }

  /**
   * Keeps what arrived (marked failed) and adds the F8 error bubble with Retry. A safety block
   * removes the partial text. A message left with nothing to show is removed.
   */
  private fail(messageId: string, error: ApiError): void {
    const blocked = detailString(error, 'reason') === BLOCKED_REASON;
    this.update((messages) =>
      messages.flatMap((message) => {
        if (message.id !== messageId) return [message];
        const failed = withChanges(message, {
          state: 'failed',
          step: undefined,
          ...(blocked && { text: '' }),
        });
        return failed.text || failed.products?.length || failed.proposal ? [failed] : [];
      }),
    );
    this.append(toErrorMessage(error));
  }

  /** The last 20 user/assistant texts, as the API accepts them (UC9). */
  private history(): ChatMessageDto[] {
    return this.state()
      .filter(
        (message): message is ChatMessage & { role: 'user' | 'assistant' } =>
          message.role !== 'error' && !message.state,
      )
      .slice(-MAX_HISTORY_MESSAGES)
      .map((message) => ({
        role: message.role,
        // A long model reply must not make every later request fail validation.
        content: message.text.slice(0, MAX_MESSAGE_CHARS),
      }));
  }

  private messageOf(messageId: string): ChatMessage | undefined {
    return this.state().find((message) => message.id === messageId);
  }

  private proposalOf(messageId: string): ProposalView | undefined {
    return this.messageOf(messageId)?.proposal;
  }

  private patch(messageId: string, changes: Partial<Omit<ChatMessage, 'id'>>): void {
    this.update((messages) =>
      messages.map((message) =>
        message.id === messageId ? withChanges(message, changes) : message,
      ),
    );
  }

  private setProposal(messageId: string, change: Omit<ProposalView, 'data'>): void {
    this.update((messages) =>
      messages.map((message) =>
        message.id === messageId && message.proposal
          ? { ...message, proposal: { data: message.proposal.data, ...change } }
          : message,
      ),
    );
  }

  private append(message: Omit<ChatMessage, 'id' | 'createdAt'>): string {
    const full: ChatMessage = {
      id: crypto.randomUUID(),
      createdAt: new Date().toISOString(),
      ...message,
    };
    this.update((messages) => [...messages, full]);
    return full.id;
  }

  private update(change: (messages: readonly ChatMessage[]) => readonly ChatMessage[]): void {
    this.state.update(change);
    if (this.userId) {
      this.write(this.userId, this.state());
    }
  }

  private read(userId: string): ChatMessage[] {
    const raw = this.readStored(userId);
    if (!raw) {
      return [];
    }
    try {
      const parsed: unknown = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.filter(isChatMessage).map(settleInFlight) : [];
    } catch {
      return [];
    }
  }

  private write(userId: string, messages: readonly ChatMessage[]): void {
    const key = STORAGE_PREFIX + userId;
    const value = JSON.stringify(messages);
    try {
      sessionStorage.setItem(key, value);
    } catch {
      this.memory.set(key, value);
    }
  }

  private readStored(userId: string): string | null {
    const key = STORAGE_PREFIX + userId;
    try {
      return sessionStorage.getItem(key) ?? this.memory.get(key) ?? null;
    } catch {
      return this.memory.get(key) ?? null;
    }
  }

  private removeStored(userId: string): void {
    const key = STORAGE_PREFIX + userId;
    try {
      sessionStorage.removeItem(key);
    } catch {
      // Storage unavailable: nothing saved there.
    }
    this.memory.delete(key);
  }
}

function isActionable(state: ProposalCardState): boolean {
  return state === 'open';
}

/** Applies changes; a change to `undefined` removes the field (stored JSON stays minimal). */
function withChanges(message: ChatMessage, changes: Partial<Omit<ChatMessage, 'id'>>): ChatMessage {
  const next: Record<string, unknown> = { ...message, ...changes };
  for (const key of Object.keys(changes)) {
    if (next[key] === undefined) delete next[key];
  }
  return next as unknown as ChatMessage;
}

function toErrorMessage(error: ApiError): Omit<ChatMessage, 'id' | 'createdAt'> {
  if (error.code === ApiErrorCode.CHAT_RATE_LIMITED) {
    const seconds = Math.max(1, detailNumber(error, 'retryAfterSeconds') ?? 1);
    return {
      role: 'error',
      text: CHAT_ERROR_TEXT.rateLimited(seconds),
      retryAt: Date.now() + seconds * MS_PER_SECOND,
    };
  }
  if (error.code === ApiErrorCode.CHAT_UNAVAILABLE) {
    return { role: 'error', text: CHAT_ERROR_TEXT.unavailable };
  }
  if (error.code === ApiErrorCode.VALIDATION_ERROR && isDevMode()) {
    // Shouldn't happen: the store enforces the API limits. Visible to developers only.
    console.error('POST /chat rejected the request', error.details);
  }
  return { role: 'error', text: CHAT_ERROR_TEXT.generic };
}

const TRY_AGAIN = 'Ask me for an updated proposal.';

/** Turns a failed confirm into the card's state. Names come from the proposal, never the model. */
export function confirmFailure(
  error: ApiError,
  proposal: ProposalResponse,
): Omit<ProposalView, 'data'> {
  const productId = detailString(error, 'productId');
  const name =
    proposal.items.find((item) => item.productId === productId)?.productName ?? 'A product';
  switch (error.code) {
    case ApiErrorCode.PRICE_CHANGED: {
      const oldPrice = detailNumber(error, 'oldPriceCents');
      const newPrice = detailNumber(error, 'newPriceCents');
      const change =
        oldPrice !== undefined && newPrice !== undefined
          ? ` from ${formatMoney(oldPrice)} to ${formatMoney(newPrice)}`
          : '';
      return { state: 'failed', notice: `The price of ${name} changed${change}. ${TRY_AGAIN}` };
    }
    case ApiErrorCode.INSUFFICIENT_STOCK: {
      const available = detailNumber(error, 'available') ?? 0;
      return { state: 'failed', notice: `Only ${available} left of ${name}. ${TRY_AGAIN}` };
    }
    case ApiErrorCode.PRODUCT_UNAVAILABLE:
    case ApiErrorCode.PRODUCT_NOT_FOUND:
      return { state: 'failed', notice: `${name} is no longer available. ${TRY_AGAIN}` };
    case ApiErrorCode.PROPOSAL_EXPIRED:
      return { state: 'expired' };
    case ApiErrorCode.PROPOSAL_CANCELLED:
      return { state: 'cancelled' };
    case 'NOT_FOUND':
      return { state: 'failed', notice: `This proposal is no longer available. ${TRY_AGAIN}` };
    default:
      // Network or server trouble: the result is unknown, and confirming again is safe (idempotent).
      return { state: 'open', notice: "Couldn't confirm right now. Please try again." };
  }
}

const ROLES: ReadonlySet<unknown> = new Set(['user', 'assistant', 'error']);

/** Stored data is untrusted (old versions, manual edits): keep only well-formed messages. */
function isChatMessage(value: unknown): value is ChatMessage {
  if (typeof value !== 'object' || value === null) return false;
  const message = value as Record<string, unknown>;
  return (
    typeof message['id'] === 'string' &&
    ROLES.has(message['role']) &&
    typeof message['text'] === 'string' &&
    typeof message['createdAt'] === 'string'
  );
}

/**
 * A reload during confirm/cancel leaves the result unknown; both calls are safe to repeat.
 * A reload mid-stream aborted the request: the reply counts as stopped.
 */
function settleInFlight(message: ChatMessage): ChatMessage {
  if (message.state === 'streaming') {
    message = withChanges(message, { state: 'stopped', step: undefined });
  }
  const state = message.proposal?.state;
  if (message.proposal && (state === 'confirming' || state === 'cancelling')) {
    return { ...message, proposal: { data: message.proposal.data, state: 'open' } };
  }
  return message;
}
