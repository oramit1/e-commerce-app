import type { Routes } from '@angular/router';
import { AdminShell } from './admin-shell';

/** Lazy-loaded under /admin; the parent route applies authGuard + adminGuard. */
export const ADMIN_ROUTES: Routes = [
  {
    path: '',
    component: AdminShell,
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'products' },
      {
        path: 'products',
        title: 'Products · Admin · Stockwise',
        loadComponent: () =>
          import('./products/admin-products-page').then((m) => m.AdminProductsPage),
      },
      {
        path: 'orders',
        title: 'Orders · Admin · Stockwise',
        loadComponent: () => import('./orders/admin-orders-page').then((m) => m.AdminOrdersPage),
      },
    ],
  },
];
