import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { ActivatedRoute, Router } from '@angular/router';
import { debounceTime, distinctUntilChanged, map } from 'rxjs';
import { EmptyState } from '../../../shared/ui/empty-state';
import { ErrorState } from '../../../shared/ui/error-state';
import { Skeleton } from '../../../shared/ui/skeleton';
import { OrderList } from '../../orders/order-list';
import { OrdersListStore } from '../../orders/orders-list.store';

const FILTER_DEBOUNCE_MS = 300;
/** Same shape the API's @IsUUID() accepts; an invalid id never reaches the API. */
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Every customer's orders, newest first, optionally filtered by user id (kept in ?userId=). */
@Component({
  selector: 'app-admin-orders-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [OrdersListStore],
  imports: [
    ReactiveFormsModule,
    MatButtonModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    EmptyState,
    ErrorState,
    Skeleton,
    OrderList,
  ],
  template: `
    <section class="flex flex-col gap-6">
      <mat-form-field appearance="outline" class="w-full md:max-w-md">
        <mat-icon matPrefix>person_search</mat-icon>
        <mat-label>Filter by user id</mat-label>
        <input
          matInput
          [formControl]="userIdControl"
          placeholder="e.g. 3f2c8a1e-…"
          autocomplete="off"
          spellcheck="false"
        />
        @if (userIdControl.value) {
          <button
            matSuffix
            mat-icon-button
            type="button"
            aria-label="Clear filter"
            (click)="clearFilter()"
          >
            <mat-icon>close</mat-icon>
          </button>
        }
        @if (userIdControl.invalid) {
          <mat-error>Enter a full user id (UUID)</mat-error>
        } @else {
          <mat-hint>Paste a customer's id to see only their orders.</mat-hint>
        }
      </mat-form-field>

      @switch (store.status()) {
        @case ('loading') {
          <app-skeleton variant="row" [count]="5" />
        }
        @case ('error') {
          <app-error-state
            title="Couldn't load orders"
            [message]="store.error()?.message ?? ''"
            (retry)="store.load()"
          />
        }
        @default {
          @if (store.orders().length === 0) {
            @if (store.userId()) {
              <app-empty-state
                icon="person_off"
                title="No orders for this user"
                message="This user hasn't ordered anything yet."
              >
                <button mat-stroked-button type="button" (click)="clearFilter()">
                  Clear filter
                </button>
              </app-empty-state>
            } @else {
              <app-empty-state
                icon="receipt_long"
                title="No orders yet"
                message="Orders from every customer show up here as they come in."
              />
            }
          } @else {
            <app-order-list [showCustomer]="true" />
          }
        }
      }
    </section>
  `,
})
export class AdminOrdersPage implements OnInit {
  protected readonly store = inject(OrdersListStore);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly userIdControl = new FormControl('', {
    nonNullable: true,
    validators: [
      (control) => {
        const value = (control.value as string).trim();
        return value === '' || UUID_PATTERN.test(value) ? null : { uuid: true };
      },
    ],
  });

  ngOnInit(): void {
    // The URL is the source of truth for the filter, so it survives reloads and can be shared.
    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((params) => {
      const raw = (params.get('userId') ?? '').trim().toLowerCase();
      const userId = UUID_PATTERN.test(raw) ? raw : null;
      if (this.userIdControl.value.trim().toLowerCase() !== (userId ?? '')) {
        this.userIdControl.setValue(userId ?? '', { emitEvent: false });
      }
      this.store.load(userId);
    });

    this.userIdControl.valueChanges
      .pipe(
        debounceTime(FILTER_DEBOUNCE_MS),
        map((value) => value.trim().toLowerCase()),
        distinctUntilChanged(),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((value) => {
        this.userIdControl.markAsTouched();
        if (value === '' || UUID_PATTERN.test(value)) {
          this.navigate(value);
        }
      });
  }

  protected clearFilter(): void {
    this.userIdControl.setValue('', { emitEvent: false });
    this.navigate('');
  }

  private navigate(userId: string): void {
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { userId: userId || null },
      replaceUrl: true,
    });
  }
}
