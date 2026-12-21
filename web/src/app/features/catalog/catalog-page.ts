import { ChangeDetectionStrategy, Component } from '@angular/core';

@Component({
  selector: 'app-catalog-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="flex flex-col gap-2">
      <h1 class="mat-font-headline-sm m-0">Catalog</h1>
      <p class="mat-font-body-md m-0 placeholder-text">Products will appear here.</p>
    </section>
  `,
  styles: `
    .placeholder-text {
      color: var(--app-color-on-surface-muted);
    }
  `,
})
export class CatalogPage {}
