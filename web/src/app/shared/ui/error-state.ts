import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';

@Component({
  selector: 'app-error-state',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatButtonModule, MatIconModule],
  template: `
    <div class="flex flex-col items-center gap-3 px-6 py-12 text-center" role="alert">
      <div class="state-icon flex items-center justify-center">
        <mat-icon>cloud_off</mat-icon>
      </div>
      <h2 class="mat-font-title-lg m-0">{{ title() }}</h2>
      <p class="mat-font-body-md muted m-0 max-w-sm">{{ message() }}</p>
      <button mat-flat-button type="button" class="mt-2" (click)="retry.emit()">
        <mat-icon>refresh</mat-icon>
        Retry
      </button>
    </div>
  `,
  styles: `
    .state-icon {
      width: 4rem;
      height: 4rem;
      border-radius: var(--app-radius-full);
      background: var(--mat-sys-error-container);
      color: var(--mat-sys-on-error-container);
    }
    .muted {
      color: var(--app-color-on-surface-muted);
    }
  `,
})
export class ErrorState {
  readonly title = input("Couldn't load this");
  readonly message = input.required<string>();
  readonly retry = output<void>();
}
