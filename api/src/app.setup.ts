import { ValidationPipe, type INestApplication } from '@nestjs/common';
import { ValidationError } from './common/errors/app-error.js';
import { toFieldErrors } from './common/errors/validation-errors.js';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter.js';

export const WEB_ORIGIN = 'http://localhost:4200';

/** Shared by main.ts and e2e tests so tests exercise the same pipeline as production. */
export function configureApp(app: INestApplication): void {
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      exceptionFactory: (errors) => new ValidationError(toFieldErrors(errors)),
    }),
  );
  app.useGlobalFilters(new AllExceptionsFilter());
  app.enableCors({ origin: WEB_ORIGIN });
}
