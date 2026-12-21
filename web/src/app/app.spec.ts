import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { App, APP_NAME } from './app';

describe('App', () => {
  beforeEach(async () => {
    localStorage.clear();
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    }).compileComponents();
  });

  it('renders the toolbar with the app name and hides the nav when logged out', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const toolbar: HTMLElement | null = fixture.nativeElement.querySelector('mat-toolbar');
    expect(toolbar?.textContent).toContain(APP_NAME);
    expect(toolbar?.querySelector('nav')).toBeNull();
  });
});
