import { HttpErrorResponse } from '@angular/common/http';
import { detailNumber, detailString, toApiError, validationFieldErrors } from './api-error';

const httpError = (status: number, error: unknown) =>
  new HttpErrorResponse({ status, error, url: 'http://localhost:3000/orders' });

describe('toApiError', () => {
  it('keeps the API code, message and details', () => {
    const error = toApiError(
      httpError(409, {
        code: 'INSUFFICIENT_STOCK',
        message: 'Not enough stock',
        details: { productId: 'p1', requested: 2, available: 1 },
      }),
    );
    expect(error).toEqual({
      status: 409,
      code: 'INSUFFICIENT_STOCK',
      message: 'Not enough stock',
      details: { productId: 'p1', requested: 2, available: 1 },
    });
    expect(detailNumber(error, 'available')).toBe(1);
    expect(detailString(error, 'productId')).toBe('p1');
    expect(detailNumber(error, 'productId')).toBeUndefined();
  });

  it('maps a network failure (status 0) to NETWORK_ERROR', () => {
    expect(toApiError(httpError(0, new ProgressEvent('error')))).toMatchObject({
      status: 0,
      code: 'NETWORK_ERROR',
    });
  });

  it('uses friendly messages for 500 and 503 while keeping the code', () => {
    const busy = toApiError(httpError(503, { code: 'SERVICE_BUSY', message: 'busy' }));
    expect(busy.code).toBe('SERVICE_BUSY');
    expect(busy.message).toMatch(/busy/i);
    const internal = toApiError(httpError(500, { code: 'INTERNAL_ERROR', message: 'x' }));
    expect(internal.message).toMatch(/on our side/);
  });

  it('handles a body that is not our error shape', () => {
    expect(toApiError(httpError(502, '<html>Bad gateway</html>'))).toMatchObject({
      status: 502,
      code: 'UNKNOWN_ERROR',
    });
  });

  it('handles non-HTTP errors', () => {
    expect(toApiError(new Error('boom'))).toMatchObject({ code: 'UNKNOWN_ERROR' });
  });

  it('returns undefined for details that are missing or not an object', () => {
    const error = toApiError(
      httpError(400, { code: 'VALIDATION_ERROR', message: 'bad', details: [] }),
    );
    expect(detailNumber(error, 'available')).toBeUndefined();
  });
});

describe('validationFieldErrors', () => {
  it('maps each field to its first message', () => {
    const error = toApiError(
      httpError(400, {
        code: 'VALIDATION_ERROR',
        message: 'Validation failed',
        details: [
          { field: 'name', messages: ['name must be shorter', 'second'] },
          { field: 'priceCents', messages: ['priceCents must not be greater than 10000000'] },
        ],
      }),
    );
    expect(validationFieldErrors(error)).toEqual({
      name: 'name must be shorter',
      priceCents: 'priceCents must not be greater than 10000000',
    });
  });

  it('returns nothing for other errors or malformed details', () => {
    expect(validationFieldErrors(toApiError(httpError(409, { code: 'X', message: 'm' })))).toEqual(
      {},
    );
    const malformed = toApiError(
      httpError(400, { code: 'VALIDATION_ERROR', message: 'm', details: [null, { field: 1 }] }),
    );
    expect(validationFieldErrors(malformed)).toEqual({});
  });
});
