import type { LlmRequest } from './llm-client.js';
import { LlmRateLimitedError, LlmTimeoutError } from './llm-errors.js';
import { MOCK_DEFAULT_REPLY, MockLlmClient } from './mock.client.js';

const request = (text: string): LlmRequest => ({
  system: 'sys',
  messages: [{ role: 'user', text }],
  tools: [],
});
const live = new AbortController().signal;

describe('MockLlmClient', () => {
  it('answers from the script in order, including errors', async () => {
    const mock = new MockLlmClient([
      { type: 'text', text: 'one', usage: { totalTokens: 1 } },
      new LlmRateLimitedError(),
    ]);
    await expect(mock.generate(request('a'), live)).resolves.toMatchObject({
      text: 'one',
    });
    await expect(mock.generate(request('b'), live)).rejects.toThrow(
      LlmRateLimitedError,
    );
  });

  it('answers a fixed text once the script is empty', async () => {
    await expect(
      new MockLlmClient().generate(request('a'), live),
    ).resolves.toEqual({
      type: 'text',
      text: MOCK_DEFAULT_REPLY,
      usage: { totalTokens: 0 },
    });
  });

  it('records a snapshot of every request', async () => {
    const mock = new MockLlmClient();
    const sent = request('a');
    await mock.generate(sent, live);
    sent.messages.push({ role: 'user', text: 'later' });
    expect(mock.requests).toEqual([request('a')]);
  });

  it('rejects with a timeout when the signal is already aborted', async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(
      new MockLlmClient().generate(request('a'), controller.signal),
    ).rejects.toThrow(LlmTimeoutError);
  });
});
