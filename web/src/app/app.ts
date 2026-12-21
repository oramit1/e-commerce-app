import { ChangeDetectionStrategy, Component, computed, effect, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { BreakpointObserver } from '@angular/cdk/layout';
import { MatBadgeModule } from '@angular/material/badge';
import { MatButtonModule } from '@angular/material/button';
import { MatDividerModule } from '@angular/material/divider';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { MatSidenavModule } from '@angular/material/sidenav';
import { MatToolbarModule } from '@angular/material/toolbar';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { filter, map } from 'rxjs';
import { AuthService } from './core/auth/auth.service';
import { CartDrawer } from './features/cart/cart-drawer';
import { CartService } from './features/cart/cart.service';
import { ChatLauncher } from './features/chat/chat-launcher';
import { ChatStore } from './features/chat/chat.store';

export const APP_NAME = 'Stockwise';

/** Material's toolbar is 56px tall below 600px wide and 64px above. */
const NARROW_TOOLBAR_QUERY = '(max-width: 599.98px)';

@Component({
  selector: 'app-root',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterOutlet,
    RouterLink,
    RouterLinkActive,
    MatBadgeModule,
    MatButtonModule,
    MatDividerModule,
    MatIconModule,
    MatMenuModule,
    MatSidenavModule,
    MatToolbarModule,
    CartDrawer,
    ChatLauncher,
  ],
  templateUrl: './app.html',
  styleUrl: './app.scss',
})
export class App {
  protected readonly appName = APP_NAME;
  protected readonly auth = inject(AuthService);
  protected readonly cart = inject(CartService);
  private readonly chat = inject(ChatStore);
  private readonly router = inject(Router);

  /** The cart drawer is fixed in the viewport, just below the sticky toolbar. */
  protected readonly toolbarHeight = toSignal(
    inject(BreakpointObserver)
      .observe(NARROW_TOOLBAR_QUERY)
      .pipe(map((state) => (state.matches ? 56 : 64))),
    { initialValue: 64 },
  );

  private readonly url = toSignal(
    this.router.events.pipe(
      filter((event) => event instanceof NavigationEnd),
      map((event) => event.urlAfterRedirects),
    ),
    { initialValue: this.router.url },
  );

  /** Everything but the logo is hidden on the login page. */
  protected readonly showNav = computed(
    () => this.auth.isLoggedIn() && !this.url().startsWith('/login'),
  );
  protected readonly canShop = computed(() => this.showNav() && !this.auth.isAdmin());

  constructor() {
    // Each user gets their own saved cart; logging out empties the in-memory one.
    effect(() => this.cart.useUser(this.auth.user()?.id ?? null));
    // Same for the chat. A 401 only drops the user (the history stays for the next login);
    // logging out on purpose deletes it, so it never outlives the session.
    effect(() => this.chat.useUser(this.auth.user()?.id ?? null));
  }

  protected logout(): void {
    this.cart.drawerOpen.set(false);
    const userId = this.auth.user()?.id;
    if (userId) this.chat.forgetUser(userId);
    this.auth.logout();
  }
}
