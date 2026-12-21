import Joi from 'joi';

/** Per API instance; keep instances x pool max below Postgres max_connections. */
export const DEFAULT_DB_POOL_MAX = 10;
const MAX_DB_POOL_MAX = 100;

export interface EnvVars {
  DB_HOST: string;
  DB_PORT: number;
  DB_USER: string;
  DB_PASSWORD: string;
  DB_NAME: string;
  DB_POOL_MAX: number;
  JWT_SECRET: string;
  JWT_EXPIRES_IN: string;
  API_PORT: number;
}

export const envSchema = Joi.object<EnvVars, true>({
  DB_HOST: Joi.string().required(),
  DB_PORT: Joi.number().port().required(),
  DB_USER: Joi.string().required(),
  DB_PASSWORD: Joi.string().required(),
  DB_NAME: Joi.string().required(),
  DB_POOL_MAX: Joi.number()
    .integer()
    .min(1)
    .max(MAX_DB_POOL_MAX)
    .default(DEFAULT_DB_POOL_MAX),
  JWT_SECRET: Joi.string().min(16).required(),
  JWT_EXPIRES_IN: Joi.string().required(),
  API_PORT: Joi.number().port().required(),
});

/** Fails fast with every problem listed, so a misconfigured env never boots half-way. */
export function validateEnv(raw: Record<string, unknown>): EnvVars {
  const { error, value } = envSchema.validate(raw, {
    abortEarly: false,
    allowUnknown: true,
  });
  if (error) {
    throw new Error(`Invalid environment configuration: ${error.message}`);
  }
  return value;
}
