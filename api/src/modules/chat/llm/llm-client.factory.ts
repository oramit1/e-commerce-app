import type { AppConfig } from '../../../config/configuration.js';
import { GeminiLlmClient } from './gemini.client.js';
import type { LlmClient } from './llm-client.js';
import { MockLlmClient } from './mock.client.js';

/** Picks the implementation from LLM_PROVIDER. Env validation guarantees the Gemini settings. */
export function createLlmClient(llm: AppConfig['llm']): LlmClient {
  if (llm.provider === 'mock') {
    return new MockLlmClient();
  }
  if (!llm.apiKey || !llm.model) {
    throw new Error(
      'GEMINI_API_KEY and GEMINI_MODEL are required for LLM_PROVIDER=gemini',
    );
  }
  return new GeminiLlmClient(llm.apiKey, llm.model);
}
