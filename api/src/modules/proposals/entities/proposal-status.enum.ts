/** "Expired" is not a status: it is derived from expires_at, so no job has to update rows. */
export enum ProposalStatus {
  OPEN = 'OPEN',
  CONFIRMED = 'CONFIRMED',
  CANCELLED = 'CANCELLED',
}
