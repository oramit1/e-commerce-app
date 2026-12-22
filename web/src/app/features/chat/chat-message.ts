import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { ChatProductList } from './chat-product-card';
import { ChatStore, STEP_TEXT, type ChatMessage } from './chat.store';
import { ProposalCard } from './proposal-card';
import { CHAT_TYPOGRAPHY } from './chat-typography';

const MS_PER_SECOND = 1000;

/**
 * One message. Text is always interpolated (never innerHTML), so anything the model writes is
 * shown as plain text (S13). pre-wrap keeps line breaks; dir="auto" handles Hebrew replies.
 */
@Component({
  selector: 'app-chat-message',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatButtonModule, MatIconModule, ChatProductList, ProposalCard],
  template: `
    @let m = message();
    <div class="flex flex-col gap-2" [class.items-end]="m.role === 'user'">
      <!-- A reply with no text yet (or none kept) shows only its step, note, products or proposal. -->
      @if (m.role !== 'assistant' || m.text) {
        <div class="bubble mat-font-body-md" [class]="'bubble bubble-' + m.role">
          @if (m.role === 'error') {
            <mat-icon class="error-icon" aria-hidden="true">error</mat-icon>
            <span class="visually-hidden">Error: </span>
          }
          <!-- No whitespace inside the span: pre-wrap would show it. -->
          <span class="text" dir="auto">{{ m.role === 'error' ? errorText() : m.text }}</span>
          @if (m.state === 'streaming') {
            <span class="caret" aria-hidden="true"></span>
          }
        </div>
      }

      @if (m.step) {
        <div class="step flex items-center gap-2 self-start">
          <span class="dots" aria-hidden="true"><span></span><span></span><span></span></span>
          <span class="mat-font-body-sm">{{ stepText[m.step] }}</span>
        </div>
      }

      @if (m.state === 'stopped') {
        <span class="note mat-font-label-md flex items-center gap-1 self-start">
          <mat-icon aria-hidden="true">stop_circle</mat-icon>
          Stopped
        </span>
      }

      @if (m.role === 'error' && retryable()) {
        <button
          mat-stroked-button
          type="button"
          class="self-start"
          [disabled]="secondsLeft() > 0 || store.isSending()"
          (click)="store.retry(m.id)"
        >
          <mat-icon>refresh</mat-icon>
          Retry
        </button>
      }

      @if (m.products?.length) {
        <app-chat-product-list class="w-full" [products]="m.products!" />
      }

      @if (m.proposal) {
        <app-proposal-card
          class="w-full"
          [messageId]="m.id"
          [proposal]="m.proposal"
          (navigated)="navigated.emit()"
        />
      }
    </div>
  `,
  styles: [
    CHAT_TYPOGRAPHY,
    `
      .bubble {
        max-width: 85%;
        padding: var(--app-space-2) var(--app-space-3);
        border-radius: var(--app-radius-lg);
        overflow-wrap: anywhere;
      }
      .text {
        white-space: pre-wrap;
      }
      .bubble-user {
        background: var(--app-color-primary);
        color: var(--app-color-on-primary);
        border-end-end-radius: var(--app-radius-sm);
      }
      .bubble-assistant {
        align-self: flex-start;
        background: var(--app-color-surface-container);
        color: var(--app-color-on-surface);
        border-end-start-radius: var(--app-radius-sm);
      }
      .bubble-error {
        align-self: flex-start;
        display: flex;
        gap: var(--app-space-2);
        align-items: flex-start;
        background: var(--mat-sys-error-container);
        color: var(--mat-sys-on-error-container);
        border-end-start-radius: var(--app-radius-sm);
      }
      .error-icon {
        flex-shrink: 0;
      }
      .caret {
        display: inline-block;
        width: 2px;
        height: 1.1em;
        margin-inline-start: 2px;
        vertical-align: text-bottom;
        background: currentColor;
        animation: blink 1s steps(1) infinite;
      }
      @keyframes blink {
        50% {
          opacity: 0;
        }
      }
      .step {
        padding: var(--app-space-2) var(--app-space-3);
        border-radius: var(--app-radius-lg);
        background: var(--app-color-surface-container);
        color: var(--app-color-on-surface-muted);
      }
      .dots {
        display: inline-flex;
        gap: 3px;
      }
      .dots span {
        width: 6px;
        height: 6px;
        border-radius: var(--app-radius-full);
        background: currentColor;
        animation: dot 1.2s infinite ease-in-out;
      }
      .dots span:nth-child(2) {
        animation-delay: 0.15s;
      }
      .dots span:nth-child(3) {
        animation-delay: 0.3s;
      }
      @keyframes dot {
        0%,
        80%,
        100% {
          opacity: 0.3;
          transform: translateY(0);
        }
        40% {
          opacity: 1;
          transform: translateY(-3px);
        }
      }
      @media (prefers-reduced-motion: reduce) {
        .caret,
        .dots span {
          animation: none;
        }
      }
      .note {
        color: var(--app-color-on-surface-muted);
      }
      .note mat-icon {
        width: 18px;
        height: 18px;
        font-size: 18px;
      }
      .visually-hidden {
        position: absolute;
        width: 1px;
        height: 1px;
        overflow: hidden;
        clip-path: inset(50%);
        white-space: nowrap;
      }
    `,
  ],
})
export class ChatMessageView {
  readonly message = input.required<ChatMessage>();
  /** Only the last error can be retried (the store enforces it too). */
  readonly retryable = input(false);
  readonly navigated = output<void>();

  protected readonly store = inject(ChatStore);
  protected readonly stepText = STEP_TEXT;
  private readonly now = signal(Date.now());

  protected readonly secondsLeft = computed(() => {
    const retryAt = this.message().retryAt;
    return retryAt ? Math.max(0, Math.ceil((retryAt - this.now()) / MS_PER_SECOND)) : 0;
  });

  /** For 429 the countdown is live: "Try again in 12 s." → Retry enabled at 0. */
  protected readonly errorText = computed(() => {
    const m = this.message();
    if (!m.retryAt) return m.text;
    const seconds = this.secondsLeft();
    return seconds > 0
      ? `You're sending messages too fast. Try again in ${seconds} s.`
      : "You're sending messages too fast. You can try again now.";
  });

  constructor() {
    const timer = setInterval(() => {
      if (this.message().retryAt) this.now.set(Date.now());
    }, MS_PER_SECOND);
    inject(DestroyRef).onDestroy(() => clearInterval(timer));
  }
}
