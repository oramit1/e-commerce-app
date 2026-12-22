import { Location } from '@angular/common';
import { HttpErrorResponse, type HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, throwError } from 'rxjs';
import { environment } from '../../../environments/environment';
import { AuthService } from './auth.service';

const UNAUTHORIZED_STATUS = 401;
const LOGIN_PATH = '/login';

/** Adds the JWT to API calls; on 401 clears the session and sends the user to log in (U3). */
export const authInterceptor: HttpInterceptorFn = (request, next) => {
  const auth = inject(AuthService);
  const router = inject(Router);
  const location = inject(Location);

  const isApiCall = request.url.startsWith(environment.apiUrl);
  const token = auth.token();
  const authorized =
    isApiCall && token
      ? request.clone({ setHeaders: { Authorization: `Bearer ${token}` } })
      : request;

  return next(authorized).pipe(
    catchError((error: unknown) => {
      if (isApiCall && error instanceof HttpErrorResponse && error.status === UNAUTHORIZED_STATUS) {
        handleUnauthorized(auth, router, location);
      }
      return throwError(() => error);
    }),
  );
};

/**
 * What a 401 from the API means everywhere: clear the session and send the user to log in, coming
 * back to where they were. Also used by calls that bypass HttpClient (the chat stream's fetch).
 */
export function handleUnauthorized(auth: AuthService, router: Router, location: Location): void {
  auth.clearSession();
  // During startup the router has no URL yet; the browser location does.
  const currentUrl = router.url !== '/' ? router.url : location.path() || '/';
  if (!currentUrl.startsWith(LOGIN_PATH)) {
    void router.navigate([LOGIN_PATH], { queryParams: { returnUrl: currentUrl } });
  }
}
