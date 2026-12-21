/**
 * One formatter for the whole API (proposals, chat tools), so the model and the UI never convert
 * cents themselves. A fixed locale keeps the output the same on every server: "₪1,234.50".
 */
const formatter = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'ILS',
});

export function formatCents(cents: number): string {
  return formatter.format(cents / 100);
}
