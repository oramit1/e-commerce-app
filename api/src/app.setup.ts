import { ValidationPipe, type INestApplication } from '@nestjs/common';

export const WEB_ORIGIN = 'http://localhost:4200';

/** Shared by main.ts and e2e tests so tests exercise the same pipeline as production. */
export function configureApp(app: INestApplication): void {
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
  app.enableCors({ origin: WEB_ORIGIN });
}
