import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, inject } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { MatSnackBar } from '@angular/material/snack-bar';
import { provideRouter } from '@angular/router';
import { environment } from '../../../environments/environment';
import type { ProposalResponse } from '../../core/api/api.models';
import { formatMoney } from '../../shared/money.pipe';
import { ChatStore } from './chat.store';
import { ProposalCard, expiryHint } from './proposal-card';

const CONFIRM_URL = `${environment.apiUrl}/order-proposals/proposal-1/confirm`;
const CANCEL_URL = `${environment.apiUrl}/order-proposals/proposal-1/cancel`;
const TRY_AGAIN = 'Ask me for an updated proposal.';

function proposal(overrides: Partial<ProposalResponse> = {}): ProposalResponse {
  return {
    id: 'proposal-1',
    status: 'OPEN',
    expiresAt: new Date(Date.now() + 8.5 * 60_000).toISOString(),
    totalCents: 9980,
    totalFormatted: '₪99.80',
    items: [
      {
        productId: 'p-1',
        productName: 'Blue mug',
        quantity: 2,
        unitPriceCents: 4990,
        lineTotalCents: 9980,
        availableStock: 5,
      },
    ],
    warnings: [],
    ...overrides,
  };
}

/** Renders the card for the assistant message the way the panel does: straight from the store. */
@Component({
  imports: [ProposalCard],
  template: `
    @for (m of store.messages(); track m.id) {
      @if (m.proposal) {
        <app-proposal-card [messageId]="m.id" [proposal]="m.proposal" />
      }
    }
  `,
})
class Host {
  protected readonly store = inject(ChatStore);
}

describe('ProposalCard', () => {
  let fixture: ComponentFixture<Host>;
  let http: HttpTestingController;
  let snackOpen: ReturnType<typeof vi.fn>;

  async function render(data: ProposalResponse): Promise<void> {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: MatSnackBar, useValue: { open: (snackOpen = vi.fn()) } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    const store = TestBed.inject(ChatStore);
    store.useUser('user-1');
    // No /chat/stream here: ChatApi falls back to POST /chat, which the test answers.
    vi.stubGlobal('fetch', () => Promise.resolve(new Response(null, { status: 404 })));
    const sent = store.send('Order 2 blue mugs');
    await vi.waitFor(() =>
      http.expectOne(`${environment.apiUrl}/chat`).flush({ reply: 'Here you go', proposal: data }),
    );
    await sent;
    vi.unstubAllGlobals();
    fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
  }

  /** Lets the store's awaited HTTP call finish, then renders. */
  async function settle(): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve));
    await fixture.whenStable();
  }

  const el = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const button = (label: string): HTMLButtonElement =>
    [...el().querySelectorAll('button')].find((b) => b.textContent?.includes(label))!;

  async function confirmWith(status: number, body: object): Promise<void> {
    button('Confirm order').click();
    await fixture.whenStable();
    const req = http.expectOne(CONFIRM_URL);
    req.flush(body, { status, statusText: String(status) });
    await settle();
  }

  beforeEach(() => sessionStorage.clear());
  afterEach(() => http.verify());

  it('shows the items, the bold total and the expiry hint, built from the proposal data', async () => {
    await render(proposal({ warnings: ['Only 5 left of Blue mug'] }));
    const text = el().textContent!;
    expect(text).toContain('Blue mug');
    expect(text).toContain('Valid for 8 more minutes');
    expect(text).toContain('Only 5 left of Blue mug');
    expect(el().querySelector('tfoot .total')!.textContent).toContain('99.80');
  });

  for (const status of [200, 201]) {
    it(`treats ${status} as placed: link to My orders and a snackbar`, async () => {
      await render(proposal());
      await confirmWith(status, { id: 'order-1' });
      expect(el().textContent).toContain('Order placed');
      expect(el().querySelector('a[href="/orders"]')).not.toBeNull();
      expect(button('Confirm order')).toBeUndefined();
      expect(snackOpen).toHaveBeenCalledWith('Order placed', 'OK', expect.anything());
    });
  }

  it('disables both buttons while confirming, and a double click sends one request', async () => {
    await render(proposal());
    button('Confirm order').click();
    button('Confirm order').click();
    await fixture.whenStable();
    expect(button('Confirm order').disabled).toBe(true);
    expect(button('Cancel').disabled).toBe(true);
    expect(el().querySelector('mat-spinner')).not.toBeNull();
    http.expectOne(CONFIRM_URL).flush({ id: 'order-1' }, { status: 201, statusText: 'Created' });
    await settle();
  });

  const conflicts: [string, Record<string, unknown>, string][] = [
    [
      'PRICE_CHANGED',
      { productId: 'p-1', oldPriceCents: 4990, newPriceCents: 5490 },
      `The price of Blue mug changed from ${formatMoney(4990)} to ${formatMoney(5490)}.`,
    ],
    [
      'INSUFFICIENT_STOCK',
      { productId: 'p-1', requested: 2, available: 1 },
      'Only 1 left of Blue mug.',
    ],
    ['PRODUCT_UNAVAILABLE', { productId: 'p-1' }, 'Blue mug is no longer available.'],
  ];
  for (const [code, details, message] of conflicts) {
    it(`409 ${code} explains what changed, with names from the proposal`, async () => {
      await render(proposal());
      await confirmWith(409, { code, message: 'server text is not shown', details });
      const notice = el().querySelector('[role="alert"]')!.textContent!.trim();
      expect(notice).toBe(`${message} ${TRY_AGAIN}`);
      expect(button('Confirm order')).toBeUndefined();
    });
  }

  it('409 PROPOSAL_EXPIRED → expired', async () => {
    await render(proposal());
    await confirmWith(409, { code: 'PROPOSAL_EXPIRED', message: 'x' });
    expect(el().textContent).toContain('This proposal expired. Ask me for a new one.');
  });

  it('409 PROPOSAL_CANCELLED → cancelled', async () => {
    await render(proposal());
    await confirmWith(409, { code: 'PROPOSAL_CANCELLED', message: 'x' });
    expect(el().textContent).toContain('Cancelled');
    expect(button('Confirm order')).toBeUndefined();
  });

  it('an expired proposal offers no Confirm and says so', async () => {
    await render(proposal({ expiresAt: new Date(Date.now() - 1000).toISOString() }));
    await fixture.whenStable();
    expect(button('Confirm order')).toBeUndefined();
    expect(el().textContent).toContain('This proposal expired. Ask me for a new one.');
  });

  it('cancel posts once and mutes the card', async () => {
    await render(proposal());
    button('Cancel').click();
    await fixture.whenStable();
    http.expectOne(CANCEL_URL).flush(proposal({ status: 'CANCELLED' }));
    await settle();
    expect(el().querySelector('.muted')).not.toBeNull();
    expect(el().textContent).toContain('Cancelled');
    expect(button('Confirm order')).toBeUndefined();
  });

  it('a network failure keeps the card open with a retry notice', async () => {
    await render(proposal());
    button('Confirm order').click();
    await fixture.whenStable();
    http.expectOne(CONFIRM_URL).error(new ProgressEvent('error'));
    await settle();
    expect(button('Confirm order').disabled).toBe(false);
    expect(el().textContent).toContain("Couldn't confirm right now. Please try again.");
  });
});

describe('expiryHint', () => {
  const at = Date.parse('2030-01-01T00:00:00.000Z');
  it('counts whole minutes left', () => {
    expect(expiryHint('2030-01-01T00:08:30.000Z', at)).toBe('Valid for 8 more minutes');
    expect(expiryHint('2030-01-01T00:01:10.000Z', at)).toBe('Valid for 1 more minute');
    expect(expiryHint('2030-01-01T00:00:30.000Z', at)).toBe('Valid for less than a minute');
    expect(expiryHint('2030-01-01T00:00:00.000Z', at)).toBe('');
  });
});
