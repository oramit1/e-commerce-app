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
import { ChatStore, type ChatMessage } from './chat.store';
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
      <div class="bubble mat-font-body-md" [class]="'bubble bubble-' + m.role">
        @if (m.role === 'error') {
          <mat-icon class="error-icon" aria-hidden="true">error</mat-icon>
          <span class="visually-hidden">Error: </span>
        }
        <!-- No whitespace inside the span: pre-wrap would show it. -->
        <span class="text" dir="auto">{{ m.role === 'error' ? errorText() : m.text }}</span>
      </div>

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
