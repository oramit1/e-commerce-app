import { ChatRateLimitedError } from '../../../common/errors/app-error.js';
import { CHAT_RATE_LIMIT, CHAT_RATE_WINDOW_MS } from '../chat.constants.js';
import { ChatRateLimiter } from './chat-rate-limiter.js';

function limiterAt(startMs: number) {
  const clock = { at: startMs, now: () => clock.at };
  return { limiter: new ChatRateLimiter(clock), clock };
}

describe('ChatRateLimiter', () => {
  it(`allows ${CHAT_RATE_LIMIT} messages per window and rejects the next with retryAfterSeconds (L3)`, () => {
    const { limiter, clock } = limiterAt(1_000_000);
    for (let i = 0; i < CHAT_RATE_LIMIT; i += 1) {
      limiter.consume('alice');
      clock.at += 1_000;
    }

    const error: unknown = (() => {
      try {
        limiter.consume('alice');
        return undefined;
      } catch (e) {
        return e;
      }
    })();

    expect(error).toBeInstanceOf(ChatRateLimitedError);
    // The first message was 10 s ago, so it leaves the 60 s window in 50 s.
    expect((error as ChatRateLimitedError).details).toEqual({
      retryAfterSeconds: 50,
    });
  });

  it('slides: a message is allowed again once the oldest one leaves the window', () => {
    const { limiter, clock } = limiterAt(0);
    for (let i = 0; i < CHAT_RATE_LIMIT; i += 1) limiter.consume('alice');
    expect(() => limiter.consume('alice')).toThrow(ChatRateLimitedError);

    clock.at += CHAT_RATE_WINDOW_MS;
    expect(() => limiter.consume('alice')).not.toThrow();
  });

  it('limits each user separately', () => {
    const { limiter } = limiterAt(0);
    for (let i = 0; i < CHAT_RATE_LIMIT; i += 1) limiter.consume('alice');
    expect(() => limiter.consume('bob')).not.toThrow();
  });

  it('does not count rejected messages', () => {
    const { limiter, clock } = limiterAt(0);
    for (let i = 0; i < CHAT_RATE_LIMIT; i += 1) limiter.consume('alice');
    clock.at = CHAT_RATE_WINDOW_MS - 1;
    expect(() => limiter.consume('alice')).toThrow(ChatRateLimitedError);
    clock.at = CHAT_RATE_WINDOW_MS + 1;
    expect(() => limiter.consume('alice')).not.toThrow();
  });

  it('forgets idle users so memory does not grow forever', () => {
    const { limiter, clock } = limiterAt(CHAT_RATE_WINDOW_MS);
    for (let i = 0; i < 100; i += 1) limiter.consume(`user-${i}`);
    expect(limiter.trackedUsers).toBe(100);

    clock.at += 2 * CHAT_RATE_WINDOW_MS;
    limiter.consume('carol');
    expect(limiter.trackedUsers).toBe(1);
  });
});
