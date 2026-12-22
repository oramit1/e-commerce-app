/**
 * Provider-agnostic contract between the chat loop and a model. Only gemini.client.ts knows the
 * Gemini SDK; the loop, the tools and the tests see these types only.
 */

/** DI token for the active implementation (chosen from LLM_PROVIDER). */
export const LLM_CLIENT = Symbol('LLM_CLIENT');

export interface LlmClient {
  /**
   * One model call, streamed: text chunks as they arrive, then the round's complete tool calls
   * (if any), then the token usage. Aborting the signal stops the stream.
   */
  generateStream(
    request: LlmRequest,
    signal: AbortSignal,
  ): AsyncIterable<LlmStreamChunk>;
}

/** A JSON-schema object describing a tool's arguments. */
export type JsonSchema = Readonly<Record<string, unknown>>;

export interface ToolDeclaration {
  name: string;
  description: string;
  parameters: JsonSchema;
}

export interface ToolCall {
  /** Set when the provider issued one; results echo it back. */
  id?: string;
  name: string;
  /** Untrusted model output: every tool validates it before use. */
  args: unknown;
}

export interface ToolResultMessage {
  callId?: string;
  name: string;
  /** `{ output }` on success or `{ error }` on failure, as the model reads it. */
  response: Record<string, unknown>;
}

export type LlmMessage =
  | { role: 'user'; text: string }
  | { role: 'assistant'; text: string }
  | {
      role: 'assistant';
      toolCalls: ToolCall[];
      /**
       * Opaque provider state that must go back with the next request of the same loop (Gemini 3
       * thought signatures). Only the client that produced it reads it; it never leaves one /chat request.
       */
      providerData?: unknown;
    }
  | { role: 'tool'; results: ToolResultMessage[] };

export interface LlmRequest {
  system: string;
  messages: LlmMessage[];
  tools: ToolDeclaration[];
}

export interface TokenUsage {
  totalTokens: number;
}

/** A whole answer of one call (used to script the mock; streamed as one chunk). */
export type LlmResult =
  | { type: 'text'; text: string; usage: TokenUsage }
  | {
      type: 'tool_calls';
      calls: ToolCall[];
      usage: TokenUsage;
      /** Copy unchanged onto the assistant tool-call message that goes back to the model. */
      providerData?: unknown;
    };

export type LlmStreamChunk =
  | { type: 'text'; text: string }
  | {
      type: 'tool_calls';
      /** Complete calls only; a client never emits a partial call. */
      calls: ToolCall[];
      /** Copy unchanged onto the assistant tool-call message that goes back to the model. */
      providerData?: unknown;
    }
  | { type: 'usage'; usage: TokenUsage };
