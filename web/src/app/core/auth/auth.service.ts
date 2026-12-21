import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../environments/environment';
import type { AuthUser, TokenResponse } from '../api/api.models';
import { SafeStorage } from '../storage/safe-storage';

const TOKEN_KEY = 'stockwise.token';
const UNAUTHORIZED_STATUS = 401;

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  private readonly storage = inject(SafeStorage);

  private readonly tokenValue = signal<string | null>(this.storage.get(TOKEN_KEY));
  private readonly currentUser = signal<AuthUser | null>(null);

  readonly user = this.currentUser.asReadonly();
  readonly isLoggedIn = computed(() => this.currentUser() !== null);
  readonly isAdmin = computed(() => this.currentUser()?.role === 'ADMIN');

  token(): string | null {
    return this.tokenValue();
  }

  /** On startup: turn a stored token back into a user. A 401 clears it (via the interceptor). */
  async restoreSession(): Promise<void> {
    if (!this.tokenValue()) {
      return;
    }
    try {
      this.currentUser.set(await this.fetchMe());
    } catch (error) {
      if (error instanceof HttpErrorResponse && error.status === UNAUTHORIZED_STATUS) {
        this.clearSession();
      }
      // Network errors: keep the token; the guard sends the user to /login to try again.
    }
  }

  async login(email: string): Promise<AuthUser> {
    const { token } = await firstValueFrom(
      this.http.post<TokenResponse>(`${environment.apiUrl}/auth/login`, { email }),
    );
    this.setToken(token);
    const user = await this.fetchMe();
    this.currentUser.set(user);
    return user;
  }

  logout(): void {
    this.clearSession();
    void this.router.navigate(['/login']);
  }

  clearSession(): void {
    this.storage.remove(TOKEN_KEY);
    this.tokenValue.set(null);
    this.currentUser.set(null);
  }

  private setToken(token: string): void {
    this.storage.set(TOKEN_KEY, token);
    this.tokenValue.set(token);
  }

  private fetchMe(): Promise<AuthUser> {
    return firstValueFrom(this.http.get<AuthUser>(`${environment.apiUrl}/auth/me`));
  }
}
