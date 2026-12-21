import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

export const LOW_STOCK_THRESHOLD = 5;

export type StockLevel = 'in-stock' | 'low' | 'sold-out';

export function stockLevel(stock: number): StockLevel {
  if (stock <= 0) return 'sold-out';
  return stock <= LOW_STOCK_THRESHOLD ? 'low' : 'in-stock';
}

export function stockLabel(stock: number): string {
  const level = stockLevel(stock);
  if (level === 'sold-out') return 'Sold out';
  return level === 'low' ? `Only ${stock} left` : 'In stock';
}

@Component({
  selector: 'app-stock-badge',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<span class="badge mat-font-label-md" [class]="'badge badge-' + level()">{{
    label()
  }}</span>`,
  styles: `
    .badge {
      display: inline-flex;
      align-items: center;
      padding: var(--app-space-1) var(--app-space-2);
      border-radius: var(--app-radius-full);
      white-space: nowrap;
    }
    .badge-in-stock {
      background: var(--app-badge-ok-bg);
      color: var(--app-badge-ok-fg);
    }
    .badge-low {
      background: var(--app-badge-low-bg);
      color: var(--app-badge-low-fg);
    }
    .badge-sold-out {
      background: var(--app-badge-out-bg);
      color: var(--app-badge-out-fg);
    }
  `,
})
export class StockBadge {
  readonly stock = input.required<number>();
  protected readonly level = computed(() => stockLevel(this.stock()));
  protected readonly label = computed(() => stockLabel(this.stock()));
}
