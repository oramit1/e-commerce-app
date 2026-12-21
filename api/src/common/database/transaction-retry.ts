import { Logger } from '@nestjs/common';
import { ServiceBusyError } from '../errors/app-error.js';

/** Postgres SQLSTATEs that mean "the whole transaction lost a race; running it again is safe". */
export const PG_DEADLOCK_DETECTED = '40P01';
export const PG_SERIALIZATION_FAILURE = '40001';
const RETRYABLE_PG_CODES: ReadonlySet<string> = new Set([
  PG_DEADLOCK_DETECTED,
  PG_SERIALIZATION_FAILURE,
]);

export const MAX_TRANSACTION_ATTEMPTS = 3;
export const MIN_BACKOFF_MS = 10;
export const MAX_BACKOFF_MS = 50;

export interface RetryOptions {
  sleep?: (ms: number) => Promise<void>;
  /** Returns a number in [0, 1), like Math.random. */
  random?: () => number;
}

const logger = new Logger('TransactionRetry');

const defaultSleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Runs a whole transaction, re-running it from scratch on deadlock or serialization failure.
 * Postgres has already rolled the failed attempt back, so a retry never double-applies anything.
 * Any other error is rethrown immediately.
 */
export async function withTransactionRetry<T>(
  work: () => Promise<T>,
  { sleep = defaultSleep, random = Math.random }: RetryOptions = {},
): Promise<T> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await work();
    } catch (error) {
      const code = pgErrorCode(error);
      if (code === undefined || !RETRYABLE_PG_CODES.has(code)) {
        throw error;
      }
      if (attempt >= MAX_TRANSACTION_ATTEMPTS) {
        logger.warn(
          `Giving up after ${attempt} attempts (last SQLSTATE ${code})`,
        );
        throw new ServiceBusyError();
      }
      logger.warn(
        `Retrying transaction after SQLSTATE ${code} (attempt ${attempt})`,
      );
      await sleep(backoffMs(random));
    }
  }
}

export function backoffMs(random: () => number): number {
  return (
    MIN_BACKOFF_MS +
    Math.floor(random() * (MAX_BACKOFF_MS - MIN_BACKOFF_MS + 1))
  );
}

/** TypeORM's QueryFailedError copies the driver's fields; fall back to driverError just in case. */
export function pgErrorCode(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null) {
    return undefined;
  }
  const { code, driverError } = error as {
    code?: unknown;
    driverError?: unknown;
  };
  if (typeof code === 'string') {
    return code;
  }
  return driverError === undefined ? undefined : pgErrorCode(driverError);
}
