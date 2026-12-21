import { formatCents } from '../../../common/money/format-cents.js';
import type { OrderResponse } from '../../orders/dto/order.response.js';
import {
  ASSISTANT_TIME_ZONE,
  MAX_DESCRIPTION_CHARS,
} from '../chat.constants.js';
import type { ChatProduct } from '../dto/chat-product.js';
import type { CatalogProduct } from '../ports/catalog.port.js';

/** "2026-12-21 14:05" in the assistant's zone, so the model never converts time zones itself. */
const localDateTime = new Intl.DateTimeFormat('sv-SE', {
  timeZone: ASSISTANT_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
});

export function toChatProduct(product: CatalogProduct): ChatProduct {
  return {
    productId: product.id,
    name: product.name,
    description: truncate(product.description, MAX_DESCRIPTION_CHARS),
    priceCents: product.priceCents,
    priceFormatted: formatCents(product.priceCents),
    stock: product.stock,
  };
}

/** Only what the model needs: no user id, no product ids inside items. */
export function toModelOrder(order: OrderResponse) {
  return {
    orderId: order.id,
    createdAt: localDateTime.format(new Date(order.createdAt)),
    status: order.status,
    totalCents: order.totalCents,
    totalFormatted: formatCents(order.totalCents),
    items: order.items.map((item) => ({
      name: item.productName,
      quantity: item.quantity,
      unitPriceFormatted: formatCents(item.unitPriceCents),
    })),
  };
}

function truncate(text: string | null, maxChars: number): string | null {
  if (text === null || text.length <= maxChars) {
    return text;
  }
  return `${text.slice(0, maxChars - 1)}…`;
}
