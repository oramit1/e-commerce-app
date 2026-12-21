import { MAX_DATE_RANGE_DAYS } from '../chat.constants.js';

/**
 * Small validators for untrusted tool arguments. Each returns an error sentence for the model,
 * or undefined when the value is fine. Messages name the argument so the model can fix its call.
 */

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const MS_PER_DAY = 86_400_000;

export type Args = Record<string, unknown>;

/** Must be a plain object with only the known keys; extra keys are a sign of a confused call. */
export function asArgs(
  value: unknown,
  allowedKeys: readonly string[],
): Args | string {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return 'Arguments must be an object';
  }
  const unknownKeys = Object.keys(value).filter(
    (key) => !allowedKeys.includes(key),
  );
  if (unknownKeys.length > 0) {
    return `Unknown argument(s): ${unknownKeys.join(', ')}`;
  }
  return value as Args;
}

export function checkUuid(value: unknown, name: string): string | undefined {
  return typeof value === 'string' && UUID_PATTERN.test(value)
    ? undefined
    : `${name} must be a UUID`;
}

export function checkInt(
  value: unknown,
  name: string,
  min: number,
  max: number,
): string | undefined {
  return Number.isInteger(value) &&
    (value as number) >= min &&
    (value as number) <= max
    ? undefined
    : `${name} must be a whole number from ${min} to ${max}`;
}

export function checkText(
  value: unknown,
  name: string,
  maxChars: number,
): string | undefined {
  if (typeof value !== 'string' || value.trim().length === 0) {
    return `${name} must be a non-empty string`;
  }
  return value.trim().length > maxChars
    ? `${name} must be at most ${maxChars} characters`
    : undefined;
}

/** A real calendar date written as YYYY-MM-DD (rejects 2026-02-30). */
export function checkDate(value: unknown, name: string): string | undefined {
  const match = typeof value === 'string' ? DATE_PATTERN.exec(value) : null;
  if (!match) {
    return `${name} must be a date like 2026-01-31`;
  }
  const [, y, m, d] = match.map(Number) as [number, number, number, number];
  const date = new Date(Date.UTC(y, m - 1, d));
  const isReal =
    date.getUTCFullYear() === y &&
    date.getUTCMonth() === m - 1 &&
    date.getUTCDate() === d;
  return isReal ? undefined : `${name} is not a real date`;
}

/** from ≤ to and at most MAX_DATE_RANGE_DAYS days, both ends included. Dates already checked. */
export function checkRange(from: string, to: string): string | undefined {
  const days = (Date.parse(to) - Date.parse(from)) / MS_PER_DAY + 1;
  if (days < 1) {
    return 'from must not be after to';
  }
  return days > MAX_DATE_RANGE_DAYS
    ? `The date range must be at most ${MAX_DATE_RANGE_DAYS} days`
    : undefined;
}

/** First error among the checks, if any. */
export function firstError(
  ...errors: (string | undefined)[]
): string | undefined {
  return errors.find((error) => error !== undefined);
}
