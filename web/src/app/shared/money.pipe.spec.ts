import { MoneyPipe } from './money.pipe';

describe('MoneyPipe', () => {
  const pipe = new MoneyPipe();

  it('formats integer cents as shekels with two decimals', () => {
    expect(pipe.transform(123450)).toMatch(/^1,234\.50\s₪$/);
    expect(pipe.transform(4500)).toMatch(/^45\.00\s₪$/);
    expect(pipe.transform(0)).toMatch(/^0\.00\s₪$/);
  });

  it('removes bidi control characters so it reads left-to-right', () => {
    expect(pipe.transform(24900)).not.toMatch(/[\u200e\u200f\u061c]/);
  });

  it('renders nothing for a missing value', () => {
    expect(pipe.transform(null)).toBe('');
    expect(pipe.transform(undefined)).toBe('');
  });
});
