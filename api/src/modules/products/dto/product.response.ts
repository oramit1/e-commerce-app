export interface ProductRow {
  id: string;
  name: string;
  description: string | null;
  price_cents: number;
  stock: number;
  is_active: boolean;
  created_at: Date;
  updated_at: Date;
}

export class ProductResponse {
  readonly id: string;
  readonly name: string;
  readonly description: string | null;
  readonly priceCents: number;
  readonly stock: number;
  readonly isActive: boolean;
  readonly createdAt: string;
  readonly updatedAt: string;

  constructor(row: ProductRow) {
    this.id = row.id;
    this.name = row.name;
    this.description = row.description;
    this.priceCents = row.price_cents;
    this.stock = row.stock;
    this.isActive = row.is_active;
    this.createdAt = row.created_at.toISOString();
    this.updatedAt = row.updated_at.toISOString();
  }
}
