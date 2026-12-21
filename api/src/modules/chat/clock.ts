/** Injectable time source, so tests can pin "today" and move the rate-limit window. */
export const CLOCK = Symbol('CLOCK');

export interface Clock {
  now(): number;
}

export const systemClock: Clock = { now: () => Date.now() };
