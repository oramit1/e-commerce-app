import { formatCents } from '../../../common/money/format-cents.js';
import { ProposalStatus } from '../entities/proposal-status.enum.js';

export interface ProposalRow {
  id: string;
  status: ProposalStatus;
  total_cents: number;
  expires_at: Date;
}

export interface ProposalItemRow {
  product_id: string;
  product_name: string;
  quantity: number;
  unit_price_cents: number;
  /** Current stock when the response was built; informational, the real check is at confirm. */
  available_stock: number;
}

export class ProposalItemResponse {
  readonly productId: string;
  readonly productName: string;
  readonly quantity: number;
  /** The price the customer saw; confirm buys only at this price. */
  readonly unitPriceCents: number;
  readonly lineTotalCents: number;
  readonly availableStock: number;

  constructor(row: ProposalItemRow) {
    this.productId = row.product_id;
    this.productName = row.product_name;
    this.quantity = row.quantity;
    this.unitPriceCents = row.unit_price_cents;
    this.lineTotalCents = row.quantity * row.unit_price_cents;
    this.availableStock = row.available_stock;
  }
}

/** architecture.md §8.2. */
export class ProposalResponse {
  readonly id: string;
  readonly status: ProposalStatus;
  readonly expiresAt: string;
  readonly totalCents: number;
  readonly totalFormatted: string;
  readonly items: ProposalItemResponse[];
  readonly warnings: string[];

  constructor(row: ProposalRow, items: readonly ProposalItemRow[]) {
    this.id = row.id;
    this.status = row.status;
    this.expiresAt = row.expires_at.toISOString();
    this.totalCents = row.total_cents;
    this.totalFormatted = formatCents(row.total_cents);
    this.items = items.map((item) => new ProposalItemResponse(item));
    this.warnings =
      row.status === ProposalStatus.OPEN ? stockWarnings(items) : [];
  }
}

/** Only an open proposal can still be bought, so only it warns about low stock. */
function stockWarnings(items: readonly ProposalItemRow[]): string[] {
  return items
    .filter((item) => item.quantity > item.available_stock)
    .map((item) => `Only ${item.available_stock} left of ${item.product_name}`);
}
