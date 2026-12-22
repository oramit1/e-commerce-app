import {
  ApiError,
  FinishReason,
  GoogleGenAI,
  ThinkingLevel,
  type Content,
  type FunctionDeclaration,
  type GenerateContentParameters,
  type GenerateContentResponse,
  type Part,
} from '@google/genai';
import type {
  LlmClient,
  LlmMessage,
  LlmRequest,
  LlmStreamChunk,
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
 *   and replay it as-is, exactly like the SDK's own loop does. A streamed round keeps every
 *   chunk's Content, in order and unchanged, as the SDK's own Chat does for streamed replies.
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

  async *generateStream(
    request: LlmRequest,
    signal: AbortSignal,
  ): AsyncGenerator<LlmStreamChunk> {
    try {
      const responses = await this.ai.models.generateContentStream(
        this.params(request, signal),
      );
      yield* readGeminiStream(responses);
    } catch (error) {
      throw toLlmError(error, signal);
    }
  }

  /** Tools, thinking level and abort signal for every call. */
  private params(
    request: LlmRequest,
    signal: AbortSignal,
  ): GenerateContentParameters {
    return {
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
    };
  }
}

/**
 * Turns a streamed Gemini response into our chunks: each answer text as it arrives (never the
 * thought parts), then the round's tool calls once the stream is complete (a call is only used
 * whole), with every chunk's Content as providerData, then the usage.
 */
export async function* readGeminiStream(
  responses: AsyncIterable<GenerateContentResponse>,
): AsyncGenerator<LlmStreamChunk> {
  const contents: Content[] = [];
  const calls: ToolCall[] = [];
  let totalTokens = 0;
  let sawText = false;
  let finishReason: string | undefined;
  for await (const response of responses) {
    throwIfBlocked(response);
    const candidate = response.candidates?.[0];
    finishReason = candidate?.finishReason ?? finishReason;
    totalTokens = response.usageMetadata?.totalTokenCount ?? totalTokens;
    const content = candidate?.content;
    if (!content?.parts?.length) continue;
    contents.push(content);
    calls.push(...toToolCalls(content.parts));
    const text = answerText(content.parts);
    if (text) {
      sawText = true;
      yield { type: 'text', text };
    }
  }
  if (calls.length > 0) {
    yield { type: 'tool_calls', calls, providerData: contents };
  } else if (!sawText) {
    throw new LlmBlockedError(`empty: ${finishReason ?? 'no candidate'}`);
  }
  yield { type: 'usage', usage: { totalTokens } };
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
  return messages.flatMap((message): Content[] => {
    switch (message.role) {
      case 'user':
        return [{ role: 'user', parts: [{ text: message.text }] }];
      case 'tool':
        return [
          {
            role: 'user',
            parts: message.results.map((result): Part => ({
              functionResponse: {
                ...(result.callId === undefined ? {} : { id: result.callId }),
                name: result.name,
                response: result.response,
              },
            })),
          },
        ];
      case 'assistant':
        if ('text' in message) {
          return [{ role: 'model', parts: [{ text: message.text }] }];
        }
        return (
          asModelContents(message.providerData) ?? [
            {
              role: 'model',
              parts: message.toolCalls.map(toFunctionCallPart),
            },
          ]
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

/** A blocked prompt or a safety finish: the answer must not be shown (also mid-stream). */
function throwIfBlocked(response: GenerateContentResponse): void {
  const blockReason = response.promptFeedback?.blockReason;
  if (blockReason) {
    throw new LlmBlockedError(`prompt: ${blockReason}`);
  }
  const finishReason = response.candidates?.[0]?.finishReason;
  if (finishReason && BLOCKING_FINISH_REASONS.has(finishReason)) {
    throw new LlmBlockedError(finishReason);
  }
}

function toToolCalls(parts: readonly Part[]): ToolCall[] {
  return parts.flatMap((part): ToolCall[] =>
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
}

/** Thought parts are the model's reasoning, never part of the answer. */
function answerText(parts: readonly Part[]): string {
  return parts
    .filter((part) => !part.thought && typeof part.text === 'string')
    .map((part) => part.text)
    .join('');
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

/** providerData is only ever this client's list of chunk Contents; anything else is ignored. */
function asModelContents(value: unknown): Content[] | undefined {
  if (Array.isArray(value) && value.length > 0 && value.every(isModelContent)) {
    return value;
  }
  return undefined;
}

function isModelContent(value: unknown): value is Content {
  return (
    isRecord(value) && value.role === 'model' && Array.isArray(value.parts)
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
