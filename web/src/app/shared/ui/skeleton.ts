import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

/** Placeholder shapes while data loads, so the layout doesn't jump (never a lone spinner). */
@Component({
  selector: 'app-skeleton',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (variant() === 'card') {
      <div
        class="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"
        aria-hidden="true"
      >
        @for (i of items(); track i) {
          <div class="skeleton-card flex flex-col gap-3 p-4">
            <div class="skeleton-block h-5 w-3/4"></div>
            <div class="skeleton-block h-4 w-full"></div>
            <div class="skeleton-block h-4 w-2/3"></div>
            <div class="mt-4 flex items-center justify-between">
              <div class="skeleton-block h-6 w-20"></div>
              <div class="skeleton-block h-9 w-28"></div>
            </div>
          </div>
        }
      </div>
    } @else {
      <div class="flex flex-col gap-3" aria-hidden="true">
        @for (i of items(); track i) {
          <div class="skeleton-card flex items-center gap-4 p-4">
            <div class="skeleton-block h-5 w-28"></div>
            <div class="skeleton-block h-5 flex-1"></div>
            <div class="skeleton-block h-5 w-20"></div>
          </div>
        }
      </div>
    }
    <span class="sr-only" role="status">Loading…</span>
  `,
  styles: `
    .skeleton-card {
      border-radius: var(--app-radius-card);
      background: var(--mat-sys-surface-container-lowest);
      border: 1px solid var(--app-color-outline);
    }
    .skeleton-block {
      border-radius: var(--app-radius-sm);
      background: var(--mat-sys-surface-container-high);
      animation: skeleton-pulse 1.4s ease-in-out infinite;
    }
    @keyframes skeleton-pulse {
      50% {
        opacity: 0.5;
      }
    }
    @media (prefers-reduced-motion: reduce) {
      .skeleton-block {
        animation: none;
      }
    }
  `,
})
export class Skeleton {
  readonly variant = input<'card' | 'row'>('card');
  readonly count = input(8);
  protected readonly items = computed(() => Array.from({ length: this.count() }, (_, i) => i));
}
