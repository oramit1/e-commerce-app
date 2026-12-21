import { ChangeDetectionStrategy, Component, inject, output, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatDividerModule } from '@angular/material/divider';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSnackBar } from '@angular/material/snack-bar';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import {
  ApiErrorCode,
  detailNumber,
  detailString,
  toApiError,
  type ApiError,
} from '../../core/api/api-error';
import { OrdersApi } from '../../core/api/orders.api';
import { ProductsApi } from '../../core/api/products.api';
import { MoneyPipe } from '../../shared/money.pipe';
import { EmptyState } from '../../shared/ui/empty-state';
import { CatalogStore } from '../catalog/catalog.store';
import { CartService, maxQuantity, type CartLine } from './cart.service';

const SNACKBAR_MS = 5000;

@Component({
  selector: 'app-cart-drawer',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    MatButtonModule,
    MatDividerModule,
    MatIconModule,
    MatProgressSpinnerModule,
    MoneyPipe,
    EmptyState,
  ],
  template: `
    <div class="flex h-full flex-col">
      <header class="flex items-center justify-between px-5 py-4">
        <h2 class="mat-font-title-lg m-0">Your cart</h2>
        <button mat-icon-button type="button" aria-label="Close cart" (click)="closed.emit()">
          <mat-icon>close</mat-icon>
        </button>
      </header>
      <mat-divider />

      @if (cart.isEmpty()) {
        <div class="flex flex-1 items-center justify-center">
          <app-empty-state
            icon="shopping_cart"
            title="Your cart is empty"
            message="Add something from the catalog before it sells out."
          >
            <button mat-flat-button type="button" (click)="browse()">Browse products</button>
          </app-empty-state>
        </div>
      } @else {
        <ul class="m-0 flex flex-1 list-none flex-col gap-3 overflow-y-auto p-4">
          @for (line of cart.lines(); track line.productId) {
            <li class="cart-line flex flex-col gap-3 p-4" [class.has-issue]="line.issue">
              <div class="flex items-start justify-between gap-3">
                <div class="flex min-w-0 flex-col gap-1">
                  <span class="mat-font-title-sm line-name">{{ line.name }}</span>
                  <span class="mat-font-body-sm muted">{{ line.unitPriceCents | money }} each</span>
                  @if (issueLabel(line); as label) {
                    <span class="mat-font-label-md issue flex items-center gap-1" role="status">
                      <mat-icon class="issue-icon">error</mat-icon>{{ label }}
                    </span>
                  }
                </div>
                <button
                  mat-icon-button
                  type="button"
                  [attr.aria-label]="'Remove ' + line.name"
                  (click)="cart.remove(line.productId)"
                >
                  <mat-icon>delete</mat-icon>
                </button>
              </div>
              <div class="flex items-center justify-between gap-3">
                <div
                  class="stepper flex items-center"
                  role="group"
                  [attr.aria-label]="'Quantity of ' + line.name"
                >
                  <button
                    mat-icon-button
                    type="button"
                    aria-label="Decrease quantity"
                    [disabled]="line.quantity <= 1 || isBlocked(line)"
                    (click)="cart.setQuantity(line.productId, line.quantity - 1)"
                  >
                    <mat-icon>remove</mat-icon>
                  </button>
                  <span class="mat-font-title-sm qty" aria-live="polite">{{ line.quantity }}</span>
                  <button
                    mat-icon-button
                    type="button"
                    aria-label="Increase quantity"
                    [disabled]="line.quantity >= max(line) || isBlocked(line)"
                    (click)="cart.setQuantity(line.productId, line.quantity + 1)"
                  >
                    <mat-icon>add</mat-icon>
                  </button>
                </div>
                <span class="mat-font-title-md">{{
                  line.quantity * line.unitPriceCents | money
                }}</span>
              </div>
            </li>
          }
        </ul>

        <footer class="footer flex flex-col gap-3 p-5">
          @if (placeError(); as error) {
            <p class="mat-font-body-md error-text m-0" role="alert">{{ error.message }}</p>
          }
          @if (cart.hasBlockingIssue()) {
            <p class="mat-font-body-sm muted m-0">
              Remove the items marked above to place your order.
            </p>
          }
          <div class="flex items-center justify-between">
            <span class="mat-font-title-md">Total</span>
            <span class="mat-font-headline-sm total">{{ cart.totalCents() | money }}</span>
          </div>
          <button
            mat-flat-button
            type="button"
            class="place-order"
            [disabled]="submitting() || cart.hasBlockingIssue()"
            (click)="placeOrder()"
          >
            @if (submitting()) {
              <mat-spinner diameter="20" class="inline-spinner" />
              Placing order…
            } @else {
              {{ placeError() ? 'Try again' : 'Place order' }}
            }
          </button>
        </footer>
      }
    </div>
  `,
  styles: `
    :host {
      display: block;
      height: 100%;
    }
    .cart-line {
      border-radius: var(--app-radius-card);
      border: 1px solid var(--app-color-outline);
      background: var(--mat-sys-surface-container-lowest);
    }
    .cart-line.has-issue {
      border-color: var(--app-color-error);
    }
    .line-name {
      overflow-wrap: anywhere;
    }
    .muted {
      color: var(--app-color-on-surface-muted);
    }
    .issue,
    .error-text {
      color: var(--app-color-error);
    }
    .issue-icon {
      font-size: 1rem;
      width: 1rem;
      height: 1rem;
    }
    .stepper {
      border-radius: var(--app-radius-full);
      border: 1px solid var(--app-color-outline);
    }
    .qty {
      min-width: 2rem;
      text-align: center;
    }
    .footer {
      border-top: 1px solid var(--app-color-outline);
      background: var(--mat-sys-surface-container-low);
    }
    .total {
      font-weight: 600;
    }
    .place-order {
      height: 3rem;
    }
    .inline-spinner {
      display: inline-block;
      margin-right: var(--app-space-2);
      vertical-align: middle;
    }
  `,
})
export class CartDrawer {
  protected readonly cart = inject(CartService);
  private readonly ordersApi = inject(OrdersApi);
  private readonly productsApi = inject(ProductsApi);
  private readonly catalog = inject(CatalogStore);
  private readonly snackBar = inject(MatSnackBar);
  private readonly router = inject(Router);

  readonly closed = output<void>();
  protected readonly submitting = signal(false);
  protected readonly placeError = signal<ApiError | null>(null);

  protected max(line: CartLine): number {
    return maxQuantity(line.stock);
  }

  protected isBlocked(line: CartLine): boolean {
    return line.issue === 'sold-out' || line.issue === 'unavailable';
  }

  protected issueLabel(line: CartLine): string | null {
    switch (line.issue) {
      case 'low-stock':
        return `Only ${line.stock} left`;
      case 'sold-out':
        return 'Sold out';
      case 'unavailable':
        return 'No longer available';
      default:
        return null;
    }
  }

  protected browse(): void {
    this.closed.emit();
    void this.router.navigate(['/catalog']);
  }

  /** The disabled button plus this guard stop double submits (O9). */
  protected async placeOrder(): Promise<void> {
    if (this.submitting()) {
      return;
    }
    this.submitting.set(true);
    this.placeError.set(null);
    try {
      await firstValueFrom(
        this.ordersApi.place(
          this.cart.lines().map((line) => ({ productId: line.productId, quantity: line.quantity })),
        ),
      );
      this.cart.clear();
      this.snackBar.open('Order placed', 'OK', { duration: SNACKBAR_MS });
      this.closed.emit();
      void this.router.navigate(['/orders']);
    } catch (error) {
      this.handleFailure(toApiError(error));
    } finally {
      this.submitting.set(false);
    }
  }

  private handleFailure(error: ApiError): void {
    const productId = detailString(error, 'productId');
    const line = this.cart.lines().find((l) => l.productId === productId);
    if (!productId || !line) {
      this.placeError.set(error);
      return;
    }

    if (error.code === ApiErrorCode.INSUFFICIENT_STOCK) {
      const available = detailNumber(error, 'available') ?? 0;
      this.cart.markInsufficient(productId, available);
      this.notify(
        available > 0
          ? `Someone just bought some "${line.name}". Only ${available} left, so we updated your cart.`
          : `Someone just bought the last "${line.name}". It's sold out now.`,
      );
      this.refreshProduct(productId);
      return;
    }
    if (
      error.code === ApiErrorCode.PRODUCT_UNAVAILABLE ||
      error.code === ApiErrorCode.PRODUCT_NOT_FOUND
    ) {
      this.cart.markUnavailable(productId);
      this.notify(`"${line.name}" is no longer available. Remove it to continue.`);
      return;
    }
    this.placeError.set(error);
  }

  /** Re-read the product so the cart line and its catalog card show the real stock (U1). */
  private refreshProduct(productId: string): void {
    this.productsApi.get(productId).subscribe({
      next: (product) => {
        this.cart.applyProduct(product);
        this.catalog.upsert(product);
      },
      error: () => this.cart.markUnavailable(productId),
    });
  }

  private notify(message: string): void {
    this.snackBar.open(message, 'OK', { duration: SNACKBAR_MS });
  }
}
