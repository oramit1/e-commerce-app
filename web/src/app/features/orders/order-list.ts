import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatExpansionModule } from '@angular/material/expansion';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import type { Order } from '../../core/api/api.models';
import { MoneyPipe } from '../../shared/money.pipe';
import { OrdersListStore } from './orders-list.store';

const SHORT_ID_LENGTH = 8;

/** Expandable order rows plus "Load more". Shared by My orders and the admin orders screen. */
@Component({
  selector: 'app-order-list',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    DatePipe,
    MatButtonModule,
    MatExpansionModule,
    MatIconModule,
    MatProgressSpinnerModule,
    MoneyPipe,
  ],
  template: `
    <mat-accordion multi class="orders">
      @for (order of store.orders(); track order.id) {
        <mat-expansion-panel class="order-panel">
          <mat-expansion-panel-header class="order-header">
            <div class="flex w-full flex-wrap items-center gap-x-6 gap-y-1 pr-2">
              <div class="flex min-w-40 flex-col">
                <span class="mat-font-title-sm">{{
                  order.createdAt | date: 'd MMM y, HH:mm'
                }}</span>
                <span class="mat-font-body-sm muted order-id">#{{ shortId(order.id) }}</span>
              </div>
              <span class="status-chip mat-font-label-md">{{ statusLabel(order) }}</span>
              @if (showCustomer()) {
                <span class="mat-font-body-md muted flex items-center gap-1" [title]="order.userId">
                  <mat-icon class="small-icon" aria-hidden="true">person</mat-icon>
                  <span class="order-id">{{ shortId(order.userId) }}</span>
                </span>
              }
              <span class="mat-font-body-md muted"
                >{{ itemCount(order) }} {{ itemCount(order) === 1 ? 'item' : 'items' }}</span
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
      @if (store.loadMoreError(); as loadError) {
        <p class="mat-font-body-md error-text m-0" role="alert">{{ loadError.message }}</p>
      }
      @if (store.nextCursor()) {
        <button
          mat-stroked-button
          type="button"
          [disabled]="store.loadingMore()"
          (click)="store.loadMore()"
        >
          @if (store.loadingMore()) {
            <mat-spinner diameter="18" class="inline-spinner" />
            Loading…
          } @else {
            {{ store.loadMoreError() ? 'Try again' : 'Load more' }}
          }
        </button>
      }
    </div>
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
    .small-icon {
      font-size: 1.125rem;
      width: 1.125rem;
      height: 1.125rem;
    }
    .inline-spinner {
      display: inline-block;
      margin-right: var(--app-space-2);
      vertical-align: middle;
    }
  `,
})
export class OrderList {
  protected readonly store = inject(OrdersListStore);
  /** Admins see whose order it is (short user id; the full id is in the tooltip). */
  readonly showCustomer = input(false);

  protected shortId(id: string): string {
    return id.slice(0, SHORT_ID_LENGTH).toUpperCase();
  }

  protected itemCount(order: Order): number {
    return order.items.reduce((sum, item) => sum + item.quantity, 0);
  }

  protected statusLabel(order: Order): string {
    return order.status === 'CREATED' ? 'Placed' : order.status;
  }
}
