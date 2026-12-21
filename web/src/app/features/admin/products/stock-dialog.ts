import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { firstValueFrom } from 'rxjs';
import type { Product } from '../../../core/api/api.models';
import {
  ApiErrorCode,
  detailNumber,
  toApiError,
  validationFieldErrors,
  type ApiError,
} from '../../../core/api/api-error';
import { ProductsApi } from '../../../core/api/products.api';
import { AdminProductsStore } from './admin-products.store';
import { stockAfter, stockDeltaError } from './product-form';

export interface StockDialogData {
  product: Product;
}

const QUICK_DELTAS = [-10, -1, 1, 10] as const;

/** Relative stock change (+20 / −3), never an absolute value. Closes with the updated product. */
@Component({
  selector: 'app-stock-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    MatButtonModule,
    MatDialogModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatProgressSpinnerModule,
  ],
  template: `
    <h2 mat-dialog-title>Adjust stock</h2>
    <form [formGroup]="form" (ngSubmit)="save()" novalidate>
      <mat-dialog-content>
        <!-- Inner wrapper: Material's dialog-content styles outrank Tailwind's layered utilities. -->
        <div class="flex flex-col gap-4">
          <p class="mat-font-title-sm m-0 name">{{ product().name }}</p>

          <div class="flex flex-wrap gap-2" role="group" aria-label="Quick changes">
            @for (step of quickDeltas; track step) {
              <button
                mat-stroked-button
                type="button"
                class="quick"
                [disabled]="submitting()"
                (click)="bump(step)"
              >
                {{ step > 0 ? '+' + step : '−' + -step }}
              </button>
            }
          </div>

          <mat-form-field appearance="outline" subscriptSizing="dynamic">
            <mat-label>Change by</mat-label>
            <input
              matInput
              type="number"
              step="1"
              formControlName="delta"
              cdkFocusInitial
              placeholder="e.g. 20 or -3"
              autocomplete="off"
            />
            <mat-hint>Positive adds units, negative removes them.</mat-hint>
            @if (validationError()) {
              <mat-error>{{ validationError() }}</mat-error>
            }
          </mat-form-field>

          <div class="preview flex items-center justify-between px-4 py-3" aria-live="polite">
            <span class="mat-font-body-md"
              >Current: <strong>{{ product().stock }}</strong></span
            >
            <mat-icon aria-hidden="true">arrow_forward</mat-icon>
            <span class="mat-font-body-md" [class.negative]="newStock() < 0"
              >New: <strong>{{ newStock() }}</strong></span
            >
          </div>

          @if (serverError(); as error) {
            <div class="error-box flex items-start gap-2 px-3 py-2" role="alert">
              <mat-icon class="shrink-0">error</mat-icon>
              <span class="mat-font-body-md">{{ error }}</span>
            </div>
          }
        </div>
      </mat-dialog-content>

      <mat-dialog-actions align="end">
        <button mat-button type="button" [disabled]="submitting()" (click)="close()">Cancel</button>
        <button mat-flat-button type="submit" [disabled]="!canSave()">
          @if (submitting()) {
            <mat-spinner diameter="18" class="inline-spinner" />
            Saving…
          } @else {
            Apply change
          }
        </button>
      </mat-dialog-actions>
    </form>
  `,
  styles: `
    mat-dialog-content {
      width: min(26rem, calc(100vw - 4rem));
      padding-top: var(--app-space-2);
    }
    .name {
      overflow-wrap: anywhere;
    }
    .quick {
      min-width: 4rem;
    }
    .preview {
      border-radius: var(--app-radius-sm);
      background: var(--mat-sys-surface-container);
      color: var(--app-color-on-surface);
    }
    .negative {
      color: var(--app-color-error);
    }
    .error-box {
      border-radius: var(--app-radius-sm);
      background: var(--mat-sys-error-container);
      color: var(--mat-sys-on-error-container);
    }
    .inline-spinner {
      display: inline-block;
      margin-right: var(--app-space-2);
      vertical-align: middle;
    }
  `,
})
export class StockDialog {
  private readonly api = inject(ProductsApi);
  private readonly store = inject(AdminProductsStore);
  private readonly dialogRef = inject<MatDialogRef<StockDialog, Product>>(MatDialogRef);

  protected readonly quickDeltas = QUICK_DELTAS;
  protected readonly product = signal(inject<StockDialogData>(MAT_DIALOG_DATA).product);
  /** The rule lives on the control too, so mat-error shows it on the field. */
  protected readonly deltaControl = new FormControl<number | null>(null, {
    validators: (control) =>
      stockDeltaError(this.product().stock, control.value as number | null)
        ? { delta: true }
        : null,
  });
  protected readonly form = new FormGroup({ delta: this.deltaControl });
  private readonly delta = toSignal(this.deltaControl.valueChanges, { initialValue: null });

  protected readonly submitting = signal(false);
  protected readonly serverError = signal<string | null>(null);
  protected readonly newStock = computed(() => stockAfter(this.product().stock, this.delta()));
  protected readonly validationError = computed(() =>
    stockDeltaError(this.product().stock, this.delta()),
  );
  protected readonly canSave = computed(() => !this.submitting() && !this.validationError());

  protected bump(step: number): void {
    this.deltaControl.setValue((this.deltaControl.value ?? 0) + step);
    this.deltaControl.markAsTouched();
    this.serverError.set(null);
  }

  protected close(): void {
    this.dialogRef.close();
  }

  protected async save(): Promise<void> {
    this.deltaControl.markAsTouched();
    const delta = this.deltaControl.value;
    if (!this.canSave() || delta === null) return;
    this.submitting.set(true);
    this.serverError.set(null);
    try {
      const updated = await firstValueFrom(this.api.adjustStock(this.product().id, delta));
      this.dialogRef.close(updated);
    } catch (error) {
      await this.handleError(toApiError(error));
    } finally {
      this.submitting.set(false);
    }
  }

  /**
   * 409 means stock changed since the table loaded (someone bought units meanwhile, C6).
   * Show the real number, refresh the product here and in the table, and let the admin retry.
   */
  private async handleError(error: ApiError): Promise<void> {
    if (error.code !== ApiErrorCode.STOCK_BELOW_ZERO) {
      this.serverError.set(validationFieldErrors(error)['delta'] ?? error.message);
      return;
    }
    const current = detailNumber(error, 'currentStock');
    this.serverError.set(
      current === undefined
        ? `${error.message}.`
        : `Only ${current} in stock now, so this change would go below 0. The numbers above are updated.`,
    );
    if (current !== undefined) {
      this.setProduct({ ...this.product(), stock: current });
    }
    try {
      const fresh = await firstValueFrom(this.api.get(this.product().id));
      this.setProduct(fresh);
      this.store.upsert(fresh);
    } catch {
      // The message above already has the current number; the table refreshes on the next load.
    }
  }

  /** The delta rule depends on the current stock, so re-check the field when it changes. */
  private setProduct(product: Product): void {
    this.product.set(product);
    this.deltaControl.updateValueAndValidity({ emitEvent: false });
  }
}
