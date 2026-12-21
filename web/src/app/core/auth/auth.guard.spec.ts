import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MatSnackBar } from '@angular/material/snack-bar';
import {
  Router,
  provideRouter,
  type ActivatedRouteSnapshot,
  type RouterStateSnapshot,
  type UrlTree,
} from '@angular/router';
import { adminGuard, customerOrdersGuard } from './auth.guard';
import { AuthService } from './auth.service';

describe('admin route guards', () => {
  const isAdmin = signal(false);
  const snackBar = { open: vi.fn() };

  beforeEach(() => {
    snackBar.open.mockReset();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: { isAdmin, isLoggedIn: signal(true) } },
        { provide: MatSnackBar, useValue: snackBar },
      ],
    });
  });

  const run = (guard: typeof adminGuard) =>
    TestBed.runInInjectionContext(() =>
      guard({} as ActivatedRouteSnapshot, { url: '/admin' } as RouterStateSnapshot),
    );
  const serialize = (result: unknown) => TestBed.inject(Router).serializeUrl(result as UrlTree);

  it('lets an admin into /admin', async () => {
    isAdmin.set(true);
    expect(await run(adminGuard)).toBe(true);
    expect(snackBar.open).not.toHaveBeenCalled();
  });

  it('redirects a customer to the catalog with an "Admins only" message', async () => {
    isAdmin.set(false);
    expect(serialize(await run(adminGuard))).toBe('/catalog');
    expect(snackBar.open).toHaveBeenCalledWith('Admins only', 'OK', expect.any(Object));
  });

  it('sends an admin from /orders to the admin orders screen', () => {
    isAdmin.set(true);
    expect(serialize(run(customerOrdersGuard))).toBe('/admin/orders');
  });

  it('keeps customers on /orders', () => {
    isAdmin.set(false);
    expect(run(customerOrdersGuard)).toBe(true);
  });
});
