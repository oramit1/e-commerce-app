import { Inject, Injectable } from '@nestjs/common';
import { ChatRateLimitedError } from '../../../common/errors/app-error.js';
import { CHAT_RATE_LIMIT, CHAT_RATE_WINDOW_MS } from '../chat.constants.js';
import { CLOCK, type Clock } from '../clock.js';

/**
 * Sliding window per user: at most CHAT_RATE_LIMIT messages in any CHAT_RATE_WINDOW_MS.
 * In memory, so the limit is per API instance (L6); a global limit needs a shared store (Redis).
 */
@Injectable()
export class ChatRateLimiter {
  /** userId → timestamps (ms) of accepted messages inside the window, oldest first. */
  private readonly hits = new Map<string, number[]>();
  private lastPruneAt = 0;

  constructor(@Inject(CLOCK) private readonly clock: Clock) {}

  /** Records one message, or throws 429 with how long until the oldest one leaves the window. */
  consume(userId: string): void {
    const now = this.clock.now();
    this.pruneIfDue(now);
    const windowStart = now - CHAT_RATE_WINDOW_MS;
    const recent = (this.hits.get(userId) ?? []).filter(
      (at) => at > windowStart,
    );
    const oldest = recent[0];
    if (recent.length >= CHAT_RATE_LIMIT && oldest !== undefined) {
      this.hits.set(userId, recent);
      const retryAfterMs = oldest + CHAT_RATE_WINDOW_MS - now;
      throw new ChatRateLimitedError(
        Math.max(1, Math.ceil(retryAfterMs / 1000)),
      );
    }
    recent.push(now);
    this.hits.set(userId, recent);
  }

  /** Number of users currently tracked (for tests and memory checks). */
  get trackedUsers(): number {
    return this.hits.size;
  }

  /** At most once per window, forget users with no message inside it, so memory stays bounded. */
  private pruneIfDue(now: number): void {
    if (now - this.lastPruneAt < CHAT_RATE_WINDOW_MS) {
      return;
    }
    this.lastPruneAt = now;
    const windowStart = now - CHAT_RATE_WINDOW_MS;
    for (const [userId, times] of this.hits) {
      const newest = times.at(-1);
      if (newest === undefined || newest <= windowStart) {
        this.hits.delete(userId);
      }
    }
  }
}
