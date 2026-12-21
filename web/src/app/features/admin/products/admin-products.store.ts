import { Injectable, inject, signal } from '@angular/core';
import type { Subscription } from 'rxjs';
import type { Product } from '../../../core/api/api.models';
import { toApiError, type ApiError } from '../../../core/api/api-error';
import { ProductsApi } from '../../../core/api/products.api';

export const ADMIN_PRODUCTS_PAGE_SIZE = 20;
export type LoadStatus = 'loading' | 'ready' | 'error';

/** Admin table state. Provided by the page (not root), so it resets when the admin leaves. */
@Injectable()
export class AdminProductsStore {
  private readonly api = inject(ProductsApi);
  private listRequest?: Subscription;
  private moreRequest?: Subscription;

  readonly products = signal<Product[]>([]);
  readonly nextCursor = signal<string | null>(null);
  readonly status = signal<LoadStatus>('loading');
  readonly error = signal<ApiError | null>(null);
  readonly search = signal('');
  readonly loadingMore = signal(false);
  readonly loadMoreError = signal<ApiError | null>(null);

  /** A new search cancels any request still in flight, so results never arrive out of order. */
  load(search: string): void {
    this.listRequest?.unsubscribe();
    this.moreRequest?.unsubscribe();
    this.search.set(search);
    this.status.set('loading');
    this.error.set(null);
    this.loadingMore.set(false);
    this.loadMoreError.set(null);

    this.listRequest = this.api
      .list({ search, limit: ADMIN_PRODUCTS_PAGE_SIZE, includeInactive: true })
      .subscribe({
        next: (page) => {
          this.products.set(page.data);
          this.nextCursor.set(page.nextCursor);
          this.status.set('ready');
        },
        error: (error: unknown) => {
          this.error.set(toApiError(error));
          this.status.set('error');
        },
      });
  }

  reload(): void {
    this.load(this.search());
  }

  loadMore(): void {
    const cursor = this.nextCursor();
    if (!cursor || this.loadingMore()) {
      return;
    }
    this.loadingMore.set(true);
    this.loadMoreError.set(null);
    this.moreRequest = this.api
      .list({
        search: this.search(),
        cursor,
        limit: ADMIN_PRODUCTS_PAGE_SIZE,
        includeInactive: true,
      })
      .subscribe({
        next: (page) => {
          this.products.update((current) => [...current, ...page.data]);
          this.nextCursor.set(page.nextCursor);
          this.loadingMore.set(false);
        },
        error: (error: unknown) => {
          this.loadMoreError.set(toApiError(error));
          this.loadingMore.set(false);
        },
      });
  }

  upsert(product: Product): void {
    this.products.update((current) =>
      current.map((existing) => (existing.id === product.id ? product : existing)),
    );
  }

  /** New products are the newest, so they belong at the top (the list is sorted newest first). */
  prepend(product: Product): void {
    this.products.update((current) => [product, ...current.filter((p) => p.id !== product.id)]);
    if (this.status() !== 'ready') {
      this.status.set('ready');
    }
  }
}
