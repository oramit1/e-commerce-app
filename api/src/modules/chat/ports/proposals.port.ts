import type { AuthUser } from '../../../common/auth/auth-user.js';
import type { OrderLineInput } from '../../orders/order-items.js';
import type { ProposalResponse } from '../../proposals/dto/proposal.response.js';

export const PROPOSALS_PORT = Symbol('PROPOSALS_PORT');

/** The assistant's only write: a proposal. It never touches stock and never creates an order. */
export interface ProposalsPort {
  create(
    user: AuthUser,
    items: readonly OrderLineInput[],
  ): Promise<ProposalResponse>;
}
