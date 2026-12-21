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
