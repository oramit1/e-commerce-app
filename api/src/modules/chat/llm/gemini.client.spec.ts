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
  readGeminiStream,
  toLlmError,
} from './gemini.client.js';
import type { LlmStreamChunk } from './llm-client.js';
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

async function* streamOf(
  ...responses: GenerateContentResponse[]
): AsyncGenerator<GenerateContentResponse> {
  for (const r of responses) yield await Promise.resolve(r);
}

async function read(
  ...responses: GenerateContentResponse[]
): Promise<LlmStreamChunk[]> {
  const chunks: LlmStreamChunk[] = [];
  for await (const chunk of readGeminiStream(streamOf(...responses))) {
    chunks.push(chunk);
  }
  return chunks;
}

const modelChunk = (
  parts: Content['parts'],
  extra: Partial<GenerateContentResponse> = {},
): GenerateContentResponse =>
  response({ candidates: [{ content: { role: 'model', parts } }], ...extra });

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

  it('replays every streamed chunk Content unchanged and in order (thought signatures)', () => {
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
    const signatureOnly: Content = {
      role: 'model',
      parts: [{ text: '', thoughtSignature: 'bGF0ZXI=' }],
    };
    const contents = toGeminiContents([
      {
        role: 'assistant',
        toolCalls: [
          { id: 'c1', name: 'search_products', args: { query: 'mug' } },
        ],
        providerData: [modelContent, signatureOnly],
      },
    ]);
    expect(contents).toHaveLength(2);
    expect(contents[0]).toBe(modelContent);
    expect(contents[1]).toBe(signatureOnly);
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
});

describe('readGeminiStream', () => {
  it('streams the answer text as it arrives, never the thought parts', async () => {
    await expect(
      read(
        modelChunk([{ text: 'secret reasoning', thought: true }]),
        modelChunk([{ text: 'Hel' }]),
        modelChunk([{ text: 'lo!' }], {
          usageMetadata: { totalTokenCount: 9 },
        }),
      ),
    ).resolves.toEqual([
      { type: 'text', text: 'Hel' },
      { type: 'text', text: 'lo!' },
      { type: 'usage', usage: { totalTokens: 9 } },
    ]);
  });

  it('emits the tool calls once complete, with every chunk Content as providerData', async () => {
    const thinking = modelChunk([{ text: 'hmm', thought: true }]);
    const call = modelChunk([
      {
        functionCall: {
          id: 'c1',
          name: 'search_products',
          args: { query: 'mug' },
        },
        thoughtSignature: 'sig',
      },
    ]);
    const signature = modelChunk([{ text: '', thoughtSignature: 'sig2' }], {
      usageMetadata: { totalTokenCount: 42 },
    });
    await expect(read(thinking, call, signature)).resolves.toEqual([
      {
        type: 'tool_calls',
        calls: [{ id: 'c1', name: 'search_products', args: { query: 'mug' } }],
        providerData: [thinking, call, signature].map(
          (r) => r.candidates?.[0]?.content,
        ),
      },
      { type: 'usage', usage: { totalTokens: 42 } },
    ]);
  });

  it('streams text and then the tool calls of the same round (ST7)', async () => {
    const chunks = await read(
      modelChunk([{ text: 'Let me check.' }]),
      modelChunk([
        { functionCall: { name: 'get_product', args: { productId: 'p' } } },
      ]),
    );
    expect(chunks.map((c) => c.type)).toEqual(['text', 'tool_calls', 'usage']);
  });

  it('throws blocked mid-stream on a SAFETY finish, after the text already sent', async () => {
    const seen: LlmStreamChunk[] = [];
    await expect(async () => {
      for await (const chunk of readGeminiStream(
        streamOf(
          modelChunk([{ text: 'partial' }]),
          response({
            candidates: [
              {
                content: { role: 'model', parts: [{ text: ' more' }] },
                finishReason: FinishReason.SAFETY,
              },
            ],
          }),
        ),
      )) {
        seen.push(chunk);
      }
    }).rejects.toThrow(LlmBlockedError);
    expect(seen).toEqual([{ type: 'text', text: 'partial' }]);
  });

  it.each([
    [
      'a blocked prompt',
      [response({ promptFeedback: { blockReason: BlockedReason.SAFETY } })],
    ],
    ['no candidates', [response({ candidates: [] })]],
    [
      'an empty answer',
      [
        response({
          candidates: [
            {
              content: { role: 'model', parts: [] },
              finishReason: FinishReason.STOP,
            },
          ],
        }),
      ],
    ],
  ])('treats %s as blocked', async (_label, responses) => {
    await expect(read(...responses)).rejects.toThrow(LlmBlockedError);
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
    const call = vi
      .spyOn(models, 'generateContentStream')
      .mockResolvedValue(streamOf(answer));

    for await (const chunk of client.generateStream(
      { system: 's', messages: [{ role: 'user', text: 'hi' }], tools: [] },
      new AbortController().signal,
    )) {
      expect(chunk.type).not.toBe('tool_calls');
    }

    expect(call.mock.calls[0]?.[0].config?.thinkingConfig).toEqual({
      thinkingLevel: ThinkingLevel.MINIMAL,
    });
  });
});
