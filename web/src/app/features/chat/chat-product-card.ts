import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatSnackBar } from '@angular/material/snack-bar';
import type { ChatProduct, Product } from '../../core/api/api.models';
import { MoneyPipe } from '../../shared/money.pipe';
import { StockBadge } from '../../shared/ui/stock-badge';
import { CartService } from '../cart/cart.service';
import { CHAT_TYPOGRAPHY } from './chat-typography';

const SNACKBAR_MS = 2500;
export const MAX_CHAT_PRODUCTS = 10;
export const COLLAPSED_CHAT_PRODUCTS = 3;

/** The cart works with full products; a product the assistant returned is active by definition. */
export function toCartProduct(product: ChatProduct): Product {
  return {
    id: product.productId,
    name: product.name,
    description: product.description,
    priceCents: product.priceCents,
    stock: product.stock,
    isActive: true,
    createdAt: '',
    updatedAt: '',
  };
}

@Component({
  selector: 'app-chat-product-card',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatButtonModule, MatIconModule, MoneyPipe, StockBadge],
  template: `
    @let p = product();
    <article class="product flex items-center gap-3 p-3" [attr.aria-label]="p.name">
      <div class="flex min-w-0 flex-1 flex-col gap-1">
        <span class="mat-font-title-sm name" dir="auto">{{ p.name }}</span>
        <div class="flex flex-wrap items-center gap-2">
          <span class="mat-font-body-md price">{{ p.priceCents | money }}</span>
          <app-stock-badge [stock]="p.stock" />
        </div>
      </div>
      <button
        mat-stroked-button
        type="button"
        [disabled]="!canAdd()"
        [attr.aria-label]="'Add ' + p.name + ' to cart'"
        (click)="add()"
      >
        <mat-icon>add_shopping_cart</mat-icon>
        Add
      </button>
    </article>
  `,
  styles: [
    CHAT_TYPOGRAPHY,
    `
      .product {
        border: 1px solid var(--app-color-outline);
        border-radius: var(--app-radius-md);
        background: var(--app-color-surface);
      }
      .name {
        overflow-wrap: anywhere;
      }
      .price {
        font-weight: 600;
      }
    `,
  ],
})
export class ChatProductCard {
  readonly product = input.required<ChatProduct>();

  private readonly cart = inject(CartService);
  private readonly snackBar = inject(MatSnackBar);

  protected readonly canAdd = computed(() => this.cart.canAdd(toCartProduct(this.product())));

  protected add(): void {
    const product = toCartProduct(this.product());
    if (!this.cart.add(product)) return;
    this.snackBar
      .open(`Added "${product.name}" to your cart`, 'View cart', { duration: SNACKBAR_MS })
      .onAction()
      .subscribe(() => this.cart.drawerOpen.set(true));
  }
}

/** Up to 10 products; past 3, the rest wait behind "Show more". */
@Component({
  selector: 'app-chat-product-list',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatButtonModule, ChatProductCard],
  template: `
    <ul class="m-0 flex list-none flex-col gap-2 p-0" aria-label="Products">
      @for (product of visible(); track product.productId) {
        <li><app-chat-product-card [product]="product" /></li>
      }
    </ul>
    @if (hidden() > 0) {
      <button mat-button type="button" class="self-start" (click)="expanded.set(true)">
        Show {{ hidden() }} more
      </button>
    }
  `,
  host: { class: 'flex flex-col gap-1' },
})
export class ChatProductList {
  readonly products = input.required<readonly ChatProduct[]>();
  protected readonly expanded = signal(false);

  private readonly all = computed(() => this.products().slice(0, MAX_CHAT_PRODUCTS));
  protected readonly visible = computed(() =>
    this.expanded() ? this.all() : this.all().slice(0, COLLAPSED_CHAT_PRODUCTS),
  );
  protected readonly hidden = computed(() => this.all().length - this.visible().length);
}
