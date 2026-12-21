import { Injectable, inject, signal } from '@angular/core';
import type { Subscription } from 'rxjs';
import type { Order } from '../../core/api/api.models';
import { toApiError, type ApiError } from '../../core/api/api-error';
import { OrdersApi } from '../../core/api/orders.api';

export const ORDERS_PAGE_SIZE = 10;

/** Paged order list for one screen. Provided by each page (customer or admin), not root. */
@Injectable()
export class OrdersListStore {
  private readonly api = inject(OrdersApi);
  private listRequest?: Subscription;
  private moreRequest?: Subscription;

  readonly orders = signal<Order[]>([]);
  readonly nextCursor = signal<string | null>(null);
  readonly status = signal<'loading' | 'ready' | 'error'>('loading');
  readonly error = signal<ApiError | null>(null);
  readonly loadingMore = signal(false);
  readonly loadMoreError = signal<ApiError | null>(null);
  /** Admin filter; the API ignores it for customers (A3). */
  readonly userId = signal<string | null>(null);

  /** A new filter cancels any request still in flight, so results never arrive out of order. */
  load(userId: string | null = this.userId()): void {
    this.listRequest?.unsubscribe();
    this.moreRequest?.unsubscribe();
    this.userId.set(userId);
    this.status.set('loading');
    this.error.set(null);
    this.loadingMore.set(false);
    this.loadMoreError.set(null);
    this.listRequest = this.api
      .list({ limit: ORDERS_PAGE_SIZE, userId: userId ?? undefined })
      .subscribe({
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

  loadMore(): void {
    const cursor = this.nextCursor();
    if (!cursor || this.loadingMore()) {
      return;
    }
    this.loadingMore.set(true);
    this.loadMoreError.set(null);
    this.moreRequest = this.api
      .list({ cursor, limit: ORDERS_PAGE_SIZE, userId: this.userId() ?? undefined })
      .subscribe({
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
}
