import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ROOT_ENV_FILE, toAppConfig } from './configuration.js';
import { validateEnv } from './env.validation.js';

export const APP_CONFIG = 'app';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: ROOT_ENV_FILE,
      validate: validateEnv,
      load: [() => ({ [APP_CONFIG]: toAppConfig(validateEnv(process.env)) })],
    }),
  ],
})
export class AppConfigModule {}
