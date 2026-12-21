import { HttpStatus } from '@nestjs/common';
import { ErrorCode } from './error-code.js';

export type ErrorDetails = Record<string, unknown> | readonly unknown[];

/** Domain errors carry their own code and status; the global filter turns them into the API error shape. */
export abstract class AppError extends Error {
  abstract readonly code: string;
  abstract readonly httpStatus: HttpStatus;

  constructor(
    message: string,
    readonly details?: ErrorDetails,
  ) {
    super(message);
    this.name = new.target.name;
  }
}

export interface FieldError {
  field: string;
  messages: string[];
}

export class ValidationError extends AppError {
  readonly code = ErrorCode.VALIDATION_ERROR;
  readonly httpStatus = HttpStatus.BAD_REQUEST;

  constructor(fieldErrors: FieldError[]) {
    super('Request validation failed', fieldErrors);
  }
}

export class UnauthorizedError extends AppError {
  readonly code = ErrorCode.UNAUTHORIZED;
  readonly httpStatus = HttpStatus.UNAUTHORIZED;

  constructor(message = 'Authentication required') {
    super(message);
  }
}

export class ForbiddenError extends AppError {
  readonly code = ErrorCode.FORBIDDEN;
  readonly httpStatus = HttpStatus.FORBIDDEN;

  constructor(message = 'You do not have permission to perform this action') {
    super(message);
  }
}

export class NotFoundError extends AppError {
  readonly code = ErrorCode.NOT_FOUND;
  readonly httpStatus = HttpStatus.NOT_FOUND;

  constructor(message = 'Resource not found') {
    super(message);
  }
}

export class InvalidCursorError extends AppError {
  readonly code = ErrorCode.INVALID_CURSOR;
  readonly httpStatus = HttpStatus.BAD_REQUEST;

  constructor(message = 'Invalid pagination cursor') {
    super(message);
  }
}

export interface StockBelowZeroDetails {
  productId: string;
  currentStock: number;
  delta: number;
}

export class StockBelowZeroError extends AppError {
  readonly code = ErrorCode.STOCK_BELOW_ZERO;
  readonly httpStatus = HttpStatus.CONFLICT;

  constructor(details: StockBelowZeroDetails) {
    super('Stock adjustment would make stock negative', { ...details });
  }
}

export class ProductNotFoundError extends AppError {
  readonly code = ErrorCode.PRODUCT_NOT_FOUND;
  readonly httpStatus = HttpStatus.NOT_FOUND;

  constructor(productId: string) {
    super('Product not found', { productId });
  }
}

export class ProductUnavailableError extends AppError {
  readonly code = ErrorCode.PRODUCT_UNAVAILABLE;
  readonly httpStatus = HttpStatus.CONFLICT;

  constructor(productId: string) {
    super('Product is no longer available', { productId });
  }
}

export interface InsufficientStockDetails {
  productId: string;
  requested: number;
  available: number;
}

export class InsufficientStockError extends AppError {
  readonly code = ErrorCode.INSUFFICIENT_STOCK;
  readonly httpStatus = HttpStatus.CONFLICT;

  constructor(details: InsufficientStockDetails) {
    super('Not enough stock for this product', { ...details });
  }
}

export class ProposalExpiredError extends AppError {
  readonly code = ErrorCode.PROPOSAL_EXPIRED;
  readonly httpStatus = HttpStatus.CONFLICT;

  constructor() {
    super('This proposal has expired, please ask for a new one');
  }
}

export class ProposalCancelledError extends AppError {
  readonly code = ErrorCode.PROPOSAL_CANCELLED;
  readonly httpStatus = HttpStatus.CONFLICT;

  constructor() {
    super('This proposal was cancelled');
  }
}

export class ProposalAlreadyConfirmedError extends AppError {
  readonly code = ErrorCode.PROPOSAL_ALREADY_CONFIRMED;
  readonly httpStatus = HttpStatus.CONFLICT;

  constructor() {
    super('This proposal was already confirmed');
  }
}

export interface PriceChangedDetails {
  productId: string;
  oldPriceCents: number;
  newPriceCents: number;
}

export class PriceChangedError extends AppError {
  readonly code = ErrorCode.PRICE_CHANGED;
  readonly httpStatus = HttpStatus.CONFLICT;

  constructor(details: PriceChangedDetails) {
    super('The price of a product changed since the proposal', { ...details });
  }
}

export class ChatRateLimitedError extends AppError {
  readonly code = ErrorCode.CHAT_RATE_LIMITED;
  readonly httpStatus = HttpStatus.TOO_MANY_REQUESTS;

  constructor(retryAfterSeconds: number) {
    super('Too many messages, please wait a moment', { retryAfterSeconds });
  }
}

/** The LLM failed (timeout, quota, outage, safety block). The rest of the API is unaffected. */
export class ChatUnavailableError extends AppError {
  readonly code = ErrorCode.CHAT_UNAVAILABLE;
  readonly httpStatus = HttpStatus.SERVICE_UNAVAILABLE;

  constructor(
    message = 'The assistant is unavailable right now, please try again in a moment',
  ) {
    super(message);
  }
}

export class ServiceBusyError extends AppError {
  readonly code = ErrorCode.SERVICE_BUSY;
  readonly httpStatus = HttpStatus.SERVICE_UNAVAILABLE;

  constructor() {
    super('The service is busy, please try again');
  }
}
