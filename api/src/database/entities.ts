import { Order } from '../modules/orders/entities/order.entity.js';
import { OrderItem } from '../modules/orders/entities/order-item.entity.js';
import { Product } from '../modules/products/entities/product.entity.js';
import { OrderProposal } from '../modules/proposals/entities/order-proposal.entity.js';
import { OrderProposalItem } from '../modules/proposals/entities/order-proposal-item.entity.js';
import { User } from '../modules/users/entities/user.entity.js';

export const ENTITIES = [
  User,
  Product,
  Order,
  OrderItem,
  OrderProposal,
  OrderProposalItem,
];
