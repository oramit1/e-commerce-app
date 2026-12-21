import { Location } from '@angular/common';
import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../environments/environment';
import { authInterceptor } from './auth.interceptor';
import { AuthService } from './auth.service';

describe('authInterceptor', () => {
  let http: HttpClient;
  let controller: HttpTestingController;
  let router: Router;
  let auth: AuthService;

  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem('stockwise.token', 'jwt-123');
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
      ],
    });
    http = TestBed.inject(HttpClient);
    controller = TestBed.inject(HttpTestingController);
    router = TestBed.inject(Router);
    auth = TestBed.inject(AuthService);
  });

  afterEach(() => {
    controller.verify();
  });

  it('adds the bearer token to API calls', async () => {
    const done = firstValueFrom(http.get(`${environment.apiUrl}/products`));
    const req = controller.expectOne(`${environment.apiUrl}/products`);
    expect(req.request.headers.get('Authorization')).toBe('Bearer jwt-123');
    req.flush({ data: [], nextCursor: null });
    await done;
  });

  it('does not send the token to other origins', async () => {
    const done = firstValueFrom(http.get('https://fonts.example.com/x'));
    const req = controller.expectOne('https://fonts.example.com/x');
    expect(req.request.headers.has('Authorization')).toBe(false);
    req.flush({});
    await done;
  });

  it('on 401 clears the token and redirects to /login with the current URL as returnUrl', async () => {
    vi.spyOn(TestBed.inject(Location), 'path').mockReturnValue('/orders?x=1');
    const navigate = vi.spyOn(router, 'navigate').mockResolvedValue(true);

    const result = firstValueFrom(http.get(`${environment.apiUrl}/orders`)).catch(
      (e: unknown) => e,
    );
    controller
      .expectOne(`${environment.apiUrl}/orders`)
      .flush(
        { code: 'UNAUTHORIZED', message: 'expired' },
        { status: 401, statusText: 'Unauthorized' },
      );

    expect(await result).toMatchObject({ status: 401 });
    expect(auth.token()).toBeNull();
    expect(localStorage.getItem('stockwise.token')).toBeNull();
    expect(navigate).toHaveBeenCalledWith(['/login'], {
      queryParams: { returnUrl: '/orders?x=1' },
    });
  });

  it('does not redirect when already on the login page', async () => {
    vi.spyOn(TestBed.inject(Location), 'path').mockReturnValue('/login');
    const navigate = vi.spyOn(router, 'navigate').mockResolvedValue(true);

    const result = firstValueFrom(http.get(`${environment.apiUrl}/auth/me`)).catch(
      (e: unknown) => e,
    );
    controller
      .expectOne(`${environment.apiUrl}/auth/me`)
      .flush({ code: 'UNAUTHORIZED', message: 'x' }, { status: 401, statusText: 'Unauthorized' });
    await result;

    expect(navigate).not.toHaveBeenCalled();
  });

  it('leaves the session alone on other errors', async () => {
    const result = firstValueFrom(http.get(`${environment.apiUrl}/orders`)).catch(
      (e: unknown) => e,
    );
    controller
      .expectOne(`${environment.apiUrl}/orders`)
      .flush({ code: 'INTERNAL_ERROR', message: 'x' }, { status: 500, statusText: 'Error' });
    await result;
    expect(auth.token()).toBe('jwt-123');
  });
});
