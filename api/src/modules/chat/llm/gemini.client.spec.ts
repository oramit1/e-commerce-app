import {
  ApiError,
  BlockedReason,
  FinishReason,
  GenerateContentResponse,
  ThinkingLevel,
  type Content,
  type GoogleGenAI,
} from '@google/genai';
import {
  GeminiLlmClient,
  minThinkingLevel,
  toFunctionDeclaration,
  toGeminiContents,
  toLlmError,
  toLlmResult,
} from './gemini.client.js';
import {
  LlmBlockedError,
  LlmRateLimitedError,
  LlmTimeoutError,
  LlmUnavailableError,
} from './llm-errors.js';

/** Builds a response the way the SDK does (a class instance with candidates and usage). */
function response(
  fields: Partial<GenerateContentResponse>,
): GenerateContentResponse {
  return Object.assign(new GenerateContentResponse(), fields);
}

const live = new AbortController().signal;

describe('Gemini mapping', () => {
  it('declares tools with parametersJsonSchema', () => {
    const parameters = { type: 'object', properties: {} };
    expect(
      toFunctionDeclaration({
        name: 'get_product',
        description: 'd',
        parameters,
      }),
    ).toEqual({
      name: 'get_product',
      description: 'd',
      parametersJsonSchema: parameters,
    });
  });

  it('maps roles: assistant → model, tool results → one user Content of functionResponses', () => {
    expect(
      toGeminiContents([
        { role: 'user', text: 'hi' },
        { role: 'assistant', text: 'hello' },
        {
          role: 'tool',
          results: [
            { callId: 'c1', name: 'a', response: { output: 1 } },
            { name: 'b', response: { error: 'nope' } },
          ],
        },
      ]),
    ).toEqual([
      { role: 'user', parts: [{ text: 'hi' }] },
      { role: 'model', parts: [{ text: 'hello' }] },
      {
        role: 'user',
        parts: [
          {
            functionResponse: { id: 'c1', name: 'a', response: { output: 1 } },
          },
          { functionResponse: { name: 'b', response: { error: 'nope' } } },
        ],
      },
    ]);
  });

  it('replays the model Content unchanged (thought signatures) when providerData is present', () => {
    const modelContent: Content = {
      role: 'model',
      parts: [
        {
          functionCall: {
            id: 'c1',
            name: 'search_products',
            args: { query: 'mug' },
          },
          thoughtSignature: 'c2lnbmF0dXJl',
        },
      ],
    };
    const [content] = toGeminiContents([
      {
        role: 'assistant',
        toolCalls: [
          { id: 'c1', name: 'search_products', args: { query: 'mug' } },
        ],
        providerData: modelContent,
      },
    ]);
    expect(content).toBe(modelContent);
  });

  it('builds functionCall parts when there is no providerData', () => {
    expect(
      toGeminiContents([
        {
          role: 'assistant',
          toolCalls: [{ name: 'get_product', args: { productId: 'x' } }],
        },
      ]),
    ).toEqual([
      {
        role: 'model',
        parts: [
          { functionCall: { name: 'get_product', args: { productId: 'x' } } },
        ],
      },
    ]);
  });

  it('returns tool calls with the whole model Content as providerData', () => {
    const content: Content = {
      role: 'model',
      parts: [
        { text: 'thinking', thought: true },
        {
          functionCall: {
            id: 'c1',
            name: 'search_products',
            args: { query: 'mug' },
          },
          thoughtSignature: 'sig',
        },
      ],
    };
    const result = toLlmResult(
      response({
        candidates: [{ content, finishReason: FinishReason.STOP }],
        usageMetadata: { totalTokenCount: 42 },
      }),
    );
    expect(result).toEqual({
      type: 'tool_calls',
      calls: [{ id: 'c1', name: 'search_products', args: { query: 'mug' } }],
      usage: { totalTokens: 42 },
      providerData: content,
    });
  });

  it('returns text without the thought parts', () => {
    const result = toLlmResult(
      response({
        candidates: [
          {
            content: {
              role: 'model',
              parts: [
                { text: 'secret reasoning', thought: true },
                { text: 'Hello!' },
              ],
            },
            finishReason: FinishReason.STOP,
          },
        ],
      }),
    );
    expect(result).toEqual({
      type: 'text',
      text: 'Hello!',
      usage: { totalTokens: 0 },
    });
  });

  it.each([
    [
      'a blocked prompt',
      response({ promptFeedback: { blockReason: BlockedReason.SAFETY } }),
    ],
    ['no candidates', response({ candidates: [] })],
    [
      'a SAFETY finish',
      response({
        candidates: [
          {
            content: { role: 'model', parts: [{ text: 'partial' }] },
            finishReason: FinishReason.SAFETY,
          },
        ],
      }),
    ],
    [
      'an empty answer',
      response({
        candidates: [
          {
            content: { role: 'model', parts: [] },
            finishReason: FinishReason.STOP,
          },
        ],
      }),
    ],
  ])('treats %s as blocked', (_label, res) => {
    expect(() => toLlmResult(res)).toThrow(LlmBlockedError);
  });
});

describe('toLlmError', () => {
  it('reports our own abort as a timeout, whatever the SDK threw', () => {
    const controller = new AbortController();
    controller.abort();
    expect(
      toLlmError(new Error('AbortError'), controller.signal),
    ).toBeInstanceOf(LlmTimeoutError);
  });

  it.each([
    [429, LlmRateLimitedError],
    [408, LlmTimeoutError],
    [500, LlmUnavailableError],
    [503, LlmUnavailableError],
    [400, LlmUnavailableError],
    [403, LlmUnavailableError],
  ])('maps HTTP %i to %o', (status, type) => {
    expect(
      toLlmError(new ApiError({ message: 'x', status }), live),
    ).toBeInstanceOf(type);
  });

  it('maps a network failure to unavailable', () => {
    expect(toLlmError(new TypeError('fetch failed'), live)).toBeInstanceOf(
      LlmUnavailableError,
    );
  });
});

describe('minThinkingLevel', () => {
  it.each([
    ['gemini-3.5-flash-lite', ThinkingLevel.MINIMAL],
    ['gemini-3.1-flash-lite', ThinkingLevel.MINIMAL],
    ['gemini-3.6-flash', ThinkingLevel.MINIMAL],
    ['models/gemini-3.5-flash-lite', ThinkingLevel.MINIMAL],
    // `minimal` returns an error on these; `low` is their lowest level.
    ['gemini-3.8-flash', ThinkingLevel.LOW],
    ['gemini-3.1-pro-preview', ThinkingLevel.LOW],
    // Other families keep the model default.
    ['gemini-2.5-flash', undefined],
  ])('%s → %s', (model, level) => {
    expect(minThinkingLevel(model)).toBe(level);
  });
});

describe('GeminiLlmClient request config', () => {
  it('sends the minimum thinking level with every call (SDK stubbed, no network)', async () => {
    const client = new GeminiLlmClient('test-key', 'gemini-3.5-flash-lite');
    const { models } = (client as unknown as { ai: GoogleGenAI }).ai;
    const answer = Object.assign(new GenerateContentResponse(), {
      candidates: [{ content: { role: 'model', parts: [{ text: 'hi' }] } }],
    });
    const call = vi.spyOn(models, 'generateContent').mockResolvedValue(answer);

    await client.generate(
      { system: 's', messages: [{ role: 'user', text: 'hi' }], tools: [] },
      new AbortController().signal,
    );

    expect(call.mock.calls[0]?.[0].config?.thinkingConfig).toEqual({
      thinkingLevel: ThinkingLevel.MINIMAL,
    });
  });
});
