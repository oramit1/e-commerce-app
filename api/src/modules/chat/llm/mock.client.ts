import type { LlmClient, LlmRequest, LlmResult } from './llm-client.js';
import { LlmTimeoutError } from './llm-errors.js';

export const MOCK_DEFAULT_REPLY =
  'The assistant is running in mock mode (LLM_PROVIDER=mock).';

export type MockScriptStep = LlmResult | Error;

/**
 * Deterministic stand-in for the model: answers from a script (results or errors, in order) and
 * records every request, so tests can assert exactly what would have been sent to a provider.
 * With an empty script it answers a fixed text, so local work runs without a key or quota.
 */
export class MockLlmClient implements LlmClient {
  readonly requests: LlmRequest[] = [];
  private readonly script: MockScriptStep[];

  constructor(script: readonly MockScriptStep[] = []) {
    this.script = [...script];
  }

  /** Appends steps; e2e tests share one instance across requests. */
  enqueue(...steps: MockScriptStep[]): void {
    this.script.push(...steps);
  }

  reset(): void {
    this.script.length = 0;
    this.requests.length = 0;
  }

  generate(request: LlmRequest, signal: AbortSignal): Promise<LlmResult> {
    // A snapshot: the caller keeps appending to its history after this call.
    this.requests.push(structuredClone(request));
    if (signal.aborted) {
      return Promise.reject(new LlmTimeoutError());
    }
    const step = this.script.shift();
    if (step === undefined) {
      return Promise.resolve({
        type: 'text',
        text: MOCK_DEFAULT_REPLY,
        usage: { totalTokens: 0 },
      });
    }
    return step instanceof Error ? Promise.reject(step) : Promise.resolve(step);
  }
}
