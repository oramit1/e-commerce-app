import { randomUUID } from 'node:crypto';

/** Unique per call, so tests never collide with each other or depend on seed data. */
export function uniqueEmail(prefix = 'user'): string {
  return `${prefix}-${randomUUID()}@e2e.test`;
}
