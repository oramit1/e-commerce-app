/** A product as both the model and the UI see it (architecture §6, F7 spec §1). */
export interface ChatProduct {
  productId: string;
  name: string;
  /** Truncated to MAX_DESCRIPTION_CHARS. */
  description: string | null;
  priceCents: number;
  priceFormatted: string;
  stock: number;
}
