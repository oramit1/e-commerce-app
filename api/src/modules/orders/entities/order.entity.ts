import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  type Relation,
} from 'typeorm';
import { User } from '../../users/entities/user.entity.js';
import { OrderItem } from './order-item.entity.js';
import { OrderStatus } from './order-status.enum.js';

@Entity({ name: 'orders' })
@Check('orders_total_cents_check', `"total_cents" >= 0`)
// Created by the hand-written migration (DESC composite indexes for cursor pagination).
@Index('idx_orders_user_created', { synchronize: false })
@Index('idx_orders_created', { synchronize: false })
export class Order {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'user_id', type: 'uuid' })
  userId: string;

  @ManyToOne(() => User)
  @JoinColumn({
    name: 'user_id',
    foreignKeyConstraintName: 'orders_user_id_fkey',
  })
  user?: Relation<User>;

  @Column({
    type: 'enum',
    enum: OrderStatus,
    enumName: 'order_status',
    default: OrderStatus.CREATED,
  })
  status: OrderStatus;

  @Column({ name: 'total_cents', type: 'integer' })
  totalCents: number;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  // Relation<> keeps decorator metadata from referencing the class, avoiding ESM circular-import TDZ errors.
  @OneToMany(() => OrderItem, (item) => item.order)
  items?: Relation<OrderItem[]>;
}
