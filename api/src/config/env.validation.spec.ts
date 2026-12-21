import { validateEnv } from './env.validation.js';

const base = {
  DB_HOST: 'localhost',
  DB_PORT: '5434',
  DB_USER: 'shop',
  DB_PASSWORD: 'shop',
  DB_NAME: 'shop',
  JWT_SECRET: 'a-test-secret-of-16+',
  JWT_EXPIRES_IN: '1h',
  API_PORT: '3000',
};

describe('validateEnv: LLM settings', () => {
  it('defaults to the mock provider with no Gemini settings', () => {
    const env = validateEnv(base);
    expect(env.LLM_PROVIDER).toBe('mock');
    expect(env.GEMINI_API_KEY).toBeUndefined();
  });

  it('accepts the empty values copied from .env.example when using the mock', () => {
    const env = validateEnv({
      ...base,
      LLM_PROVIDER: 'mock',
      GEMINI_API_KEY: '',
      GEMINI_MODEL: '',
    });
    expect(env.GEMINI_API_KEY).toBeUndefined();
    expect(env.GEMINI_MODEL).toBeUndefined();
  });

  it.each([
    ['the key', { GEMINI_MODEL: 'model-id' }],
    ['the model', { GEMINI_API_KEY: 'key' }],
    ['an empty key', { GEMINI_API_KEY: '', GEMINI_MODEL: 'model-id' }],
  ])('requires %s when the provider is gemini', (_label, extra) => {
    expect(() =>
      validateEnv({ ...base, LLM_PROVIDER: 'gemini', ...extra }),
    ).toThrow(/GEMINI_/);
  });

  it('accepts gemini with a key and a model', () => {
    const env = validateEnv({
      ...base,
      LLM_PROVIDER: 'gemini',
      GEMINI_API_KEY: 'key',
      GEMINI_MODEL: 'model-id',
    });
    expect(env.LLM_PROVIDER).toBe('gemini');
  });

  it('rejects an unknown provider', () => {
    expect(() => validateEnv({ ...base, LLM_PROVIDER: 'openai' })).toThrow(
      /LLM_PROVIDER/,
    );
  });
});

describe('validateEnv: chat timeouts', () => {
  it('defaults to 30 s per model call and 60 s per turn', () => {
    const env = validateEnv(base);
    expect(env.LLM_CALL_TIMEOUT_MS).toBe(30_000);
    expect(env.CHAT_TURN_BUDGET_MS).toBe(60_000);
  });

  it('reads numeric strings from the environment', () => {
    const env = validateEnv({
      ...base,
      LLM_CALL_TIMEOUT_MS: '45000',
      CHAT_TURN_BUDGET_MS: '90000',
    });
    expect(env.LLM_CALL_TIMEOUT_MS).toBe(45_000);
    expect(env.CHAT_TURN_BUDGET_MS).toBe(90_000);
  });

  it.each([
    ['LLM_CALL_TIMEOUT_MS', 'abc'],
    ['LLM_CALL_TIMEOUT_MS', '-1'],
    ['LLM_CALL_TIMEOUT_MS', '0'],
    ['LLM_CALL_TIMEOUT_MS', '1.5'],
    ['CHAT_TURN_BUDGET_MS', 'soon'],
    ['CHAT_TURN_BUDGET_MS', '-60000'],
  ])('rejects %s=%s', (name, value) => {
    expect(() => validateEnv({ ...base, [name]: value })).toThrow(
      new RegExp(name),
    );
  });
});
