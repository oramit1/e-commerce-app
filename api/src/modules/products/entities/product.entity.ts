import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

@Entity({ name: 'products' })
@Check('products_price_cents_check', `"price_cents" >= 0`)
@Check('products_stock_check', `"stock" >= 0`)
// Created by the hand-written migration; TypeORM cannot express trigram or partial DESC indexes.
@Index('idx_products_name_trgm', { synchronize: false })
@Index('idx_products_active_created', { synchronize: false })
export class Product {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'text' })
  name: string;

  @Column({ type: 'text', nullable: true })
  description: string | null;

  @Column({ name: 'price_cents', type: 'integer' })
  priceCents: number;

  /** Never write this field through the ORM: stock changes only via the atomic conditional UPDATE. */
  @Column({ type: 'integer' })
  stock: number;

  @Column({ name: 'is_active', type: 'boolean', default: true })
  isActive: boolean;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
