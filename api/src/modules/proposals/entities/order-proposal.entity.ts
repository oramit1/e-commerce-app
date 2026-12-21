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
import { Order } from '../../orders/entities/order.entity.js';
import { User } from '../../users/entities/user.entity.js';
import { OrderProposalItem } from './order-proposal-item.entity.js';
import { ProposalStatus } from './proposal-status.enum.js';

/** A draft order with fixed prices. It never changes stock; only confirm turns it into an order. */
@Entity({ name: 'order_proposals' })
@Check('order_proposals_total_cents_check', `"total_cents" >= 0`)
@Check(
  'order_proposals_check',
  `("status" = 'CONFIRMED') = ("order_id" IS NOT NULL)`,
)
// Created by the hand-written migration (DESC index).
@Index('idx_order_proposals_user', { synchronize: false })
export class OrderProposal {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'user_id', type: 'uuid' })
  userId: string;

  @ManyToOne(() => User)
  @JoinColumn({
    name: 'user_id',
    foreignKeyConstraintName: 'order_proposals_user_id_fkey',
  })
  user?: Relation<User>;

  @Column({
    type: 'enum',
    enum: ProposalStatus,
    enumName: 'proposal_status',
    default: ProposalStatus.OPEN,
  })
  status: ProposalStatus;

  @Column({ name: 'total_cents', type: 'integer' })
  totalCents: number;

  @Column({ name: 'expires_at', type: 'timestamptz' })
  expiresAt: Date;

  @Column({ name: 'order_id', type: 'uuid', nullable: true })
  orderId: string | null;

  @ManyToOne(() => Order)
  @JoinColumn({
    name: 'order_id',
    foreignKeyConstraintName: 'order_proposals_order_id_fkey',
  })
  order?: Relation<Order>;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @Column({ name: 'confirmed_at', type: 'timestamptz', nullable: true })
  confirmedAt: Date | null;

  @OneToMany(() => OrderProposalItem, (item) => item.proposal)
  items?: Relation<OrderProposalItem[]>;
}
