import {
  NotFoundError,
  ProposalAlreadyConfirmedError,
  ProposalCancelledError,
  ProposalExpiredError,
} from '../../common/errors/app-error.js';
import { ProposalStatus } from './entities/proposal-status.enum.js';
import {
  cancelledProposalAfterFailedCancel,
  existingOrderIdAfterFailedClaim,
  type ProposalStateRow,
} from './proposal-outcomes.js';

const OWNER = 'owner-id';
const ORDER_ID = 'order-id';

const state = (
  overrides: Partial<ProposalStateRow> = {},
): ProposalStateRow => ({
  id: 'proposal-id',
  user_id: OWNER,
  status: ProposalStatus.OPEN,
  total_cents: 1000,
  expires_at: new Date(),
  order_id: null,
  expired: false,
  ...overrides,
});

describe('existingOrderIdAfterFailedClaim (confirm)', () => {
  it('answers 404 when the proposal does not exist', () => {
    expect(() => existingOrderIdAfterFailedClaim(undefined, OWNER)).toThrow(
      NotFoundError,
    );
  });

  it("answers 404 for another customer's proposal, even a confirmed one (X7)", () => {
    expect(() =>
      existingOrderIdAfterFailedClaim(
        state({ status: ProposalStatus.CONFIRMED, order_id: ORDER_ID }),
        'someone-else',
      ),
    ).toThrow(NotFoundError);
  });

  it('returns the existing order id when the proposal was already confirmed (X1, X2)', () => {
    expect(
      existingOrderIdAfterFailedClaim(
        state({ status: ProposalStatus.CONFIRMED, order_id: ORDER_ID }),
        OWNER,
      ),
    ).toBe(ORDER_ID);
  });

  it('answers PROPOSAL_CANCELLED for a cancelled proposal, expired or not', () => {
    expect(() =>
      existingOrderIdAfterFailedClaim(
        state({ status: ProposalStatus.CANCELLED, expired: true }),
        OWNER,
      ),
    ).toThrow(ProposalCancelledError);
  });

  it('answers PROPOSAL_EXPIRED for an open proposal past expires_at (X3)', () => {
    expect(() =>
      existingOrderIdAfterFailedClaim(state({ expired: true }), OWNER),
    ).toThrow(ProposalExpiredError);
  });
});

describe('cancelledProposalAfterFailedCancel (cancel)', () => {
  it('answers 404 when missing or owned by someone else (X7)', () => {
    expect(() => cancelledProposalAfterFailedCancel(undefined, OWNER)).toThrow(
      NotFoundError,
    );
    expect(() =>
      cancelledProposalAfterFailedCancel(
        state({ status: ProposalStatus.CANCELLED }),
        'someone-else',
      ),
    ).toThrow(NotFoundError);
  });

  it('returns the proposal when it was already cancelled (idempotent, X8)', () => {
    const cancelled = state({ status: ProposalStatus.CANCELLED });
    expect(cancelledProposalAfterFailedCancel(cancelled, OWNER)).toBe(
      cancelled,
    );
  });

  it('answers PROPOSAL_ALREADY_CONFIRMED for a confirmed proposal (X8)', () => {
    expect(() =>
      cancelledProposalAfterFailedCancel(
        state({ status: ProposalStatus.CONFIRMED, order_id: ORDER_ID }),
        OWNER,
      ),
    ).toThrow(ProposalAlreadyConfirmedError);
  });
});
