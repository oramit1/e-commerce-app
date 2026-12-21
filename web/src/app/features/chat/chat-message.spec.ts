import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { ChatProduct } from '../../core/api/api.models';
import { ChatMessageView } from './chat-message';
import type { ChatMessage } from './chat.store';

function render(message: ChatMessage, retryable = false): HTMLElement {
  TestBed.configureTestingModule({
    providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
  });
  const fixture = TestBed.createComponent(ChatMessageView);
  fixture.componentRef.setInput('message', message);
  fixture.componentRef.setInput('retryable', retryable);
  fixture.detectChanges();
  return fixture.nativeElement as HTMLElement;
}

const base = { id: 'm-1', createdAt: '2030-01-01T00:00:00.000Z' };

function product(n: number, stock = 10): ChatProduct {
  return {
    productId: `p-${n}`,
    name: `Mug ${n}`,
    description: null,
    priceCents: 1000 * n,
    priceFormatted: '',
    stock,
  };
}

describe('ChatMessageView', () => {
  it('renders markup from the model as literal text, never as HTML', () => {
    const el = render({
      ...base,
      role: 'assistant',
      text: '<b>hi</b><img src=x onerror=alert(1)>',
    });
    const bubble = el.querySelector('.bubble')!;
    expect(bubble.querySelector('b')).toBeNull();
    expect(bubble.querySelector('img')).toBeNull();
    expect(bubble.textContent).toContain('<b>hi</b>');
    expect(bubble.querySelector('.text')!.textContent).toBe(
      '<b>hi</b><img src=x onerror=alert(1)>',
    );
    expect(bubble.querySelector('.text')!.getAttribute('dir')).toBe('auto');
  });

  it('shows Retry only on a retryable error', () => {
    const error: ChatMessage = { ...base, role: 'error', text: 'Something went wrong.' };
    expect(render(error, true).textContent).toContain('Retry');
    TestBed.resetTestingModule();
    expect(render(error, false).textContent).not.toContain('Retry');
  });

  it('counts down a rate limit and keeps Retry disabled until then', () => {
    const el = render({ ...base, role: 'error', text: '', retryAt: Date.now() + 12_000 }, true);
    expect(el.textContent).toContain("You're sending messages too fast. Try again in 12 s.");
    expect(el.querySelector('button')!.disabled).toBe(true);
  });

  it('shows 3 products with "Show more", and never more than 10', () => {
    const products = Array.from({ length: 12 }, (_, i) => product(i + 1));
    const el = render({ ...base, role: 'assistant', text: 'Here', products });
    expect(el.querySelectorAll('app-chat-product-card')).toHaveLength(3);
    const more = [...el.querySelectorAll('button')].find((b) => b.textContent?.includes('more'))!;
    expect(more.textContent).toContain('Show 7 more');
  });

  it('disables Add for a sold-out product', () => {
    const el = render({ ...base, role: 'assistant', text: 'Here', products: [product(1, 0)] });
    expect(el.textContent).toContain('Sold out');
    expect(el.querySelector<HTMLButtonElement>('app-chat-product-card button')!.disabled).toBe(
      true,
    );
  });
});
