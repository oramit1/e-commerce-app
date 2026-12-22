import type { LlmRequest, LlmStreamChunk } from './llm-client.js';
import { LlmRateLimitedError, LlmTimeoutError } from './llm-errors.js';
import { MOCK_DEFAULT_REPLY, MockLlmClient } from './mock.client.js';

const request = (text: string): LlmRequest => ({
  system: 'sys',
  messages: [{ role: 'user', text }],
  tools: [],
});
const live = new AbortController().signal;

async function collect(
  chunks: AsyncIterable<LlmStreamChunk>,
): Promise<LlmStreamChunk[]> {
  const all: LlmStreamChunk[] = [];
  for await (const chunk of chunks) all.push(chunk);
  return all;
}

describe('MockLlmClient', () => {
  it('streams scripted results in order as one chunk plus usage, and throws scripted errors', async () => {
    const mock = new MockLlmClient([
      { type: 'text', text: 'one', usage: { totalTokens: 1 } },
      new LlmRateLimitedError(),
    ]);
    await expect(
      collect(mock.generateStream(request('a'), live)),
    ).resolves.toEqual([
      { type: 'text', text: 'one' },
      { type: 'usage', usage: { totalTokens: 1 } },
    ]);
    await expect(
      collect(mock.generateStream(request('b'), live)),
    ).rejects.toThrow(LlmRateLimitedError);
  });

  it('streams tool calls with their providerData', async () => {
    const mock = new MockLlmClient([
      {
        type: 'tool_calls',
        calls: [{ name: 'get_product', args: {} }],
        usage: { totalTokens: 2 },
        providerData: 'opaque',
      },
    ]);
    await expect(
      collect(mock.generateStream(request('a'), live)),
    ).resolves.toEqual([
      {
        type: 'tool_calls',
        calls: [{ name: 'get_product', args: {} }],
        providerData: 'opaque',
      },
      { type: 'usage', usage: { totalTokens: 2 } },
    ]);
  });

  it('plays an exact chunk sequence, throwing a scripted error mid-stream', async () => {
    const mock = new MockLlmClient([
      {
        chunks: [
          { type: 'text', text: 'Hel' },
          { type: 'text', text: 'lo' },
          new LlmRateLimitedError(),
        ],
      },
    ]);
    const seen: LlmStreamChunk[] = [];
    await expect(async () => {
      for await (const chunk of mock.generateStream(request('a'), live))
        seen.push(chunk);
    }).rejects.toThrow(LlmRateLimitedError);
    expect(seen).toEqual([
      { type: 'text', text: 'Hel' },
      { type: 'text', text: 'lo' },
    ]);
  });

  it('answers a fixed text once the script is empty', async () => {
    await expect(
      collect(new MockLlmClient().generateStream(request('a'), live)),
    ).resolves.toEqual([
      { type: 'text', text: MOCK_DEFAULT_REPLY },
      { type: 'usage', usage: { totalTokens: 0 } },
    ]);
  });

  it('records a snapshot of every request', async () => {
    const mock = new MockLlmClient();
    const sent = request('a');
    await collect(mock.generateStream(sent, live));
    sent.messages.push({ role: 'user', text: 'later' });
    expect(mock.requests).toEqual([request('a')]);
  });

  it('throws a timeout when the signal is already aborted', async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(
      collect(
        new MockLlmClient().generateStream(request('a'), controller.signal),
      ),
    ).rejects.toThrow(LlmTimeoutError);
  });
});
