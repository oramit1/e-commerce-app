import { InitialSchema1766300000000 } from './1766300000000-initial-schema.js';
import { OrderProposals1766400000000 } from './1766400000000-order-proposals.js';

/** Registered explicitly (not by glob) so the same list works from dist/ and from Vitest. */
export const MIGRATIONS = [
  InitialSchema1766300000000,
  OrderProposals1766400000000,
];
