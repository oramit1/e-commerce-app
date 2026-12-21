import type { ProposalResponse } from '../../proposals/dto/proposal.response.js';
import type { ChatProduct } from './chat-product.js';

/** The reply plus server data for the UI. The proposal card is built from `proposal`, not from `reply`. */
export interface ChatResponse {
  reply: string;
  /** Found by search_products / get_product in this turn: newest first, deduplicated, at most 10. */
  products?: ChatProduct[];
  /** Created by propose_order in this turn (same shape as F6). */
  proposal?: ProposalResponse;
}
