import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { ActivatedRoute, Router } from '@angular/router';
import { toApiError } from '../../core/api/api-error';
import { AuthService } from '../../core/auth/auth.service';

const DEFAULT_RETURN_URL = '/catalog';

/** Only same-app paths: "/orders" yes, "//evil.com" or "https://..." no (open-redirect guard). */
export function safeReturnUrl(value: string | null): string {
  return value && value.startsWith('/') && !value.startsWith('//') && !value.startsWith('/login')
    ? value
    : DEFAULT_RETURN_URL;
}

@Component({
  selector: 'app-login-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    MatButtonModule,
    MatCardModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatProgressSpinnerModule,
  ],
  template: `
    <div class="flex justify-center py-8 sm:py-16">
      <mat-card appearance="outlined" class="login-card w-full max-w-md">
        <form
          class="flex flex-col gap-5 p-6 sm:p-8"
          [formGroup]="form"
          (ngSubmit)="submit()"
          novalidate
        >
          <div class="flex flex-col items-center gap-3 text-center">
            <div class="logo flex items-center justify-center">
              <mat-icon>inventory_2</mat-icon>
            </div>
            <h1 class="mat-font-headline-sm m-0">Welcome to Stockwise</h1>
            <p class="mat-font-body-md muted m-0">Sign in with your email to start shopping.</p>
          </div>

          <mat-form-field appearance="outline" subscriptSizing="dynamic">
            <mat-label>Email</mat-label>
            <mat-icon matPrefix>mail</mat-icon>
            <input matInput type="email" formControlName="email" autocomplete="email" required />
            @if (form.controls.email.hasError('required')) {
              <mat-error>Enter your email address.</mat-error>
            } @else if (form.controls.email.hasError('email')) {
              <mat-error>That doesn't look like a valid email.</mat-error>
            }
          </mat-form-field>

          @if (error(); as message) {
            <p
              class="error-box mat-font-body-md m-0 flex items-center gap-2 px-3 py-2"
              role="alert"
            >
              <mat-icon>error</mat-icon>{{ message }}
            </p>
          }

          <button mat-flat-button type="submit" class="submit" [disabled]="submitting()">
            @if (submitting()) {
              <mat-spinner diameter="20" class="inline-spinner" />
              Signing in…
            } @else {
              Continue
            }
          </button>
          <p class="mat-font-body-sm muted m-0 text-center">
            No password needed. New emails get a customer account.
          </p>
        </form>
      </mat-card>
    </div>
  `,
  styles: `
    .login-card {
      border-radius: var(--app-radius-lg);
    }
    .logo {
      width: 3.5rem;
      height: 3.5rem;
      border-radius: var(--app-radius-md);
      background: var(--mat-sys-primary-container);
      color: var(--mat-sys-on-primary-container);
    }
    .muted {
      color: var(--app-color-on-surface-muted);
    }
    .error-box {
      border-radius: var(--app-radius-sm);
      background: var(--mat-sys-error-container);
      color: var(--mat-sys-on-error-container);
    }
    .submit {
      height: 3rem;
    }
    .inline-spinner {
      display: inline-block;
      margin-right: var(--app-space-2);
      vertical-align: middle;
    }
  `,
})
export class LoginPage {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  protected readonly form = new FormGroup({
    email: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.email],
    }),
  });
  protected readonly submitting = signal(false);
  protected readonly error = signal<string | null>(null);

  protected async submit(): Promise<void> {
    this.form.markAllAsTouched();
    if (this.form.invalid || this.submitting()) {
      return;
    }
    this.submitting.set(true);
    this.error.set(null);
    try {
      await this.auth.login(this.form.controls.email.value.trim());
      await this.router.navigateByUrl(
        safeReturnUrl(this.route.snapshot.queryParamMap.get('returnUrl')),
      );
    } catch (error) {
      this.error.set(toApiError(error).message);
    } finally {
      this.submitting.set(false);
    }
  }
}
