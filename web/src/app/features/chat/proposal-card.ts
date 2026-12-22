import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSnackBar } from '@angular/material/snack-bar';
import { RouterLink } from '@angular/router';
import { MoneyPipe } from '../../shared/money.pipe';
import { ChatStore, type ProposalView } from './chat.store';
import { CHAT_TYPOGRAPHY } from './chat-typography';

const TICK_MS = 5_000;
const MS_PER_MINUTE = 60_000;
const SNACKBAR_MS = 4_000;

/** "Valid for 8 more minutes" / "less than a minute"; empty once expired. */
export function expiryHint(expiresAt: string, now: number): string {
  const msLeft = Date.parse(expiresAt) - now;
  if (msLeft <= 0) return '';
  const minutes = Math.floor(msLeft / MS_PER_MINUTE);
  if (minutes < 1) return 'Valid for less than a minute';
  return `Valid for ${minutes} more minute${minutes === 1 ? '' : 's'}`;
}

/**
 * The order the assistant proposed. Built only from the API's proposal data, never from the
 * assistant's text (S13). Confirm calls the API directly; the model is not involved.
 */
@Component({
  selector: 'app-proposal-card',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatButtonModule, MatIconModule, MatProgressSpinnerModule, RouterLink, MoneyPipe],
  template: `
    @let p = proposal().data;
    <section
      class="proposal flex flex-col gap-3 p-4"
      [class.muted]="isMuted()"
      [attr.aria-label]="'Order proposal, ' + stateLabel()"
      [attr.aria-busy]="isBusy()"
    >
      <header class="flex items-center justify-between gap-2">
        <h3 class="mat-font-title-sm m-0 flex items-center gap-2">
          <mat-icon class="title-icon">receipt</mat-icon>
          Your order
        </h3>
        <span class="mat-font-label-md status" [class]="'status status-' + proposal().state">{{
          stateLabel()
        }}</span>
      </header>

      <table class="items mat-font-body-sm">
        <thead>
          <tr>
            <th scope="col" class="text-start">Item</th>
            <th scope="col" class="text-end">Qty</th>
            <th scope="col" class="text-end">Price</th>
            <th scope="col" class="text-end">Total</th>
          </tr>
        </thead>
        <tbody>
          @for (item of p.items; track item.productId) {
            <tr>
              <td class="name" dir="auto">{{ item.productName }}</td>
              <td class="text-end">{{ item.quantity }}</td>
              <td class="text-end nowrap">{{ item.unitPriceCents | money }}</td>
              <td class="text-end nowrap">{{ item.lineTotalCents | money }}</td>
            </tr>
          }
        </tbody>
        <tfoot>
          <tr>
            <th scope="row" colspan="3" class="text-start">Total</th>
            <td class="text-end nowrap total">{{ p.totalCents | money }}</td>
          </tr>
        </tfoot>
      </table>

      @if (proposal().state === 'open' || proposal().state === 'confirming') {
        @for (warning of p.warnings; track warning) {
          <p class="warning mat-font-body-sm m-0 flex items-center gap-2">
            <mat-icon>warning</mat-icon>{{ warning }}
          </p>
        }
      }

      @switch (proposal().state) {
        @case ('confirmed') {
          <p class="outcome success mat-font-body-md m-0 flex items-center gap-2">
            <mat-icon>check_circle</mat-icon>
            <span
              >Order placed.
              <a routerLink="/orders" (click)="navigated.emit()">View My orders</a></span
            >
          </p>
        }
        @case ('cancelled') {
          <p class="outcome mat-font-body-md m-0">Cancelled</p>
        }
        @case ('expired') {
          <p class="outcome mat-font-body-md m-0">This proposal expired. Ask me for a new one.</p>
        }
        @case ('failed') {
          <p class="outcome failure mat-font-body-md m-0" role="alert">{{ proposal().notice }}</p>
        }
        @default {
          @if (proposal().notice) {
            <p class="outcome failure mat-font-body-sm m-0" role="alert">
              {{ proposal().notice }}
            </p>
          }
          <p class="hint mat-font-body-sm m-0">{{ hint() }}</p>
          <div class="flex flex-wrap justify-end gap-2">
            <button mat-button type="button" [disabled]="isBusy()" (click)="cancel()">
              @if (proposal().state === 'cancelling') {
                <mat-spinner diameter="18" aria-label="Cancelling" />
              }
              Cancel
            </button>
            <button mat-flat-button type="button" [disabled]="isBusy()" (click)="confirm()">
              @if (proposal().state === 'confirming') {
                <mat-spinner diameter="18" aria-label="Placing order" />
              }
              Confirm order
            </button>
          </div>
        }
      }
    </section>
  `,
  styles: [
    CHAT_TYPOGRAPHY,
    `
      .proposal {
        border: 1px solid var(--app-color-outline);
        border-radius: var(--app-radius-card);
        background: var(--mat-sys-surface-container-lowest);
        color: var(--app-color-on-surface);
      }
      .muted {
        background: var(--mat-sys-surface-container-low);
        color: var(--app-color-on-surface-muted);
      }
      .title-icon {
        color: var(--app-color-primary);
      }
      .items {
        width: 100%;
        border-collapse: collapse;
      }
      .items th,
      .items td {
        padding: var(--app-space-1) var(--app-space-1);
        vertical-align: top;
      }
      .items thead th {
        color: var(--app-color-on-surface-muted);
        font-weight: 500;
        border-bottom: 1px solid var(--app-color-outline);
      }
      .items tfoot th,
      .items tfoot td {
        border-top: 1px solid var(--app-color-outline);
        font-weight: 700;
      }
      .name {
        overflow-wrap: anywhere;
      }
      .nowrap {
        white-space: nowrap;
      }
      .status {
        padding: var(--app-space-1) var(--app-space-2);
        border-radius: var(--app-radius-full);
        background: var(--mat-sys-secondary-container);
        color: var(--mat-sys-on-secondary-container);
        white-space: nowrap;
      }
      .status-confirmed {
        background: var(--mat-sys-primary-container);
        color: var(--mat-sys-on-primary-container);
      }
      .status-failed {
        background: var(--mat-sys-error-container);
        color: var(--mat-sys-on-error-container);
      }
      .status-cancelled,
      .status-expired {
        background: var(--mat-sys-surface-container-highest);
        color: var(--app-color-on-surface-muted);
      }
      .warning {
        color: var(--app-badge-low-fg);
        background: var(--app-badge-low-bg);
        padding: var(--app-space-2);
        border-radius: var(--app-radius-sm);
      }
      .warning mat-icon,
      .outcome mat-icon {
        flex-shrink: 0;
      }
      .success {
        color: var(--app-color-on-surface);
      }
      .success a {
        color: var(--app-color-primary);
        font-weight: 500;
      }
      .success mat-icon {
        color: var(--app-color-success);
      }
      .failure {
        color: var(--app-color-error);
      }
      .hint {
        color: var(--app-color-on-surface-muted);
      }
      mat-spinner {
        display: inline-block;
        margin-inline-end: var(--app-space-2);
        vertical-align: middle;
      }
    `,
  ],
})
export class ProposalCard {
  readonly messageId = input.required<string>();
  readonly proposal = input.required<ProposalView>();
  /** The customer followed the My orders link (the panel closes). */
  readonly navigated = output<void>();

  private readonly store = inject(ChatStore);
  private readonly snackBar = inject(MatSnackBar);
  private readonly now = signal(Date.now());

  protected readonly isBusy = computed(() => {
    const state = this.proposal().state;
    return state === 'confirming' || state === 'cancelling';
  });
  protected readonly isMuted = computed(() =>
    ['cancelled', 'expired', 'failed'].includes(this.proposal().state),
  );
  protected readonly hint = computed(() => expiryHint(this.proposal().data.expiresAt, this.now()));
  protected readonly stateLabel = computed(() => STATE_LABELS[this.proposal().state]);

  constructor() {
    const timer = setInterval(() => this.now.set(Date.now()), TICK_MS);
    inject(DestroyRef).onDestroy(() => clearInterval(timer));

    // When the time is up while it is still open, Confirm is no longer offered.
    effect(() => {
      if (
        this.proposal().state === 'open' &&
        Date.parse(this.proposal().data.expiresAt) <= this.now()
      ) {
        this.store.markExpired(this.messageId());
      }
    });
  }

  protected async confirm(): Promise<void> {
    const state = await this.store.confirmProposal(this.messageId());
    if (state === 'confirmed') {
      this.snackBar.open('Order placed', 'OK', { duration: SNACKBAR_MS });
    }
  }

  protected cancel(): void {
    void this.store.cancelProposal(this.messageId());
  }
}

const STATE_LABELS: Record<ProposalView['state'], string> = {
  open: 'Ready to confirm',
  confirming: 'Placing order…',
  cancelling: 'Cancelling…',
  confirmed: 'Order placed',
  cancelled: 'Cancelled',
  expired: 'Expired',
  failed: 'Not placed',
};
