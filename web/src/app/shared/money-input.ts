/**
 * Converts between what an admin types in ₪ and integer cents, using string and integer math only.
 * `parseFloat('19.99') * 100` is 1998.9999999999998; splitting the text avoids that drift.
 */
const SHEKELS_PATTERN = /^(\d{1,9})(?:\.(\d{1,2}))?$/;
const CENTS_PER_SHEKEL = 100;
const FRACTION_DIGITS = 2;

/** `'12.5'` → `1250`. Returns `null` for anything that isn't a non-negative amount with ≤ 2 decimals. */
export function parseShekelsToCents(text: string): number | null {
  const match = SHEKELS_PATTERN.exec(text.trim());
  if (!match) {
    return null;
  }
  const [, whole, fraction = ''] = match;
  return Number(whole) * CENTS_PER_SHEKEL + Number(fraction.padEnd(FRACTION_DIGITS, '0'));
}

/** `1250` → `'12.50'`, for pre-filling a price field. */
export function centsToShekelsInput(cents: number): string {
  const whole = Math.trunc(cents / CENTS_PER_SHEKEL);
  const fraction = String(cents % CENTS_PER_SHEKEL).padStart(FRACTION_DIGITS, '0');
  return `${whole}.${fraction}`;
}
