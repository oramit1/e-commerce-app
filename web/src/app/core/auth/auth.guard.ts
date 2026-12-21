import { Injector, inject } from '@angular/core';
import { Router, type CanActivateFn } from '@angular/router';
import { AuthService } from './auth.service';

const ADMIN_ONLY_MESSAGE = 'Admins only';
const SNACKBAR_MS = 4000;

/** Everything except /login needs a logged-in user; remember where they were going. */
export const authGuard: CanActivateFn = (_route, state) => {
  const auth = inject(AuthService);
  const router = inject(Router);
  return auth.isLoggedIn()
    ? true
    : router.createUrlTree(['/login'], { queryParams: { returnUrl: state.url } });
};

/** A logged-in user opening /login goes straight to the catalog. */
export const guestGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  return auth.isLoggedIn() ? router.createUrlTree(['/catalog']) : true;
};

/**
 * Hiding admin screens is convenience only: the API enforces roles on every call (A1).
 * Runs after authGuard, so the user is known here.
 */
export const adminGuard: CanActivateFn = async () => {
  if (inject(AuthService).isAdmin()) {
    return true;
  }
  const injector = inject(Injector);
  const redirect = inject(Router).createUrlTree(['/catalog']);
  // Loaded on demand: the snackbar is only needed on this rare path, so it stays out of the initial bundle.
  const { MatSnackBar } = await import('@angular/material/snack-bar');
  injector.get(MatSnackBar).open(ADMIN_ONLY_MESSAGE, 'OK', { duration: SNACKBAR_MS });
  return redirect;
};

/** Admins have their own orders screen; the customer one redirects them there. */
export const customerOrdersGuard: CanActivateFn = () =>
  inject(AuthService).isAdmin() ? inject(Router).createUrlTree(['/admin/orders']) : true;
