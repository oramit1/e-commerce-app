import { ChangeDetectionStrategy, Component } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';

@Component({
  selector: 'app-login-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatButtonModule, MatIconModule],
  template: `
    <section class="flex flex-col items-start gap-4">
      <h1 class="mat-font-headline-sm m-0">Sign in</h1>
      <p class="mat-font-body-md m-0 placeholder-text">The email login form arrives in F4.</p>
      <button mat-flat-button type="button" disabled>
        <mat-icon fontSet="material-symbols-outlined">login</mat-icon>
        Continue
      </button>
    </section>
  `,
  styles: `
    .placeholder-text {
      color: var(--app-color-on-surface-muted);
    }
  `,
})
export class LoginPage {}
