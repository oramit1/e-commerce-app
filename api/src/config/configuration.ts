import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  validateEnv,
  type EnvVars,
  type LlmProvider,
} from './env.validation.js';

/** The single .env lives at the repo root, shared with docker compose. */
export const ROOT_ENV_FILE = resolve(import.meta.dirname, '../../../.env');

export interface AppConfig {
  api: { port: number };
  db: {
    host: string;
    port: number;
    user: string;
    password: string;
    name: string;
    poolMax: number;
  };
  jwt: { secret: string; expiresIn: string };
  /** apiKey and model are set whenever provider is 'gemini' (enforced by env validation). */
  llm: {
    provider: LlmProvider;
    apiKey?: string;
    model?: string;
    /** Deadline for one model call. */
    callTimeoutMs: number;
    /** Deadline for a whole /chat turn (all rounds and tools). */
    turnBudgetMs: number;
  };
}

export function toAppConfig(env: EnvVars): AppConfig {
  return {
    api: { port: env.API_PORT },
    db: {
      host: env.DB_HOST,
      port: env.DB_PORT,
      user: env.DB_USER,
      password: env.DB_PASSWORD,
      name: env.DB_NAME,
      poolMax: env.DB_POOL_MAX,
    },
    jwt: { secret: env.JWT_SECRET, expiresIn: env.JWT_EXPIRES_IN },
    llm: {
      provider: env.LLM_PROVIDER,
      apiKey: env.GEMINI_API_KEY,
      model: env.GEMINI_MODEL,
      callTimeoutMs: env.LLM_CALL_TIMEOUT_MS,
      turnBudgetMs: env.CHAT_TURN_BUDGET_MS,
    },
  };
}

/**
 * For entry points outside Nest (TypeORM CLI, seed). Variables already set in the
 * environment win over .env, so tests can point DB_NAME at the test database.
 */
export function loadAppConfig(): AppConfig {
  if (existsSync(ROOT_ENV_FILE)) {
    process.loadEnvFile(ROOT_ENV_FILE);
  }
  return toAppConfig(validateEnv(process.env));
}
