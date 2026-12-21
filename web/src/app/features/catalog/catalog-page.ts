import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSnackBar } from '@angular/material/snack-bar';
import { ActivatedRoute, Router } from '@angular/router';
import { debounceTime, distinctUntilChanged, map } from 'rxjs';
import type { Product } from '../../core/api/api.models';
import { AuthService } from '../../core/auth/auth.service';
import { EmptyState } from '../../shared/ui/empty-state';
import { ErrorState } from '../../shared/ui/error-state';
import { Skeleton } from '../../shared/ui/skeleton';
import { CartService } from '../cart/cart.service';
import { CatalogStore } from './catalog.store';
import { ProductCard } from './product-card';

const SEARCH_DEBOUNCE_MS = 300;
const SNACKBAR_MS = 2500;

@Component({
  selector: 'app-catalog-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    MatButtonModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatProgressSpinnerModule,
    EmptyState,
    ErrorState,
    Skeleton,
    ProductCard,
  ],
  template: `
    <section class="flex flex-col gap-6">
      <header class="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div class="flex flex-col gap-1">
          <h1 class="mat-font-headline-md m-0">Catalog</h1>
          <p class="mat-font-body-lg muted m-0">Limited stock. When it's gone, it's gone.</p>
        </div>
        <mat-form-field
          appearance="outline"
          class="search-field w-full md:max-w-sm"
          subscriptSizing="dynamic"
        >
          <mat-icon matPrefix>search</mat-icon>
          <mat-label>Search products</mat-label>
          <input matInput type="search" [formControl]="searchControl" autocomplete="off" />
          @if (searchControl.value) {
            <button
              matSuffix
              mat-icon-button
              type="button"
              aria-label="Clear search"
              (click)="clearSearch()"
            >
              <mat-icon>close</mat-icon>
            </button>
          }
        </mat-form-field>
      </header>

      @if (auth.isAdmin()) {
        <div class="admin-note flex items-center gap-3 px-4 py-3" role="note">
          <mat-icon>admin_panel_settings</mat-icon>
          <span class="mat-font-body-md"
            >Admin tools are available through the API. You can browse the catalog here.</span
          >
        </div>
      }

      @switch (store.status()) {
        @case ('loading') {
          <app-skeleton variant="card" [count]="8" />
        }
        @case ('error') {
          <app-error-state
            title="Couldn't load products"
            [message]="store.error()?.message ?? ''"
            (retry)="store.reload()"
          />
        }
        @default {
          @if (store.products().length === 0) {
            @if (store.search()) {
              <app-empty-state
                icon="search_off"
                [title]="'No products match &quot;' + store.search() + '&quot;'"
                message="Try a different word, or clear the search to see everything."
              >
                <button mat-stroked-button type="button" (click)="clearSearch()">
                  Clear search
                </button>
              </app-empty-state>
            } @else {
              <app-empty-state
                icon="inventory_2"
                title="No products yet"
                message="Check back soon, new items are on the way."
              />
            }
          } @else {
            <div class="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              @for (product of store.products(); track product.id) {
                <app-product-card
                  [product]="product"
                  [quantityInCart]="cart.quantityOf(product.id)"
                  [showAddButton]="!auth.isAdmin()"
                  (add)="addToCart($event)"
                />
              }
            </div>

            <div class="flex flex-col items-center gap-2 py-4">
              @if (store.loadMoreError(); as loadMoreError) {
                <p class="mat-font-body-md error-text m-0" role="alert">
                  {{ loadMoreError.message }}
                </p>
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
    .admin-note {
      border-radius: var(--app-radius-card);
      background: var(--mat-sys-tertiary-container);
      color: var(--mat-sys-on-tertiary-container);
    }
    .inline-spinner {
      display: inline-block;
      margin-right: var(--app-space-2);
      vertical-align: middle;
    }
  `,
})
export class CatalogPage implements OnInit {
  protected readonly store = inject(CatalogStore);
  protected readonly cart = inject(CartService);
  protected readonly auth = inject(AuthService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly snackBar = inject(MatSnackBar);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly searchControl = new FormControl('', { nonNullable: true });

  ngOnInit(): void {
    // The URL is the source of truth for the search, so it survives reloads and back/forward.
    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((params) => {
      const term = (params.get('search') ?? '').trim();
      if (this.searchControl.value.trim() !== term) {
        this.searchControl.setValue(term, { emitEvent: false });
      }
      this.store.load(term);
    });

    this.searchControl.valueChanges
      .pipe(
        debounceTime(SEARCH_DEBOUNCE_MS),
        map((value) => value.trim()),
        distinctUntilChanged(),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((term) => this.navigateToSearch(term));
  }

  protected clearSearch(): void {
    this.searchControl.setValue('', { emitEvent: false });
    this.navigateToSearch('');
  }

  protected addToCart(product: Product): void {
    if (!this.cart.add(product)) {
      return;
    }
    this.snackBar
      .open(`Added "${product.name}" to your cart`, 'View cart', { duration: SNACKBAR_MS })
      .onAction()
      .subscribe(() => this.cart.drawerOpen.set(true));
  }

  private navigateToSearch(term: string): void {
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { search: term || null },
      replaceUrl: true,
    });
  }
}
