import { ChangeDetectionStrategy, Component, OnInit, inject } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { Router } from '@angular/router';
import { EmptyState } from '../../shared/ui/empty-state';
import { ErrorState } from '../../shared/ui/error-state';
import { Skeleton } from '../../shared/ui/skeleton';
import { OrderList } from './order-list';
import { OrdersListStore } from './orders-list.store';

/** Customer order history. Admins are routed to /admin/orders instead (customerOrdersGuard). */
@Component({
  selector: 'app-orders-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [OrdersListStore],
  imports: [MatButtonModule, EmptyState, ErrorState, Skeleton, OrderList],
  template: `
    <section class="flex flex-col gap-6">
      <header class="flex flex-col gap-1">
        <h1 class="mat-font-headline-md m-0">My orders</h1>
        <p class="mat-font-body-lg muted m-0">Newest first. Open an order to see its items.</p>
      </header>

      @switch (store.status()) {
        @case ('loading') {
          <app-skeleton variant="row" [count]="5" />
        }
        @case ('error') {
          <app-error-state
            title="Couldn't load your orders"
            [message]="store.error()?.message ?? ''"
            (retry)="store.load()"
          />
        }
        @default {
          @if (store.orders().length === 0) {
            <app-empty-state
              icon="receipt_long"
              title="No orders yet"
              message="When you place an order, it shows up here."
            >
              <button mat-flat-button type="button" (click)="browse()">Browse products</button>
            </app-empty-state>
          } @else {
            <app-order-list />
          }
        }
      }
    </section>
  `,
  styles: `
    .muted {
      color: var(--app-color-on-surface-muted);
    }
  `,
})
export class OrdersPage implements OnInit {
  protected readonly store = inject(OrdersListStore);
  private readonly router = inject(Router);

  ngOnInit(): void {
    this.store.load(null);
  }

  protected browse(): void {
    void this.router.navigate(['/catalog']);
  }
}
