import { ParseUUIDPipe } from '@nestjs/common';
import { ValidationError } from '../errors/app-error.js';

/** A path parameter must be a UUID; otherwise a 400 in our error shape instead of Nest's default body. */
export function uuidPipe(field: string): ParseUUIDPipe {
  return new ParseUUIDPipe({
    exceptionFactory: () =>
      new ValidationError([{ field, messages: [`${field} must be a UUID`] }]),
  });
}
