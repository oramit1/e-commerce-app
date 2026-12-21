import { DatePipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatExpansionModule } from '@angular/material/expansion';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { Router } from '@angular/router';
import type { Subscription } from 'rxjs';
import type { Order } from '../../core/api/api.models';
import { toApiError, type ApiError } from '../../core/api/api-error';
import { OrdersApi } from '../../core/api/orders.api';
import { AuthService } from '../../core/auth/auth.service';
import { MoneyPipe } from '../../shared/money.pipe';
import { EmptyState } from '../../shared/ui/empty-state';
import { ErrorState } from '../../shared/ui/error-state';
import { Skeleton } from '../../shared/ui/skeleton';

const ORDERS_PAGE_SIZE = 10;
const SHORT_ID_LENGTH = 8;

@Component({
  selector: 'app-orders-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    DatePipe,
    MatButtonModule,
    MatExpansionModule,
    MatIconModule,
    MatProgressSpinnerModule,
    MoneyPipe,
    EmptyState,
    ErrorState,
    Skeleton,
  ],
  template: `
    <section class="flex flex-col gap-6">
      <header class="flex flex-col gap-1">
        <h1 class="mat-font-headline-md m-0">{{ auth.isAdmin() ? 'All orders' : 'My orders' }}</h1>
        <p class="mat-font-body-lg muted m-0">Newest first. Open an order to see its items.</p>
      </header>

      @switch (status()) {
        @case ('loading') {
          <app-skeleton variant="row" [count]="5" />
        }
        @case ('error') {
          <app-error-state
            title="Couldn't load your orders"
            [message]="error()?.message ?? ''"
            (retry)="load()"
          />
        }
        @default {
          @if (orders().length === 0) {
            <app-empty-state
              icon="receipt_long"
              title="No orders yet"
              message="When you place an order, it shows up here."
            >
              <button mat-flat-button type="button" (click)="browse()">Browse products</button>
            </app-empty-state>
          } @else {
            <mat-accordion multi class="orders">
              @for (order of orders(); track order.id) {
                <mat-expansion-panel class="order-panel">
                  <mat-expansion-panel-header class="order-header">
                    <div class="flex w-full flex-wrap items-center gap-x-6 gap-y-1 pr-2">
                      <div class="flex min-w-40 flex-col">
                        <span class="mat-font-title-sm">{{
                          order.createdAt | date: 'd MMM y, HH:mm'
                        }}</span>
                        <span class="mat-font-body-sm muted order-id"
                          >#{{ shortId(order.id) }}</span
                        >
                      </div>
                      <span class="status-chip mat-font-label-md">{{ statusLabel(order) }}</span>
                      <span class="mat-font-body-md muted"
                        >{{ itemCount(order) }}
                        {{ itemCount(order) === 1 ? 'item' : 'items' }}</span
                      >
                      <span class="mat-font-title-md ml-auto">{{ order.totalCents | money }}</span>
                    </div>
                  </mat-expansion-panel-header>

                  <ul class="m-0 flex list-none flex-col p-0">
                    @for (item of order.items; track item.productId) {
                      <li class="item-row flex flex-wrap items-center justify-between gap-2 py-3">
                        <div class="flex min-w-0 flex-col">
                          <span class="mat-font-body-lg item-name">{{ item.productName }}</span>
                          <span class="mat-font-body-sm muted"
                            >{{ item.quantity }} × {{ item.unitPriceCents | money }}</span
                          >
                        </div>
                        <span class="mat-font-title-sm">{{ item.lineTotalCents | money }}</span>
                      </li>
                    }
                  </ul>
                  <div class="flex justify-between pt-3">
                    <span class="mat-font-title-sm">Total</span>
                    <span class="mat-font-title-md">{{ order.totalCents | money }}</span>
                  </div>
                </mat-expansion-panel>
              }
            </mat-accordion>

            <div class="flex flex-col items-center gap-2 py-4">
              @if (loadMoreError(); as loadError) {
                <p class="mat-font-body-md error-text m-0" role="alert">{{ loadError.message }}</p>
              }
              @if (nextCursor()) {
                <button
                  mat-stroked-button
                  type="button"
                  [disabled]="loadingMore()"
                  (click)="loadMore()"
                >
                  @if (loadingMore()) {
                    <mat-spinner diameter="18" class="inline-spinner" />
                    Loading…
                  } @else {
                    {{ loadMoreError() ? 'Try again' : 'Load more' }}
                  }
                </button>
              }
            </div>
          }
        }
      }
    </section>
  `,
  styles: `
    .muted {
      color: var(--app-color-on-surface-muted);
    }
    .error-text {
      color: var(--app-color-error);
    }
    .order-panel {
      border-radius: var(--app-radius-card) !important;
      margin-bottom: var(--app-space-3);
      border: 1px solid var(--app-color-outline);
      box-shadow: none !important;
    }
    .order-header {
      height: auto !important;
      min-height: 4.5rem;
      padding-top: var(--app-space-3);
      padding-bottom: var(--app-space-3);
    }
    .order-id {
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    }
    .status-chip {
      padding: var(--app-space-1) var(--app-space-3);
      border-radius: var(--app-radius-full);
      background: var(--mat-sys-primary-container);
      color: var(--mat-sys-on-primary-container);
    }
    .item-row + .item-row {
      border-top: 1px solid var(--app-color-outline);
    }
    .item-name {
      overflow-wrap: anywhere;
    }
    .inline-spinner {
      display: inline-block;
      margin-right: var(--app-space-2);
      vertical-align: middle;
    }
  `,
})
export class OrdersPage implements OnInit {
  protected readonly auth = inject(AuthService);
  private readonly api = inject(OrdersApi);
  private readonly router = inject(Router);
  private request?: Subscription;

  protected readonly orders = signal<Order[]>([]);
  protected readonly nextCursor = signal<string | null>(null);
  protected readonly status = signal<'loading' | 'ready' | 'error'>('loading');
  protected readonly error = signal<ApiError | null>(null);
  protected readonly loadingMore = signal(false);
  protected readonly loadMoreError = signal<ApiError | null>(null);
  protected readonly hasOrders = computed(() => this.orders().length > 0);

  ngOnInit(): void {
    this.load();
  }

  protected load(): void {
    this.request?.unsubscribe();
    this.status.set('loading');
    this.error.set(null);
    this.request = this.api.list({ limit: ORDERS_PAGE_SIZE }).subscribe({
      next: (page) => {
        this.orders.set(page.data);
        this.nextCursor.set(page.nextCursor);
        this.status.set('ready');
      },
      error: (error: unknown) => {
        this.error.set(toApiError(error));
        this.status.set('error');
      },
    });
  }

  protected loadMore(): void {
    const cursor = this.nextCursor();
    if (!cursor || this.loadingMore()) {
      return;
    }
    this.loadingMore.set(true);
    this.loadMoreError.set(null);
    this.api.list({ cursor, limit: ORDERS_PAGE_SIZE }).subscribe({
      next: (page) => {
        this.orders.update((current) => [...current, ...page.data]);
        this.nextCursor.set(page.nextCursor);
        this.loadingMore.set(false);
      },
      error: (error: unknown) => {
        this.loadMoreError.set(toApiError(error));
        this.loadingMore.set(false);
      },
    });
  }

  protected shortId(id: string): string {
    return id.slice(0, SHORT_ID_LENGTH).toUpperCase();
  }

  protected itemCount(order: Order): number {
    return order.items.reduce((sum, item) => sum + item.quantity, 0);
  }

  protected statusLabel(order: Order): string {
    return order.status === 'CREATED' ? 'Placed' : order.status;
  }

  protected browse(): void {
    void this.router.navigate(['/catalog']);
  }
}
