import { DatePipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  Injector,
  OnInit,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatMenuModule } from '@angular/material/menu';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSnackBar } from '@angular/material/snack-bar';
import { MatTableModule } from '@angular/material/table';
import { MatTooltipModule } from '@angular/material/tooltip';
import { ActivatedRoute, Router } from '@angular/router';
import { debounceTime, distinctUntilChanged, firstValueFrom, map } from 'rxjs';
import type { Product } from '../../../core/api/api.models';
import { toApiError } from '../../../core/api/api-error';
import { ProductsApi } from '../../../core/api/products.api';
import { MoneyPipe } from '../../../shared/money.pipe';
import { ConfirmDialog, type ConfirmDialogData } from '../../../shared/ui/confirm-dialog';
import { EmptyState } from '../../../shared/ui/empty-state';
import { ErrorState } from '../../../shared/ui/error-state';
import { Skeleton } from '../../../shared/ui/skeleton';
import { AdminProductsStore } from './admin-products.store';
import { ProductFormDialog, type ProductFormDialogData } from './product-form-dialog';
import { StockDialog, type StockDialogData } from './stock-dialog';

const SEARCH_DEBOUNCE_MS = 300;
const SNACKBAR_MS = 3000;
/** Same threshold as the customer "Only N left" badge. */
const LOW_STOCK_THRESHOLD = 5;
const COLUMNS = ['name', 'price', 'stock', 'status', 'updated', 'actions'];

@Component({
  selector: 'app-admin-products-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [AdminProductsStore],
  imports: [
    DatePipe,
    ReactiveFormsModule,
    MatButtonModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatMenuModule,
    MatProgressSpinnerModule,
    MatTableModule,
    MatTooltipModule,
    MoneyPipe,
    EmptyState,
    ErrorState,
    Skeleton,
  ],
  template: `
    <section class="flex flex-col gap-6">
      <header class="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <mat-form-field appearance="outline" class="w-full md:max-w-sm" subscriptSizing="dynamic">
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
        <button mat-flat-button type="button" class="self-start md:self-auto" (click)="create()">
          <mat-icon>add</mat-icon>
          New product
        </button>
      </header>

      @switch (store.status()) {
        @case ('loading') {
          <app-skeleton variant="row" [count]="6" />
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
                message="Add the first product and set its starting stock."
              >
                <button mat-flat-button type="button" (click)="create()">New product</button>
              </app-empty-state>
            }
          } @else {
            <div class="table-card">
              <div class="table-scroll">
                <table mat-table [dataSource]="store.products()" class="products-table">
                  <ng-container matColumnDef="name">
                    <th mat-header-cell *matHeaderCellDef>Product</th>
                    <td mat-cell *matCellDef="let product">
                      <div class="flex flex-col py-2">
                        <span class="mat-font-title-sm name">{{ product.name }}</span>
                        @if (product.description) {
                          <span class="mat-font-body-sm muted description">{{
                            product.description
                          }}</span>
                        }
                      </div>
                    </td>
                  </ng-container>

                  <ng-container matColumnDef="price">
                    <th mat-header-cell *matHeaderCellDef class="numeric">Price</th>
                    <td mat-cell *matCellDef="let product" class="numeric nowrap">
                      {{ product.priceCents | money }}
                    </td>
                  </ng-container>

                  <ng-container matColumnDef="stock">
                    <th mat-header-cell *matHeaderCellDef class="numeric">Stock</th>
                    <td mat-cell *matCellDef="let product" class="numeric">
                      <span
                        class="stock mat-font-title-sm"
                        [class.stock-low]="product.stock > 0 && product.stock <= lowStock"
                        [class.stock-out]="product.stock === 0"
                        >{{ product.stock }}</span
                      >
                    </td>
                  </ng-container>

                  <ng-container matColumnDef="status">
                    <th mat-header-cell *matHeaderCellDef>Status</th>
                    <td mat-cell *matCellDef="let product">
                      <span
                        class="status mat-font-label-md"
                        [class.status-inactive]="!product.isActive"
                        >{{ product.isActive ? 'Active' : 'Inactive' }}</span
                      >
                    </td>
                  </ng-container>

                  <ng-container matColumnDef="updated">
                    <th mat-header-cell *matHeaderCellDef>Updated</th>
                    <td mat-cell *matCellDef="let product" class="muted nowrap">
                      {{ product.updatedAt | date: 'd MMM y, HH:mm' }}
                    </td>
                  </ng-container>

                  <ng-container matColumnDef="actions">
                    <th mat-header-cell *matHeaderCellDef class="actions-cell">
                      <span class="sr-only">Actions</span>
                    </th>
                    <td mat-cell *matCellDef="let product" class="actions-cell">
                      <div class="flex items-center justify-end">
                        @if (busyId() === product.id) {
                          <mat-spinner diameter="20" class="mx-3" aria-label="Saving" />
                        } @else {
                          <button
                            mat-icon-button
                            type="button"
                            matTooltip="Adjust stock"
                            [attr.aria-label]="'Adjust stock of ' + product.name"
                            (click)="adjustStock(product)"
                          >
                            <mat-icon>inventory</mat-icon>
                          </button>
                          <button
                            mat-icon-button
                            type="button"
                            [attr.aria-label]="'More actions for ' + product.name"
                            [matMenuTriggerFor]="rowMenu"
                            [matMenuTriggerData]="{ product }"
                          >
                            <mat-icon>more_vert</mat-icon>
                          </button>
                        }
                      </div>
                    </td>
                  </ng-container>

                  <tr mat-header-row *matHeaderRowDef="columns"></tr>
                  <tr
                    mat-row
                    *matRowDef="let product; columns: columns"
                    [class.row-inactive]="!product.isActive"
                  ></tr>
                </table>
              </div>
            </div>

            <mat-menu #rowMenu="matMenu" xPosition="before">
              <ng-template matMenuContent let-product="product">
                <button mat-menu-item type="button" (click)="edit(product)">
                  <mat-icon>edit</mat-icon>
                  <span>Edit</span>
                </button>
                <button mat-menu-item type="button" (click)="adjustStock(product)">
                  <mat-icon>inventory</mat-icon>
                  <span>Adjust stock</span>
                </button>
                @if (product.isActive) {
                  <button mat-menu-item type="button" (click)="setActive(product, false)">
                    <mat-icon>visibility_off</mat-icon>
                    <span>Deactivate</span>
                  </button>
                } @else {
                  <button mat-menu-item type="button" (click)="setActive(product, true)">
                    <mat-icon>visibility</mat-icon>
                    <span>Activate</span>
                  </button>
                }
              </ng-template>
            </mat-menu>

            <div class="flex flex-col items-center gap-2">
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
    .table-card {
      border: 1px solid var(--app-color-outline);
      border-radius: var(--app-radius-card);
      background: var(--mat-sys-surface-container-lowest);
      overflow: hidden;
    }
    .table-scroll {
      overflow-x: auto;
    }
    .products-table {
      min-width: 40rem;
      background: transparent;
    }
    .name {
      overflow-wrap: anywhere;
    }
    .description {
      display: -webkit-box;
      -webkit-line-clamp: 1;
      line-clamp: 1;
      -webkit-box-orient: vertical;
      overflow: hidden;
      max-width: 28rem;
    }
    .numeric {
      text-align: right;
    }
    .nowrap {
      white-space: nowrap;
    }
    .muted {
      color: var(--app-color-on-surface-muted);
    }
    .stock {
      display: inline-block;
      min-width: 2.5rem;
      padding: 0.125rem var(--app-space-2);
      border-radius: var(--app-radius-full);
      text-align: center;
    }
    .stock-low {
      background: var(--app-badge-low-bg);
      color: var(--app-badge-low-fg);
    }
    .stock-out {
      background: var(--app-badge-out-bg);
      color: var(--app-badge-out-fg);
    }
    .status {
      display: inline-block;
      padding: 0.125rem var(--app-space-3);
      border-radius: var(--app-radius-full);
      background: var(--app-badge-ok-bg);
      color: var(--app-badge-ok-fg);
      white-space: nowrap;
    }
    .status-inactive {
      background: var(--mat-sys-surface-container-highest);
      color: var(--app-color-on-surface-muted);
    }
    .row-inactive .name {
      color: var(--app-color-on-surface-muted);
    }
    .actions-cell {
      width: 1%;
      padding-right: var(--app-space-2);
    }
    .error-text {
      color: var(--app-color-error);
    }
    .inline-spinner {
      display: inline-block;
      margin-right: var(--app-space-2);
      vertical-align: middle;
    }
    @media (max-width: 599.98px) {
      .mat-column-updated {
        display: none;
      }
    }
  `,
})
export class AdminProductsPage implements OnInit {
  protected readonly store = inject(AdminProductsStore);
  private readonly api = inject(ProductsApi);
  private readonly dialog = inject(MatDialog);
  private readonly snackBar = inject(MatSnackBar);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly injector = inject(Injector);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly columns = COLUMNS;
  protected readonly lowStock = LOW_STOCK_THRESHOLD;
  protected readonly searchControl = new FormControl('', { nonNullable: true });
  /** The row whose activate/deactivate request is in flight (U5). */
  protected readonly busyId = signal<string | null>(null);

  ngOnInit(): void {
    // The URL is the source of truth for the search, as in the catalog.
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

  protected async create(): Promise<void> {
    const created = await this.openProductForm({});
    if (created) {
      this.store.prepend(created);
      this.notify(`Created "${created.name}"`);
    }
  }

  protected async edit(product: Product): Promise<void> {
    const updated = await this.openProductForm({ product });
    if (updated) {
      this.store.upsert(updated);
      this.notify(`Saved "${updated.name}"`);
    }
  }

  protected async adjustStock(product: Product): Promise<void> {
    const ref = this.dialog.open<StockDialog, StockDialogData, Product>(StockDialog, {
      data: { product },
      injector: this.injector,
      autoFocus: 'first-tabbable',
    });
    const updated = await firstValueFrom(ref.afterClosed());
    if (updated) {
      this.store.upsert(updated);
      this.notify(`Stock of "${updated.name}" is now ${updated.stock}`);
    }
  }

  protected async setActive(product: Product, isActive: boolean): Promise<void> {
    if (!isActive && !(await this.confirmDeactivate(product))) {
      return;
    }
    this.busyId.set(product.id);
    try {
      const updated = await firstValueFrom(this.api.update(product.id, { isActive }));
      this.store.upsert(updated);
      this.notify(`"${updated.name}" is now ${isActive ? 'active' : 'inactive'}`);
    } catch (error) {
      this.notify(toApiError(error).message);
    } finally {
      this.busyId.set(null);
    }
  }

  private async openProductForm(data: ProductFormDialogData): Promise<Product | undefined> {
    const ref = this.dialog.open<ProductFormDialog, ProductFormDialogData, Product>(
      ProductFormDialog,
      { data, injector: this.injector, autoFocus: 'first-tabbable' },
    );
    return firstValueFrom(ref.afterClosed());
  }

  private async confirmDeactivate(product: Product): Promise<boolean> {
    const ref = this.dialog.open<ConfirmDialog, ConfirmDialogData, boolean>(ConfirmDialog, {
      data: {
        title: `Deactivate "${product.name}"?`,
        message:
          'Customers will no longer see it or be able to order it. Past orders keep it. You can activate it again at any time.',
        confirmLabel: 'Deactivate',
        destructive: true,
      },
    });
    return (await firstValueFrom(ref.afterClosed())) === true;
  }

  private notify(message: string): void {
    this.snackBar.open(message, 'OK', { duration: SNACKBAR_MS });
  }

  private navigateToSearch(term: string): void {
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { search: term || null },
      replaceUrl: true,
    });
  }
}
