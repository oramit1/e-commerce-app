import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { App, APP_NAME } from './app';

describe('App', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [provideRouter([])],
    }).compileComponents();
  });

  it('renders the toolbar with the app name', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const toolbar: HTMLElement | null = fixture.nativeElement.querySelector('mat-toolbar');
    expect(toolbar?.textContent).toContain(APP_NAME);
  });
});
