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
        auth.clearSession();
        // During startup the router has no URL yet; the browser location does.
        const currentUrl = router.url !== '/' ? router.url : location.path() || '/';
        if (!currentUrl.startsWith(LOGIN_PATH)) {
          void router.navigate([LOGIN_PATH], { queryParams: { returnUrl: currentUrl } });
        }
      }
      return throwError(() => error);
    }),
  );
};
