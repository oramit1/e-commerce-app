import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';

/** Friendly message plus an action projected by the parent (e.g. "Browse products"). */
@Component({
  selector: 'app-empty-state',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatIconModule],
  template: `
    <div class="flex flex-col items-center gap-3 px-6 py-12 text-center">
      <div class="state-icon flex items-center justify-center">
        <mat-icon>{{ icon() }}</mat-icon>
      </div>
      <h2 class="mat-font-title-lg m-0">{{ title() }}</h2>
      @if (message()) {
        <p class="mat-font-body-md muted m-0 max-w-sm">{{ message() }}</p>
      }
      <div class="mt-2"><ng-content /></div>
    </div>
  `,
  styles: `
    .state-icon {
      width: 4rem;
      height: 4rem;
      border-radius: var(--app-radius-full);
      background: var(--mat-sys-secondary-container);
      color: var(--mat-sys-on-secondary-container);
    }
    .muted {
      color: var(--app-color-on-surface-muted);
    }
  `,
})
export class EmptyState {
  readonly icon = input('inventory_2');
  readonly title = input.required<string>();
  readonly message = input<string>();
}
