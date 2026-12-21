import { ChangeDetectionStrategy, Component } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { MatTabsModule } from '@angular/material/tabs';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';

interface AdminTab {
  path: string;
  label: string;
  icon: string;
}

const TABS: readonly AdminTab[] = [
  { path: 'products', label: 'Products', icon: 'inventory_2' },
  { path: 'orders', label: 'Orders', icon: 'receipt_long' },
];

/** Frame for the admin screens: title plus Products / Orders tabs, each a child route. */
@Component({
  selector: 'app-admin-shell',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatIconModule, MatTabsModule, RouterLink, RouterLinkActive, RouterOutlet],
  template: `
    <section class="flex flex-col gap-6">
      <header class="flex flex-col gap-1">
        <h1 class="mat-font-headline-md m-0">Admin</h1>
        <p class="mat-font-body-lg muted m-0">Manage products and stock, and see every order.</p>
      </header>

      <nav mat-tab-nav-bar [tabPanel]="panel" class="admin-tabs" aria-label="Admin sections">
        @for (tab of tabs; track tab.path) {
          <a
            mat-tab-link
            [routerLink]="tab.path"
            routerLinkActive
            #active="routerLinkActive"
            [active]="active.isActive"
          >
            <mat-icon class="tab-icon">{{ tab.icon }}</mat-icon>
            {{ tab.label }}
          </a>
        }
      </nav>

      <mat-tab-nav-panel #panel>
        <router-outlet />
      </mat-tab-nav-panel>
    </section>
  `,
  styles: `
    .muted {
      color: var(--app-color-on-surface-muted);
    }
    .admin-tabs {
      border-bottom: 1px solid var(--app-color-outline);
    }
    .tab-icon {
      margin-right: var(--app-space-2);
    }
  `,
})
export class AdminShell {
  protected readonly tabs = TABS;
}
