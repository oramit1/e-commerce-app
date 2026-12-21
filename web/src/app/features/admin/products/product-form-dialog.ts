import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import {
  FormControl,
  FormGroup,
  ReactiveFormsModule,
  Validators,
  type AbstractControl,
  type ValidationErrors,
} from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { firstValueFrom } from 'rxjs';
import type { Product } from '../../../core/api/api.models';
import { toApiError, validationFieldErrors, type ApiError } from '../../../core/api/api-error';
import { ProductsApi } from '../../../core/api/products.api';
import { centsToShekelsInput, parseShekelsToCents } from '../../../shared/money-input';
import {
  API_FIELD_TO_CONTROL,
  PRODUCT_DESCRIPTION_MAX_LENGTH,
  PRODUCT_MAX_PRICE_CENTS,
  PRODUCT_MAX_STOCK,
  PRODUCT_NAME_MAX_LENGTH,
  productChanges,
  type ProductFormValues,
} from './product-form';

export interface ProductFormDialogData {
  /** Absent → create a new product. */
  product?: Product;
}

const notBlank = (control: AbstractControl<string>): ValidationErrors | null =>
  control.value.trim() ? null : { required: true };

const shekelAmount = (control: AbstractControl<string>): ValidationErrors | null => {
  if (!control.value.trim()) return { required: true };
  const cents = parseShekelsToCents(control.value);
  if (cents === null) return { price: true };
  return cents > PRODUCT_MAX_PRICE_CENTS ? { priceMax: true } : null;
};

/** Create or edit a product. Closes with the saved product. */
@Component({
  selector: 'app-product-form-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    MatButtonModule,
    MatDialogModule,
    MatFormFieldModule,
    MatInputModule,
    MatProgressSpinnerModule,
  ],
  template: `
    <h2 mat-dialog-title>{{ isEdit ? 'Edit product' : 'New product' }}</h2>
    <form [formGroup]="form" (ngSubmit)="save()" novalidate>
      <mat-dialog-content>
        <!-- Inner wrapper: Material's dialog-content styles outrank Tailwind's layered utilities. -->
        <div class="flex flex-col gap-1">
          <mat-form-field appearance="outline">
            <mat-label>Name</mat-label>
            <input
              matInput
              formControlName="name"
              required
              [maxlength]="nameMax"
              autocomplete="off"
            />
            @if (form.controls.name.invalid) {
              <mat-error>{{ errorFor('name') }}</mat-error>
            }
          </mat-form-field>

          <mat-form-field appearance="outline">
            <mat-label>Description (optional)</mat-label>
            <textarea
              matInput
              formControlName="description"
              rows="3"
              [maxlength]="descriptionMax"
            ></textarea>
            <mat-hint align="end"
              >{{ form.controls.description.value.length }} / {{ descriptionMax }}</mat-hint
            >
            @if (form.controls.description.invalid) {
              <mat-error>{{ errorFor('description') }}</mat-error>
            }
          </mat-form-field>

          <div class="grid grid-cols-1 gap-x-4 sm:grid-cols-2">
            <mat-form-field appearance="outline">
              <mat-label>Price</mat-label>
              <input
                matInput
                formControlName="price"
                required
                inputmode="decimal"
                autocomplete="off"
              />
              <span matTextSuffix>₪</span>
              @if (form.controls.price.invalid) {
                <mat-error>{{ errorFor('price') }}</mat-error>
              }
            </mat-form-field>

            @if (!isEdit) {
              <mat-form-field appearance="outline">
                <mat-label>Initial stock</mat-label>
                <input matInput type="number" formControlName="stock" min="0" step="1" />
                @if (form.controls.stock.invalid) {
                  <mat-error>{{ errorFor('stock') }}</mat-error>
                }
              </mat-form-field>
            }
          </div>

          @if (isEdit) {
            <p class="mat-font-body-sm muted m-0">
              Stock changes go through "Adjust stock", so no sale is ever lost.
            </p>
          }
          @if (saveError(); as error) {
            <p class="mat-font-body-md error-box m-0 mt-2 px-3 py-2" role="alert">
              {{ error.message }}
            </p>
          }
        </div>
      </mat-dialog-content>

      <mat-dialog-actions align="end">
        <button mat-button type="button" mat-dialog-close [disabled]="submitting()">Cancel</button>
        <button mat-flat-button type="submit" [disabled]="!canSave()">
          @if (submitting()) {
            <mat-spinner diameter="18" class="inline-spinner" />
            Saving…
          } @else {
            {{ isEdit ? 'Save changes' : 'Create product' }}
          }
        </button>
      </mat-dialog-actions>
    </form>
  `,
  styles: `
    mat-dialog-content {
      width: min(32rem, calc(100vw - 4rem));
      padding-top: var(--app-space-2);
    }
    .muted {
      color: var(--app-color-on-surface-muted);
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
export class ProductFormDialog {
  private readonly api = inject(ProductsApi);
  private readonly dialogRef = inject<MatDialogRef<ProductFormDialog, Product>>(MatDialogRef);
  private readonly original = inject<ProductFormDialogData>(MAT_DIALOG_DATA).product;

  protected readonly isEdit = this.original !== undefined;
  protected readonly nameMax = PRODUCT_NAME_MAX_LENGTH;
  protected readonly descriptionMax = PRODUCT_DESCRIPTION_MAX_LENGTH;

  protected readonly form = new FormGroup({
    name: new FormControl(this.original?.name ?? '', {
      nonNullable: true,
      validators: [notBlank, Validators.maxLength(PRODUCT_NAME_MAX_LENGTH)],
    }),
    description: new FormControl(this.original?.description ?? '', {
      nonNullable: true,
      validators: [Validators.maxLength(PRODUCT_DESCRIPTION_MAX_LENGTH)],
    }),
    price: new FormControl(this.original ? centsToShekelsInput(this.original.priceCents) : '', {
      nonNullable: true,
      validators: [shekelAmount],
    }),
    stock: new FormControl<number | null>(this.isEdit ? 0 : null, {
      validators: [
        Validators.required,
        Validators.min(0),
        Validators.max(PRODUCT_MAX_STOCK),
        Validators.pattern(/^\d+$/),
      ],
    }),
  });

  protected readonly submitting = signal(false);
  protected readonly saveError = signal<ApiError | null>(null);
  private readonly formState = toSignal(this.form.valueChanges, { initialValue: null });
  private readonly formStatus = toSignal(this.form.statusChanges, {
    initialValue: this.form.status,
  });

  /** M2: editing with no changes keeps Save disabled, so an empty PATCH is never sent. */
  protected readonly canSave = computed(() => {
    this.formState();
    if (this.submitting() || this.formStatus() !== 'VALID') return false;
    return !this.original || Object.keys(productChanges(this.original, this.values())).length > 0;
  });

  protected errorFor(name: keyof typeof this.form.controls): string {
    const errors = this.form.controls[name].errors ?? {};
    if (typeof errors['server'] === 'string') return errors['server'];
    if (errors['required']) return 'Required';
    if (errors['maxlength']) return `At most ${errors['maxlength'].requiredLength} characters`;
    if (errors['price']) return 'Enter an amount like 49.90';
    if (errors['priceMax']) return 'At most 100,000 ₪';
    if (errors['min'] || errors['pattern']) return 'Whole number, 0 or more';
    if (errors['max']) return 'At most 1,000,000';
    return 'Invalid value';
  }

  protected async save(): Promise<void> {
    if (!this.canSave()) return;
    this.submitting.set(true);
    this.saveError.set(null);
    try {
      const saved = await firstValueFrom(this.request());
      this.dialogRef.close(saved);
    } catch (error) {
      this.showError(toApiError(error));
    } finally {
      this.submitting.set(false);
    }
  }

  private request() {
    const values = this.values();
    if (this.original) {
      return this.api.update(this.original.id, productChanges(this.original, values));
    }
    const description = values.description.trim();
    return this.api.create({
      name: values.name.trim(),
      ...(description && { description }),
      priceCents: values.priceCents,
      stock: this.form.controls.stock.value ?? 0,
    });
  }

  private values(): ProductFormValues {
    const { name, description, price } = this.form.getRawValue();
    return { name, description, priceCents: parseShekelsToCents(price) ?? 0 };
  }

  /** API validation messages go on the matching field; anything else shows above the buttons. */
  private showError(error: ApiError): void {
    const fieldErrors = Object.entries(validationFieldErrors(error));
    let shownOnField = false;
    for (const [field, message] of fieldErrors) {
      const controlName = API_FIELD_TO_CONTROL[field];
      const control = controlName ? this.form.get(controlName) : null;
      if (control) {
        control.setErrors({ server: message });
        control.markAsTouched();
        shownOnField = true;
      }
    }
    if (!shownOnField) {
      this.saveError.set(error);
    }
  }
}
