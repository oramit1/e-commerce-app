import type {
  LlmClient,
  LlmRequest,
  LlmResult,
  LlmStreamChunk,
} from './llm-client.js';
import { LlmTimeoutError } from './llm-errors.js';

export const MOCK_DEFAULT_REPLY =
  'The assistant is running in mock mode (LLM_PROVIDER=mock).';

/** An exact chunk sequence for one call; an Error in it is thrown at that point (mid-stream). */
export interface MockStream {
  chunks: (LlmStreamChunk | Error)[];
}

/** One model call: a whole result (streamed as one chunk), an error before any chunk, or a stream. */
export type MockScriptStep = LlmResult | Error | MockStream;

/**
 * Deterministic stand-in for the model: answers from a script (one step per call, in order) and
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

  async *generateStream(
    request: LlmRequest,
    signal: AbortSignal,
  ): AsyncGenerator<LlmStreamChunk> {
    // A snapshot: the caller keeps appending to its history after this call.
    this.requests.push(structuredClone(request));
    for (const chunk of toChunks(this.script.shift())) {
      if (signal.aborted) {
        throw new LlmTimeoutError();
      }
      if (chunk instanceof Error) {
        throw chunk;
      }
      yield chunk;
    }
  }
}

function toChunks(
  step: MockScriptStep | undefined,
): (LlmStreamChunk | Error)[] {
  if (step === undefined) {
    return [
      { type: 'text', text: MOCK_DEFAULT_REPLY },
      { type: 'usage', usage: { totalTokens: 0 } },
    ];
  }
  if (step instanceof Error) {
    return [step];
  }
  if ('chunks' in step) {
    return step.chunks;
  }
  const usage: LlmStreamChunk = { type: 'usage', usage: step.usage };
  return step.type === 'text'
    ? [{ type: 'text', text: step.text }, usage]
    : [
        {
          type: 'tool_calls',
          calls: step.calls,
          ...(step.providerData === undefined
            ? {}
            : { providerData: step.providerData }),
        },
        usage,
      ];
}
