import { HttpErrorResponse } from '@angular/common/http';

/** What components see for any failed request: the API's { code, message, details } plus the status. */
export interface ApiError {
  status: number;
  code: string;
  message: string;
  details?: unknown;
}

export const ApiErrorCode = {
  NETWORK_ERROR: 'NETWORK_ERROR',
  UNKNOWN_ERROR: 'UNKNOWN_ERROR',
  VALIDATION_ERROR: 'VALIDATION_ERROR',
  INSUFFICIENT_STOCK: 'INSUFFICIENT_STOCK',
  STOCK_BELOW_ZERO: 'STOCK_BELOW_ZERO',
  PRODUCT_UNAVAILABLE: 'PRODUCT_UNAVAILABLE',
  PRODUCT_NOT_FOUND: 'PRODUCT_NOT_FOUND',
  SERVICE_BUSY: 'SERVICE_BUSY',
  INTERNAL_ERROR: 'INTERNAL_ERROR',
  PRICE_CHANGED: 'PRICE_CHANGED',
  PROPOSAL_EXPIRED: 'PROPOSAL_EXPIRED',
  PROPOSAL_CANCELLED: 'PROPOSAL_CANCELLED',
  PROPOSAL_ALREADY_CONFIRMED: 'PROPOSAL_ALREADY_CONFIRMED',
  CHAT_RATE_LIMITED: 'CHAT_RATE_LIMITED',
  CHAT_UNAVAILABLE: 'CHAT_UNAVAILABLE',
} as const;

const NETWORK_MESSAGE = "Can't reach the server. Check your connection and try again.";
const SERVER_MESSAGE = 'Something went wrong on our side. Please try again.';
const BUSY_MESSAGE = 'The shop is very busy right now. Please try again in a moment.';
const GENERIC_MESSAGE = 'Something went wrong. Please try again.';
const SERVER_ERROR_STATUS = 500;
const SERVICE_UNAVAILABLE_STATUS = 503;

export function toApiError(error: unknown): ApiError {
  if (!(error instanceof HttpErrorResponse)) {
    return { status: 0, code: ApiErrorCode.UNKNOWN_ERROR, message: GENERIC_MESSAGE };
  }
  if (error.status === 0) {
    return { status: 0, code: ApiErrorCode.NETWORK_ERROR, message: NETWORK_MESSAGE };
  }

  const body: unknown = error.error;
  if (isErrorBody(body)) {
    return {
      status: error.status,
      code: body.code,
      message: friendlyServerMessage(error.status) ?? body.message,
      ...(body.details !== undefined && { details: body.details }),
    };
  }
  return {
    status: error.status,
    code: ApiErrorCode.UNKNOWN_ERROR,
    message: friendlyServerMessage(error.status) ?? GENERIC_MESSAGE,
  };
}

/** Reads a numeric field from error details, e.g. `available` on INSUFFICIENT_STOCK. */
export function detailNumber(error: ApiError, key: string): number | undefined {
  const value = detailValue(error, key);
  return typeof value === 'number' ? value : undefined;
}

export function detailString(error: ApiError, key: string): string | undefined {
  const value = detailValue(error, key);
  return typeof value === 'string' ? value : undefined;
}

/**
 * VALIDATION_ERROR details are `[{ field, messages }]` (architecture §5).
 * Returns the first message per field so a form can show it on the matching control.
 */
export function validationFieldErrors(error: ApiError): Record<string, string> {
  if (error.code !== ApiErrorCode.VALIDATION_ERROR || !Array.isArray(error.details)) {
    return {};
  }
  const result: Record<string, string> = {};
  for (const entry of error.details as unknown[]) {
    if (typeof entry !== 'object' || entry === null) continue;
    const { field, messages } = entry as Record<string, unknown>;
    if (typeof field !== 'string' || !Array.isArray(messages)) continue;
    const first: unknown = messages[0];
    if (typeof first === 'string' && !(field in result)) {
      result[field] = first;
    }
  }
  return result;
}

function detailValue(error: ApiError, key: string): unknown {
  const { details } = error;
  if (typeof details !== 'object' || details === null || Array.isArray(details)) {
    return undefined;
  }
  return (details as Record<string, unknown>)[key];
}

function isErrorBody(body: unknown): body is { code: string; message: string; details?: unknown } {
  if (typeof body !== 'object' || body === null) {
    return false;
  }
  const { code, message } = body as Record<string, unknown>;
  return typeof code === 'string' && typeof message === 'string';
}

/** 5xx bodies are deliberately generic on the API; show a friendlier, consistent text. */
function friendlyServerMessage(status: number): string | undefined {
  if (status === SERVICE_UNAVAILABLE_STATUS) return BUSY_MESSAGE;
  if (status >= SERVER_ERROR_STATUS) return SERVER_MESSAGE;
  return undefined;
}
