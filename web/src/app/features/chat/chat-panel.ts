import { TextFieldModule } from '@angular/cdk/text-field';
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatTooltipModule } from '@angular/material/tooltip';
import { firstValueFrom } from 'rxjs';
import { ConfirmDialog, type ConfirmDialogData } from '../../shared/ui/confirm-dialog';
import { ChatMessageView } from './chat-message';
import { ChatStore, MAX_MESSAGE_CHARS } from './chat.store';
import { CHAT_TYPOGRAPHY } from './chat-typography';

/** The counter appears once the message gets close to the limit. */
const COUNTER_FROM_CHARS = 1800;

export const EXAMPLE_PROMPTS = [
  'Show me mugs under ₪50',
  'What did I order last month?',
  'Order 2 of the cheapest mug',
] as const;

@Component({
  selector: 'app-chat-panel',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatButtonModule, MatIconModule, MatTooltipModule, TextFieldModule, ChatMessageView],
  host: {
    class: 'chat-panel',
    role: 'dialog',
    'aria-modal': 'false',
    'aria-labelledby': 'chat-panel-title',
    '(keydown.escape)': 'closed.emit()',
  },
  template: `
    <header class="header flex items-center gap-2 px-4 py-2">
      <mat-icon class="brand-icon" aria-hidden="true">smart_toy</mat-icon>
      <h2 id="chat-panel-title" class="mat-font-title-md m-0 flex-1">Stockwise assistant</h2>
      <button
        mat-icon-button
        type="button"
        aria-label="New chat"
        matTooltip="New chat"
        [disabled]="store.isEmpty() || store.isSending()"
        (click)="newChat()"
      >
        <mat-icon>edit_square</mat-icon>
      </button>
      <button
        mat-icon-button
        type="button"
        aria-label="Close shopping assistant"
        matTooltip="Close"
        (click)="closed.emit()"
      >
        <mat-icon>close</mat-icon>
      </button>
    </header>

    <div
      #scroller
      class="messages flex flex-1 flex-col gap-3 p-4"
      role="log"
      aria-live="polite"
      aria-label="Conversation"
    >
      @if (store.isEmpty()) {
        <div class="empty flex flex-1 flex-col items-center justify-center gap-3 text-center">
          <mat-icon class="empty-icon" aria-hidden="true">forum</mat-icon>
          <p class="mat-font-title-sm m-0">Hi! I can help you find products and place orders.</p>
          <p class="mat-font-body-sm muted m-0">Try one of these:</p>
          <div class="flex flex-col items-stretch gap-2">
            @for (prompt of examples; track prompt) {
              <button mat-stroked-button type="button" (click)="store.send(prompt)">
                {{ prompt }}
              </button>
            }
          </div>
        </div>
      }

      @for (message of store.messages(); track message.id; let last = $last) {
        <app-chat-message
          [message]="message"
          [retryable]="last && message.role === 'error'"
          (navigated)="closed.emit()"
        />
      }

      @if (store.isSending()) {
        <div class="thinking flex items-center gap-2 self-start" role="status">
          <span class="dots" aria-hidden="true"><span></span><span></span><span></span></span>
          <span class="mat-font-body-sm">Thinking…</span>
        </div>
      }
    </div>

    <form class="composer flex items-end gap-2 p-3" (submit)="submit($event)">
      <div class="flex min-w-0 flex-1 flex-col">
        <label for="chat-input" class="visually-hidden">Message the assistant</label>
        <div class="field">
          <textarea
            #input
            id="chat-input"
            class="input mat-font-body-md"
            cdkTextareaAutosize
            cdkAutosizeMinRows="1"
            cdkAutosizeMaxRows="5"
            dir="auto"
            placeholder="Ask about products or your orders…"
            [attr.maxlength]="maxChars"
            [disabled]="store.isSending()"
            [value]="draft()"
            (input)="draft.set(input.value)"
            (keydown.enter)="onEnter($any($event))"
          ></textarea>
        </div>
        @if (draft().length >= counterFrom) {
          <span
            class="counter mat-font-label-sm"
            [class.at-limit]="draft().length >= maxChars"
            aria-live="polite"
            >{{ draft().length }} / {{ maxChars }}</span
          >
        }
      </div>
      <button
        mat-icon-button
        type="submit"
        class="send"
        aria-label="Send message"
        [disabled]="!canSend()"
      >
        <mat-icon>send</mat-icon>
      </button>
    </form>
  `,
  styles: [
    CHAT_TYPOGRAPHY,
    `
      :host {
        position: fixed;
        z-index: 1000;
        inset-block-end: calc(var(--app-space-6) + 56px + var(--app-space-4));
        inset-inline-end: var(--app-space-6);
        width: 380px;
        height: min(600px, calc(100dvh - 56px - 3 * var(--app-space-6)));
        display: flex;
        flex-direction: column;
        overflow: hidden;
        border-radius: var(--app-radius-lg);
        background: var(--app-color-surface);
        color: var(--app-color-on-surface);
        box-shadow: var(--mat-sys-level3);
        transform-origin: bottom right;
        animation: panel-in 180ms ease-out;
      }
      :host-context([dir='rtl']) {
        transform-origin: bottom left;
      }
      @keyframes panel-in {
        from {
          opacity: 0;
          transform: translateY(12px) scale(0.98);
        }
      }
      @media (prefers-reduced-motion: reduce) {
        :host {
          animation: none;
        }
        .dots span {
          animation: none !important;
        }
      }
      /* UC8: phones get the whole screen. */
      @media (max-width: 639.98px) {
        :host {
          inset: 0;
          width: auto;
          height: auto;
          border-radius: 0;
        }
      }
      .header {
        border-bottom: 1px solid var(--app-color-outline);
        background: var(--app-color-surface-container);
      }
      .brand-icon {
        color: var(--app-color-primary);
      }
      .messages {
        overflow-y: auto;
        overscroll-behavior: contain;
      }
      .muted {
        color: var(--app-color-on-surface-muted);
      }
      .empty-icon {
        width: 40px;
        height: 40px;
        font-size: 40px;
        color: var(--app-color-primary);
      }
      .thinking {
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
      .composer {
        border-top: 1px solid var(--app-color-outline);
      }
      /* Border and padding live on the wrapper: CDK autosize sizes the textarea's content box. */
      .field {
        padding: var(--app-space-2) var(--app-space-3);
        border: 1px solid var(--app-color-outline);
        border-radius: var(--app-radius-lg);
        background: var(--app-color-surface);
      }
      .field:focus-within {
        border-color: var(--app-color-primary);
        box-shadow: inset 0 0 0 1px var(--app-color-primary);
      }
      .input {
        display: block;
        width: 100%;
        margin: 0;
        padding: 0;
        border: 0;
        outline: none;
        resize: none;
        background: transparent;
        color: var(--app-color-on-surface);
      }
      .input:disabled {
        color: var(--app-color-on-surface-muted);
      }
      .counter {
        align-self: flex-end;
        margin-block-start: var(--app-space-1);
        color: var(--app-color-on-surface-muted);
      }
      .counter.at-limit {
        color: var(--app-color-error);
      }
      .send:not(:disabled) {
        color: var(--app-color-primary);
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
export class ChatPanel {
  readonly closed = output<void>();

  protected readonly store = inject(ChatStore);
  private readonly dialog = inject(MatDialog);
  private readonly injector = inject(Injector);
  private readonly input = viewChild.required<ElementRef<HTMLTextAreaElement>>('input');
  private readonly scroller = viewChild.required<ElementRef<HTMLElement>>('scroller');

  protected readonly examples = EXAMPLE_PROMPTS;
  protected readonly maxChars = MAX_MESSAGE_CHARS;
  protected readonly counterFrom = COUNTER_FROM_CHARS;
  protected readonly draft = signal('');
  protected readonly canSend = computed(
    () =>
      !this.store.isSending() &&
      this.draft().trim().length > 0 &&
      this.draft().length <= MAX_MESSAGE_CHARS,
  );

  constructor() {
    afterNextRender(() => this.focusInput());

    // Keep the newest message in view.
    effect(() => {
      this.store.messages();
      this.store.isSending();
      afterNextRender(() => this.scrollToEnd(), { injector: this.injector });
    });

    // The textarea is disabled while sending; give focus back once the reply is in.
    effect(() => {
      if (!this.store.isSending()) {
        untracked(() => afterNextRender(() => this.focusInput(), { injector: this.injector }));
      }
    });
  }

  protected onEnter(event: KeyboardEvent): void {
    // Shift+Enter is a new line; Enter while composing (IME) confirms the composition.
    if (event.shiftKey || event.isComposing) return;
    event.preventDefault();
    this.sendDraft();
  }

  protected submit(event: Event): void {
    event.preventDefault();
    this.sendDraft();
  }

  protected async newChat(): Promise<void> {
    const ref = this.dialog.open<ConfirmDialog, ConfirmDialogData, boolean>(ConfirmDialog, {
      data: {
        title: 'Start a new chat?',
        message: 'This conversation will be cleared.',
        confirmLabel: 'New chat',
      },
    });
    if (await firstValueFrom(ref.afterClosed())) {
      this.store.clear();
      this.draft.set('');
      this.focusInput();
    }
  }

  private sendDraft(): void {
    if (!this.canSend()) return;
    const text = this.draft();
    this.draft.set('');
    this.input().nativeElement.value = '';
    void this.store.send(text);
  }

  private focusInput(): void {
    this.input().nativeElement.focus();
  }

  private scrollToEnd(): void {
    const el = this.scroller().nativeElement;
    el.scrollTop = el.scrollHeight;
  }
}
