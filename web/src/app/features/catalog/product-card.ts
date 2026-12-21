import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatIconModule } from '@angular/material/icon';
import type { Product } from '../../core/api/api.models';
import { MoneyPipe } from '../../shared/money.pipe';
import { StockBadge } from '../../shared/ui/stock-badge';
import { maxQuantity } from '../cart/cart.service';

@Component({
  selector: 'app-product-card',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatCardModule, MatButtonModule, MatIconModule, MoneyPipe, StockBadge],
  template: `
    <mat-card appearance="outlined" class="product-card h-full" [class.sold-out]="soldOut()">
      <div class="flex h-full flex-col gap-2 p-5">
        <div class="flex items-start justify-between gap-3">
          <h3 class="mat-font-title-md name m-0">{{ product().name }}</h3>
          <app-stock-badge [stock]="product().stock" />
        </div>
        <p class="mat-font-body-md description m-0">{{ product().description }}</p>
        <div class="mt-auto flex flex-wrap items-center justify-between gap-3 pt-4">
          <span class="mat-font-title-lg price">{{ product().priceCents | money }}</span>
          @if (showAddButton()) {
            <button
              mat-flat-button
              type="button"
              [disabled]="!canAdd()"
              [attr.aria-label]="'Add ' + product().name + ' to cart'"
              (click)="add.emit(product())"
            >
              <mat-icon>{{ soldOut() ? 'block' : 'add_shopping_cart' }}</mat-icon>
              {{ buttonLabel() }}
            </button>
          }
        </div>
        @if (quantityInCart() > 0) {
          <span class="mat-font-label-md in-cart">{{ quantityInCart() }} in your cart</span>
        }
      </div>
    </mat-card>
  `,
  styles: `
    .product-card {
      transition:
        box-shadow 150ms ease,
        transform 150ms ease;
    }
    .product-card:not(.sold-out):hover {
      box-shadow: var(--mat-sys-level2);
      transform: translateY(-1px);
    }
    .sold-out {
      opacity: 0.6;
      background: var(--mat-sys-surface-container-low);
    }
    .name {
      overflow-wrap: anywhere;
    }
    .description {
      color: var(--app-color-on-surface-muted);
      display: -webkit-box;
      -webkit-line-clamp: 2;
      line-clamp: 2;
      -webkit-box-orient: vertical;
      overflow: hidden;
      min-height: 2lh;
    }
    .price {
      color: var(--app-color-on-surface);
      font-weight: 600;
    }
    .in-cart {
      color: var(--app-color-primary);
    }
  `,
})
export class ProductCard {
  readonly product = input.required<Product>();
  readonly quantityInCart = input(0);
  readonly showAddButton = input(true);
  readonly add = output<Product>();

  protected readonly soldOut = computed(() => this.product().stock <= 0);
  protected readonly atMax = computed(
    () => this.quantityInCart() >= maxQuantity(this.product().stock),
  );
  protected readonly canAdd = computed(() => !this.soldOut() && !this.atMax());
  protected readonly buttonLabel = computed(() => {
    if (this.soldOut()) return 'Sold out';
    return this.atMax() ? 'Max in cart' : 'Add to cart';
  });
}
