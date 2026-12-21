import {
  Check,
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
  type Relation,
} from 'typeorm';
import { Product } from '../../products/entities/product.entity.js';
import { Order } from './order.entity.js';

@Entity({ name: 'order_items' })
@Unique('order_items_order_id_product_id_key', ['orderId', 'productId'])
@Check('order_items_quantity_check', `"quantity" > 0`)
@Check('order_items_unit_price_cents_check', `"unit_price_cents" >= 0`)
@Index('idx_order_items_order', { synchronize: false })
export class OrderItem {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'order_id', type: 'uuid' })
  orderId: string;

  @ManyToOne(() => Order, (order) => order.items)
  @JoinColumn({
    name: 'order_id',
    foreignKeyConstraintName: 'order_items_order_id_fkey',
  })
  order?: Relation<Order>;

  @Column({ name: 'product_id', type: 'uuid' })
  productId: string;

  @ManyToOne(() => Product)
  @JoinColumn({
    name: 'product_id',
    foreignKeyConstraintName: 'order_items_product_id_fkey',
  })
  product?: Relation<Product>;

  @Column({ type: 'integer' })
  quantity: number;

  /** Price snapshot at purchase time. */
  @Column({ name: 'unit_price_cents', type: 'integer' })
  unitPriceCents: number;
}
