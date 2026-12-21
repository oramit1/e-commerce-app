import {
  Catch,
  HttpException,
  HttpStatus,
  Logger,
  type ArgumentsHost,
  type ExceptionFilter,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { AppError, type ErrorDetails } from '../errors/app-error.js';
import { ErrorCode } from '../errors/error-code.js';

export interface ErrorResponseBody {
  code: string;
  message: string;
  details?: ErrorDetails;
}

interface MappedError {
  status: number;
  body: ErrorResponseBody;
}

const INTERNAL_ERROR_MESSAGE = 'An unexpected error occurred';

const CODE_BY_STATUS: Readonly<Partial<Record<number, ErrorCode>>> = {
  [HttpStatus.BAD_REQUEST]: ErrorCode.VALIDATION_ERROR,
  [HttpStatus.UNAUTHORIZED]: ErrorCode.UNAUTHORIZED,
  [HttpStatus.FORBIDDEN]: ErrorCode.FORBIDDEN,
  [HttpStatus.NOT_FOUND]: ErrorCode.NOT_FOUND,
};

/** Every error leaves the API as { code, message, details? }. Stack traces never reach the client. */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const request = http.getRequest<Request>();
    const response = http.getResponse<Response>();

    const { status, body } = this.map(exception);
    if (status >= HttpStatus.INTERNAL_SERVER_ERROR) {
      this.logger.error(
        `${request.method} ${request.url} failed`,
        exception instanceof Error ? exception.stack : String(exception),
      );
    }
    response.status(status).json(body);
  }

  map(exception: unknown): MappedError {
    if (exception instanceof AppError) {
      return {
        status: exception.httpStatus,
        body: {
          code: exception.code,
          message: exception.message,
          ...(exception.details !== undefined && {
            details: exception.details,
          }),
        },
      };
    }

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      if (status >= HttpStatus.INTERNAL_SERVER_ERROR) {
        return internalError();
      }
      return {
        status,
        body: {
          code: CODE_BY_STATUS[status] ?? httpStatusToCode(status),
          message: httpExceptionMessage(exception),
        },
      };
    }

    return internalError();
  }
}

function internalError(): MappedError {
  return {
    status: HttpStatus.INTERNAL_SERVER_ERROR,
    body: { code: ErrorCode.INTERNAL_ERROR, message: INTERNAL_ERROR_MESSAGE },
  };
}

/** Falls back to the status name, e.g. 405 → METHOD_NOT_ALLOWED. */
function httpStatusToCode(status: number): string {
  const name: unknown = HttpStatus[status];
  return typeof name === 'string' ? name : ErrorCode.INTERNAL_ERROR;
}

function httpExceptionMessage(exception: HttpException): string {
  const response = exception.getResponse();
  if (typeof response === 'string') {
    return response;
  }
  if (
    typeof response === 'object' &&
    response !== null &&
    'message' in response
  ) {
    const { message } = response;
    if (typeof message === 'string') {
      return message;
    }
    if (Array.isArray(message)) {
      return message
        .filter((m): m is string => typeof m === 'string')
        .join('; ');
    }
  }
  return exception.message;
}
