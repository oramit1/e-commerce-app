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
