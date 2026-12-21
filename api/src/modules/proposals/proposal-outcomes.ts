import {
  NotFoundError,
  ProposalAlreadyConfirmedError,
  ProposalCancelledError,
  ProposalExpiredError,
} from '../../common/errors/app-error.js';
import type { ProposalRow } from './dto/proposal.response.js';
import { ProposalStatus } from './entities/proposal-status.enum.js';

/** One read made after a conditional UPDATE found no row. It explains the result; it never decides a sale. */
export interface ProposalStateRow extends ProposalRow {
  user_id: string;
  order_id: string | null;
  expired: boolean;
}

export const PROPOSAL_NOT_FOUND_MESSAGE = 'Proposal not found';

/**
 * Confirm's claim found no row. Returns the order id of an already-confirmed proposal (the caller
 * answers 200 with that order, so a double click is harmless); otherwise throws the client error.
 */
export function existingOrderIdAfterFailedClaim(
  state: ProposalStateRow | undefined,
  userId: string,
): string {
  // Someone else's proposal looks exactly like a missing one (X7).
  if (!state || state.user_id !== userId) {
    throw new NotFoundError(PROPOSAL_NOT_FOUND_MESSAGE);
  }
  if (state.status === ProposalStatus.CONFIRMED && state.order_id !== null) {
    return state.order_id;
  }
  if (state.status === ProposalStatus.CANCELLED) {
    throw new ProposalCancelledError();
  }
  if (state.expired) {
    throw new ProposalExpiredError();
  }
  // The claim's WHERE matched none of the above, so this means the code and the schema disagree.
  throw new Error(`Proposal ${state.id} could not be claimed`);
}

/**
 * Cancel's UPDATE found no row. Returns the proposal when it was already cancelled (cancel is
 * idempotent); otherwise throws the client error.
 */
export function cancelledProposalAfterFailedCancel(
  state: ProposalStateRow | undefined,
  userId: string,
): ProposalStateRow {
  if (!state || state.user_id !== userId) {
    throw new NotFoundError(PROPOSAL_NOT_FOUND_MESSAGE);
  }
  if (state.status === ProposalStatus.CANCELLED) {
    return state;
  }
  if (state.status === ProposalStatus.CONFIRMED) {
    throw new ProposalAlreadyConfirmedError();
  }
  throw new Error(`Proposal ${state.id} could not be cancelled`);
}
