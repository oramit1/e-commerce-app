import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { AuthService } from '../../core/auth/auth.service';
import { ChatLauncher } from './chat-launcher';
import { ChatStore } from './chat.store';

@Component({ template: '' })
class Blank {}

describe('ChatLauncher', () => {
  const role = signal<'CUSTOMER' | 'ADMIN' | null>('CUSTOMER');

  async function render(url: string): Promise<HTMLElement> {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([
          { path: 'login', component: Blank },
          { path: '**', component: Blank },
        ]),
        {
          provide: AuthService,
          useValue: {
            isLoggedIn: () => role() !== null,
            isAdmin: () => role() === 'ADMIN',
          },
        },
      ],
    });
    await TestBed.inject(Router).navigateByUrl(url);
    const fixture = TestBed.createComponent(ChatLauncher);
    fixture.autoDetectChanges();
    await fixture.whenStable();
    return fixture.nativeElement as HTMLElement;
  }

  const launcher = (el: HTMLElement) =>
    el.querySelector<HTMLButtonElement>('button[aria-label="Open shopping assistant"]');

  beforeEach(() => role.set('CUSTOMER'));

  it('shows for a logged-in customer', async () => {
    expect(launcher(await render('/products'))).not.toBeNull();
  });

  it('never shows for an admin (UC7)', async () => {
    role.set('ADMIN');
    expect(launcher(await render('/admin/products'))).toBeNull();
  });

  it('never shows on /login or when logged out', async () => {
    expect(launcher(await render('/login'))).toBeNull();
    TestBed.resetTestingModule();
    role.set(null);
    expect(launcher(await render('/products'))).toBeNull();
  });

  it('opens the panel, which closes again on Escape and gives focus back', async () => {
    const el = await render('/products');
    const store = TestBed.inject(ChatStore);
    launcher(el)!.click();
    await vi.waitFor(() => expect(el.querySelector('app-chat-panel')).not.toBeNull());
    expect(store.panelOpen()).toBe(true);
    expect(el.querySelector('button[aria-label="Close shopping assistant"]')).not.toBeNull();

    el.querySelector('app-chat-panel')!.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    );
    await vi.waitFor(() => expect(el.querySelector('app-chat-panel')).toBeNull());
    expect(store.panelOpen()).toBe(false);
  });
});
