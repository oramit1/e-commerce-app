import { ParseUUIDPipe } from '@nestjs/common';
import { ValidationError } from '../../common/errors/app-error.js';

/** `:id` must be a UUID; otherwise a 400 in our error shape instead of Nest's default body. */
export const ProductIdPipe = new ParseUUIDPipe({
  exceptionFactory: () =>
    new ValidationError([{ field: 'id', messages: ['id must be a UUID'] }]),
});
