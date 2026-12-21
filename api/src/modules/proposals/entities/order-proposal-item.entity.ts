import {
  Check,
  Column,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
  type Relation,
} from 'typeorm';
import { Product } from '../../products/entities/product.entity.js';
import { OrderProposal } from './order-proposal.entity.js';

@Entity({ name: 'order_proposal_items' })
@Check('order_proposal_items_quantity_check', `"quantity" > 0`)
@Check('order_proposal_items_unit_price_cents_check', `"unit_price_cents" >= 0`)
export class OrderProposalItem {
  @PrimaryColumn({ name: 'proposal_id', type: 'uuid' })
  proposalId: string;

  @ManyToOne(() => OrderProposal, (proposal) => proposal.items)
  @JoinColumn({
    name: 'proposal_id',
    foreignKeyConstraintName: 'order_proposal_items_proposal_id_fkey',
  })
  proposal?: Relation<OrderProposal>;

  @PrimaryColumn({ name: 'product_id', type: 'uuid' })
  productId: string;

  @ManyToOne(() => Product)
  @JoinColumn({
    name: 'product_id',
    foreignKeyConstraintName: 'order_proposal_items_product_id_fkey',
  })
  product?: Relation<Product>;

  @Column({ type: 'integer' })
  quantity: number;

  /** The price the customer saw; confirm buys only at exactly this price. */
  @Column({ name: 'unit_price_cents', type: 'integer' })
  unitPriceCents: number;
}
