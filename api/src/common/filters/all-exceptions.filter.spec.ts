import {
  BadRequestException,
  HttpStatus,
  InternalServerErrorException,
  Logger,
  NotFoundException,
  type ArgumentsHost,
} from '@nestjs/common';
import { ValidationPipe } from '@nestjs/common';
import { IsEmail } from 'class-validator';
import {
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '../errors/app-error.js';
import { toFieldErrors } from '../errors/validation-errors.js';
import {
  AllExceptionsFilter,
  type ErrorResponseBody,
} from './all-exceptions.filter.js';

interface Captured {
  status?: number;
  body?: ErrorResponseBody;
}

function run(exception: unknown): Captured {
  const captured: Captured = {};
  const response = {
    status(code: number) {
      captured.status = code;
      return this;
    },
    json(body: ErrorResponseBody) {
      captured.body = body;
      return this;
    },
  };
  const host = {
    switchToHttp: () => ({
      getRequest: () => ({ method: 'GET', url: '/boom' }),
      getResponse: () => response,
    }),
  } as unknown as ArgumentsHost;
  new AllExceptionsFilter().catch(exception, host);
  return captured;
}

class EmailDto {
  @IsEmail()
  email!: string;
}

describe('AllExceptionsFilter', () => {
  beforeEach(() => {
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('maps an AppError to its status, code and message', () => {
    expect(run(new ForbiddenError())).toEqual({
      status: HttpStatus.FORBIDDEN,
      body: {
        code: 'FORBIDDEN',
        message: 'You do not have permission to perform this action',
      },
    });
    expect(run(new NotFoundError('Order not found')).body).toEqual({
      code: 'NOT_FOUND',
      message: 'Order not found',
    });
  });

  it('maps a ValidationPipe failure to 400 VALIDATION_ERROR with field details', async () => {
    const pipe = new ValidationPipe({
      exceptionFactory: (errors) => new ValidationError(toFieldErrors(errors)),
    });
    const error: unknown = await pipe
      .transform({ email: 'nope' }, { type: 'body', metatype: EmailDto })
      .catch((e: unknown) => e);

    const { status, body } = run(error);
    expect(status).toBe(HttpStatus.BAD_REQUEST);
    expect(body?.code).toBe('VALIDATION_ERROR');
    expect(body?.details).toEqual([
      { field: 'email', messages: ['email must be an email'] },
    ]);
  });

  it('maps a Nest HttpException (unknown route) to 404 NOT_FOUND in the error shape', () => {
    expect(run(new NotFoundException('Cannot GET /nope'))).toEqual({
      status: HttpStatus.NOT_FOUND,
      body: { code: 'NOT_FOUND', message: 'Cannot GET /nope' },
    });
  });

  it('maps a plain Nest BadRequestException to 400 VALIDATION_ERROR', () => {
    expect(run(new BadRequestException('Unexpected token in JSON'))).toEqual({
      status: HttpStatus.BAD_REQUEST,
      body: { code: 'VALIDATION_ERROR', message: 'Unexpected token in JSON' },
    });
  });

  it('maps an unknown error to 500 INTERNAL_ERROR without leaking the message or stack', () => {
    const error = new Error('connection refused at db:5432');
    const { status, body } = run(error);

    expect(status).toBe(HttpStatus.INTERNAL_SERVER_ERROR);
    expect(body).toEqual({
      code: 'INTERNAL_ERROR',
      message: 'An unexpected error occurred',
    });
    const serialized = JSON.stringify(body);
    expect(serialized).not.toContain('connection refused');
    expect(serialized).not.toContain('at ');
  });

  it('treats a 5xx HttpException as INTERNAL_ERROR and logs it with method and path', () => {
    const logSpy = vi
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);
    const { status, body } = run(
      new InternalServerErrorException('secret detail'),
    );

    expect(status).toBe(HttpStatus.INTERNAL_SERVER_ERROR);
    expect(body?.code).toBe('INTERNAL_ERROR');
    expect(logSpy).toHaveBeenCalledWith('GET /boom failed', expect.any(String));
  });

  it('does not log client errors', () => {
    const logSpy = vi
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);
    run(new NotFoundError());
    expect(logSpy).not.toHaveBeenCalled();
  });
});
