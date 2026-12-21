import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  effect,
  inject,
  viewChild,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { NavigationEnd, Router } from '@angular/router';
import { filter, map } from 'rxjs';
import { AuthService } from '../../core/auth/auth.service';
import { ChatPanel } from './chat-panel';
import { ChatStore } from './chat.store';

/**
 * Floating button that opens the assistant. Customers only: never for admins, never on /login
 * (UC7). The panel is deferred, so the chat code loads the first time it is opened.
 */
@Component({
  selector: 'app-chat-launcher',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatButtonModule, MatIconModule, ChatPanel],
  template: `
    @if (visible()) {
      @if (store.panelOpen()) {
        @defer (on immediate) {
          <app-chat-panel (closed)="close()" />
        }
      }
      <button
        #launcher
        mat-fab
        type="button"
        class="chat-launcher"
        [class.is-open]="store.panelOpen()"
        [attr.aria-label]="
          store.panelOpen() ? 'Close shopping assistant' : 'Open shopping assistant'
        "
        [attr.aria-expanded]="store.panelOpen()"
        (click)="toggle()"
      >
        <mat-icon>{{ store.panelOpen() ? 'close' : 'chat' }}</mat-icon>
      </button>
    }
  `,
  styles: `
    .chat-launcher {
      position: fixed;
      inset-block-end: var(--app-space-6);
      inset-inline-end: var(--app-space-6);
      z-index: 1000;
    }
    /* On phones the open panel is full screen and has its own close button. */
    @media (max-width: 639.98px) {
      .chat-launcher {
        inset-block-end: var(--app-space-4);
        inset-inline-end: var(--app-space-4);
      }
      .chat-launcher.is-open {
        display: none;
      }
    }
  `,
})
export class ChatLauncher {
  protected readonly store = inject(ChatStore);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly launcher = viewChild('launcher', { read: ElementRef<HTMLButtonElement> });

  private readonly url = toSignal(
    this.router.events.pipe(
      filter((event) => event instanceof NavigationEnd),
      map((event) => event.urlAfterRedirects),
    ),
    { initialValue: this.router.url },
  );

  protected readonly visible = computed(
    () => this.auth.isLoggedIn() && !this.auth.isAdmin() && !this.url().startsWith('/login'),
  );

  constructor() {
    effect(() => {
      if (!this.visible()) {
        this.store.panelOpen.set(false);
      }
    });
  }

  protected toggle(): void {
    if (this.store.panelOpen()) {
      this.close();
    } else {
      this.store.panelOpen.set(true);
    }
  }

  /** Focus goes back to the launcher when the panel closes (accessibility). */
  protected close(): void {
    this.store.panelOpen.set(false);
    queueMicrotask(() => this.launcher()?.nativeElement.focus());
  }
}
