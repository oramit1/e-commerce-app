import { centsToShekelsInput, parseShekelsToCents } from './money-input';

describe('parseShekelsToCents', () => {
  it.each([
    ['12.5', 1250],
    ['12.50', 1250],
    ['12', 1200],
    ['0.1', 10],
    ['0.07', 7],
    ['19.99', 1999],
    ['1.15', 115],
    ['0', 0],
    [' 100000 ', 10_000_000],
  ])('converts %s to %i cents without float drift', (text, cents) => {
    expect(parseShekelsToCents(text)).toBe(cents);
  });

  it.each(['', 'abc', '-1', '1.234', '1,5', '.5', '5.', '1e3', '12.5.0'])('rejects %j', (text) => {
    expect(parseShekelsToCents(text)).toBeNull();
  });
});

describe('centsToShekelsInput', () => {
  it.each([
    [1250, '12.50'],
    [7, '0.07'],
    [0, '0.00'],
    [10_000_000, '100000.00'],
  ])('formats %i as %s', (cents, text) => {
    expect(centsToShekelsInput(cents)).toBe(text);
  });

  it('round-trips with the parser', () => {
    for (const cents of [1, 99, 1999, 123_456]) {
      expect(parseShekelsToCents(centsToShekelsInput(cents))).toBe(cents);
    }
  });
});
