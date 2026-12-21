import {
  ApiError,
  FinishReason,
  GoogleGenAI,
  ThinkingLevel,
  type Content,
  type FunctionDeclaration,
  type GenerateContentResponse,
  type Part,
} from '@google/genai';
import type {
  LlmClient,
  LlmMessage,
  LlmRequest,
  LlmResult,
  ToolCall,
  ToolDeclaration,
} from './llm-client.js';
import {
  LlmBlockedError,
  LlmError,
  LlmRateLimitedError,
  LlmTimeoutError,
  LlmUnavailableError,
} from './llm-errors.js';

/**
 * The only file that imports the Gemini SDK (@google/genai 3.x, generateContent API).
 * - Tools are plain function declarations, so the SDK's automatic function calling stays off:
 *   our ChatService runs the loop and validates every call.
 * - No `retryOptions`: the SDK then makes exactly one HTTP attempt, so our timeout is the real
 *   deadline and a 429 is never retried behind our back (it would burn quota).
 * - Gemini 3 returns thought signatures on the model's parts; they must go back unchanged in the
 *   next request of the same loop. We keep the model's whole Content as opaque `providerData`
 *   and replay it as-is, exactly like the SDK's own loop does.
 * - Thinking is set to the lowest level the model accepts (see minThinkingLevel): chat turns are
 *   short tool lookups, and every round of thinking adds latency against our deadlines.
 */
export class GeminiLlmClient implements LlmClient {
  private readonly ai: GoogleGenAI;
  private readonly thinkingLevel: ThinkingLevel | undefined;

  constructor(
    apiKey: string,
    private readonly model: string,
  ) {
    this.ai = new GoogleGenAI({ apiKey });
    this.thinkingLevel = minThinkingLevel(model);
  }

  async generate(request: LlmRequest, signal: AbortSignal): Promise<LlmResult> {
    let response: GenerateContentResponse;
    try {
      response = await this.ai.models.generateContent({
        model: this.model,
        contents: toGeminiContents(request.messages),
        config: {
          systemInstruction: request.system,
          tools: [
            { functionDeclarations: request.tools.map(toFunctionDeclaration) },
          ],
          abortSignal: signal,
          ...(this.thinkingLevel
            ? { thinkingConfig: { thinkingLevel: this.thinkingLevel } }
            : {}),
        },
      });
    } catch (error) {
      throw toLlmError(error, signal);
    }
    return toLlmResult(response);
  }
}

/**
 * The lowest thinking level a model accepts, per the Gemini thinking docs (checked 2026-12-21,
 * aistudio.google.com/docs/thinking): Gemini 3.x Flash and Flash-Lite accept `minimal`
 * ("near-off"; thinking can't be fully turned off on 3.x), except gemini-3.8-flash and the
 * 3.x Pro models, whose lowest is `low` (`minimal` returns an error). Other families
 * (2.x thinking budgets, Gemini 4) get no setting, so the model's default applies.
 */
export function minThinkingLevel(model: string): ThinkingLevel | undefined {
  const id = model.replace(/^models\//, '');
  if (!id.startsWith('gemini-3')) {
    return undefined;
  }
  if (id.startsWith('gemini-3.8-flash') || id.includes('-pro')) {
    return ThinkingLevel.LOW;
  }
  return ThinkingLevel.MINIMAL;
}

export function toFunctionDeclaration(
  tool: ToolDeclaration,
): FunctionDeclaration {
  return {
    name: tool.name,
    description: tool.description,
    parametersJsonSchema: tool.parameters,
  };
}

/** Our roles → Gemini's: assistant → model; tool results → one user Content of functionResponse parts. */
export function toGeminiContents(messages: readonly LlmMessage[]): Content[] {
  return messages.map((message): Content => {
    switch (message.role) {
      case 'user':
        return { role: 'user', parts: [{ text: message.text }] };
      case 'tool':
        return {
          role: 'user',
          parts: message.results.map((result): Part => ({
            functionResponse: {
              ...(result.callId === undefined ? {} : { id: result.callId }),
              name: result.name,
              response: result.response,
            },
          })),
        };
      case 'assistant':
        if ('text' in message) {
          return { role: 'model', parts: [{ text: message.text }] };
        }
        return (
          asModelContent(message.providerData) ?? {
            role: 'model',
            parts: message.toolCalls.map(toFunctionCallPart),
          }
        );
    }
  });
}

/** The safety-related finish reasons; any of them means the answer must not be shown. */
const BLOCKING_FINISH_REASONS: ReadonlySet<string> = new Set([
  FinishReason.SAFETY,
  FinishReason.RECITATION,
  FinishReason.BLOCKLIST,
  FinishReason.PROHIBITED_CONTENT,
  FinishReason.SPII,
  FinishReason.IMAGE_SAFETY,
  FinishReason.IMAGE_PROHIBITED_CONTENT,
]);

export function toLlmResult(response: GenerateContentResponse): LlmResult {
  const usage = { totalTokens: response.usageMetadata?.totalTokenCount ?? 0 };
  const blockReason = response.promptFeedback?.blockReason;
  if (blockReason) {
    throw new LlmBlockedError(`prompt: ${blockReason}`);
  }
  const candidate = response.candidates?.[0];
  const finishReason = candidate?.finishReason;
  if (finishReason && BLOCKING_FINISH_REASONS.has(finishReason)) {
    throw new LlmBlockedError(finishReason);
  }
  const parts = candidate?.content?.parts ?? [];

  const calls = parts.flatMap((part): ToolCall[] =>
    part.functionCall?.name
      ? [
          {
            ...(part.functionCall.id ? { id: part.functionCall.id } : {}),
            name: part.functionCall.name,
            args: part.functionCall.args ?? {},
          },
        ]
      : [],
  );
  if (calls.length > 0) {
    return {
      type: 'tool_calls',
      calls,
      usage,
      providerData: candidate?.content,
    };
  }

  // Thought parts are the model's reasoning, never part of the answer.
  const text = parts
    .filter((part) => !part.thought && typeof part.text === 'string')
    .map((part) => part.text)
    .join('')
    .trim();
  if (!text) {
    throw new LlmBlockedError(`empty: ${finishReason ?? 'no candidate'}`);
  }
  return { type: 'text', text, usage };
}

/** Our own abort means our timeout fired, whatever the SDK threw. */
export function toLlmError(error: unknown, signal: AbortSignal): LlmError {
  if (signal.aborted) {
    return new LlmTimeoutError();
  }
  if (error instanceof LlmError) {
    return error;
  }
  if (error instanceof ApiError) {
    if (error.status === 429) {
      return new LlmRateLimitedError();
    }
    if (error.status === 408) {
      return new LlmTimeoutError();
    }
    return new LlmUnavailableError(error.status);
  }
  return new LlmUnavailableError();
}

function toFunctionCallPart(call: ToolCall): Part {
  return {
    functionCall: {
      ...(call.id === undefined ? {} : { id: call.id }),
      name: call.name,
      args: isRecord(call.args) ? call.args : {},
    },
  };
}

/** providerData is only ever the model Content this client returned; anything else is ignored. */
function asModelContent(value: unknown): Content | undefined {
  if (isRecord(value) && value.role === 'model' && Array.isArray(value.parts)) {
    return value as Content;
  }
  return undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
