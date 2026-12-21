import { Logger } from '@nestjs/common';
import { ServiceBusyError } from '../errors/app-error.js';
import {
  MAX_BACKOFF_MS,
  MAX_TRANSACTION_ATTEMPTS,
  MIN_BACKOFF_MS,
  backoffMs,
  pgErrorCode,
  withTransactionRetry,
} from './transaction-retry.js';

const pgError = (code: string): Error =>
  Object.assign(new Error(`pg ${code}`), { code });

describe('withTransactionRetry', () => {
  const sleep = vi.fn().mockResolvedValue(undefined);

  beforeEach(() => {
    sleep.mockClear();
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each(['40P01', '40001'])(
    'retries on SQLSTATE %s and returns the later success',
    async (code) => {
      const work = vi
        .fn()
        .mockRejectedValueOnce(pgError(code))
        .mockResolvedValueOnce('ok');

      await expect(withTransactionRetry(work, { sleep })).resolves.toBe('ok');
      expect(work).toHaveBeenCalledTimes(2);
      expect(sleep).toHaveBeenCalledTimes(1);
    },
  );

  it(`stops after ${MAX_TRANSACTION_ATTEMPTS} attempts with ServiceBusyError`, async () => {
    const work = vi.fn().mockRejectedValue(pgError('40P01'));

    await expect(withTransactionRetry(work, { sleep })).rejects.toThrow(
      ServiceBusyError,
    );
    expect(work).toHaveBeenCalledTimes(MAX_TRANSACTION_ATTEMPTS);
    expect(sleep).toHaveBeenCalledTimes(MAX_TRANSACTION_ATTEMPTS - 1);
  });

  it.each([
    ['a unique violation', pgError('23505')],
    ['a check violation', pgError('23514')],
    ['a plain error', new Error('boom')],
    ['a non-error value', 'string thrown'],
  ])('does not retry %s', async (_label, error) => {
    const work = vi.fn().mockRejectedValue(error);

    await expect(withTransactionRetry(work, { sleep })).rejects.toBe(error);
    expect(work).toHaveBeenCalledTimes(1);
    expect(sleep).not.toHaveBeenCalled();
  });

  it('reads the code from a wrapped driverError too', () => {
    expect(pgErrorCode({ driverError: { code: '40001' } })).toBe('40001');
    expect(pgErrorCode(null)).toBeUndefined();
  });

  it('keeps the random backoff between 10 and 50 ms', () => {
    expect(backoffMs(() => 0)).toBe(MIN_BACKOFF_MS);
    expect(backoffMs(() => 0.999999)).toBe(MAX_BACKOFF_MS);
    expect(MIN_BACKOFF_MS).toBe(10);
    expect(MAX_BACKOFF_MS).toBe(50);
  });
});
