import Joi from 'joi';

/** Per API instance; keep instances x pool max below Postgres max_connections. */
export const DEFAULT_DB_POOL_MAX = 10;
const MAX_DB_POOL_MAX = 100;

export const LLM_PROVIDERS = ['gemini', 'mock'] as const;
export type LlmProvider = (typeof LLM_PROVIDERS)[number];
/** Tests and local work run without a key; Gemini is opt-in. */
export const DEFAULT_LLM_PROVIDER: LlmProvider = 'mock';
/** One model call (one round of the chat loop). */
export const DEFAULT_LLM_CALL_TIMEOUT_MS = 30_000;
/** A whole /chat turn: every model call and tool run together. */
export const DEFAULT_CHAT_TURN_BUDGET_MS = 60_000;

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
  LLM_PROVIDER: LlmProvider;
  GEMINI_API_KEY?: string;
  GEMINI_MODEL?: string;
  LLM_CALL_TIMEOUT_MS: number;
  CHAT_TURN_BUDGET_MS: number;
}

const positiveMs = (fallback: number) =>
  Joi.number().integer().min(1).default(fallback);

/** An empty value (as copied from .env.example) counts as unset; Gemini needs both, see validateEnv. */
const geminiSetting = Joi.string().empty('').optional();
const REQUIRED_FOR_GEMINI = ['GEMINI_API_KEY', 'GEMINI_MODEL'] as const;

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
  LLM_PROVIDER: Joi.string()
    .valid(...LLM_PROVIDERS)
    .default(DEFAULT_LLM_PROVIDER),
  GEMINI_API_KEY: geminiSetting,
  GEMINI_MODEL: geminiSetting,
  LLM_CALL_TIMEOUT_MS: positiveMs(DEFAULT_LLM_CALL_TIMEOUT_MS),
  CHAT_TURN_BUDGET_MS: positiveMs(DEFAULT_CHAT_TURN_BUDGET_MS),
});

/** Fails fast with every problem listed, so a misconfigured env never boots half-way. */
export function validateEnv(raw: Record<string, unknown>): EnvVars {
  const { error, value } = envSchema.validate(raw, {
    abortEarly: false,
    allowUnknown: true,
  });
  const problems = [
    ...(error ? [error.message] : []),
    ...missingGeminiSettings(value),
  ];
  if (problems.length > 0) {
    throw new Error(
      `Invalid environment configuration: ${problems.join('. ')}`,
    );
  }
  return value;
}

function missingGeminiSettings(env: EnvVars): string[] {
  if (env.LLM_PROVIDER !== 'gemini') {
    return [];
  }
  return REQUIRED_FOR_GEMINI.filter((name) => env[name] === undefined).map(
    (name) => `"${name}" is required when LLM_PROVIDER=gemini`,
  );
}
