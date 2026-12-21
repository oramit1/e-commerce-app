import { isUUID } from 'class-validator';
import { InvalidCursorError } from '../errors/app-error.js';

/**
 * Position of the last row of a page, ordered by `created_at DESC, id DESC`.
 * `createdAt` is the exact Postgres value as text (microseconds, UTC). It must never pass
 * through a JS Date, which keeps only milliseconds and would skip or repeat rows (P6, P7).
 */
export interface Cursor {
  createdAt: string;
  id: string;
}

/**
 * SQL expression that renders `created_at` in exactly the format `decodeCursor` accepts.
 * Independent of the session's TimeZone/DateStyle settings.
 */
export const CURSOR_CREATED_AT_SQL = `to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;

const CURSOR_TIMESTAMP_PATTERN =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})\.\d{6}Z$/;
const MAX_HOUR = 23;
const MAX_MINUTE_OR_SECOND = 59;
const MAX_MONTH = 12;

export function encodeCursor(cursor: Cursor): string {
  return Buffer.from(
    JSON.stringify({ createdAt: cursor.createdAt, id: cursor.id }),
  ).toString('base64url');
}

export function decodeCursor(encoded: string): Cursor {
  const parsed = parseJson(decodeBase64Url(encoded));
  if (typeof parsed !== 'object' || parsed === null) {
    throw new InvalidCursorError();
  }
  const { createdAt, id } = parsed as Record<string, unknown>;
  if (typeof id !== 'string' || !isUUID(id)) {
    throw new InvalidCursorError();
  }
  if (typeof createdAt !== 'string' || !isValidCursorTimestamp(createdAt)) {
    throw new InvalidCursorError();
  }
  return { createdAt, id };
}

function decodeBase64Url(encoded: string): string {
  // Buffer.from silently skips invalid characters, so check the alphabet and round-trip.
  if (!/^[A-Za-z0-9_-]+$/.test(encoded)) {
    throw new InvalidCursorError();
  }
  const bytes = Buffer.from(encoded, 'base64url');
  if (bytes.toString('base64url') !== encoded) {
    throw new InvalidCursorError();
  }
  return bytes.toString('utf8');
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new InvalidCursorError();
  }
}

/** Format and calendar check only, so a bad value is a 400 here rather than a 500 from Postgres. */
function isValidCursorTimestamp(value: string): boolean {
  const match = CURSOR_TIMESTAMP_PATTERN.exec(value);
  if (!match) {
    return false;
  }
  const [year, month, day, hour, minute, second] = match.slice(1).map(Number);
  if (
    month < 1 ||
    month > MAX_MONTH ||
    day < 1 ||
    day > daysInMonth(year, month)
  ) {
    return false;
  }
  return (
    hour <= MAX_HOUR &&
    minute <= MAX_MINUTE_OR_SECOND &&
    second <= MAX_MINUTE_OR_SECOND
  );
}

function daysInMonth(year: number, month: number): number {
  // Calendar arithmetic only; the cursor value itself never becomes a Date.
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}
