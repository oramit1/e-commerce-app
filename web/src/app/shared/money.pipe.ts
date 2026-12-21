import { Pipe, type PipeTransform } from '@angular/core';

const CENTS_PER_UNIT = 100;
const formatter = new Intl.NumberFormat('he-IL', { style: 'currency', currency: 'ILS' });
/** he-IL output contains RTL/LTR marks; inside an LTR layout they make the ₪ jump around. */
const BIDI_CONTROL_CHARS = /[\u200e\u200f\u061c]/g;

/** Integer cents → "1,234.50 ₪". Money is never a float until this last display step. */
export function formatMoney(cents: number): string {
  return formatter.format(cents / CENTS_PER_UNIT).replace(BIDI_CONTROL_CHARS, '');
}

@Pipe({ name: 'money' })
export class MoneyPipe implements PipeTransform {
  transform(cents: number | null | undefined): string {
    return cents === null || cents === undefined ? '' : formatMoney(cents);
  }
}
