/** Every provider failure becomes one of these; the chat service turns any of them into 503 CHAT_UNAVAILABLE. */
export abstract class LlmError extends Error {
  constructor(message: string) {
    super(message);
    this.name = new.target.name;
  }
}

/** One model call passed LLM_CALL_TIMEOUT_MS and was aborted. */
export class LlmTimeoutError extends LlmError {
  constructor() {
    super('The model did not answer in time');
  }
}

/** The whole /chat turn used up CHAT_TURN_BUDGET_MS; the loop stops, no further tools run. */
export class ChatTurnBudgetError extends LlmError {
  constructor() {
    super('The chat turn ran out of time');
  }
}

/** The provider answered 429: quota or rate limit. */
export class LlmRateLimitedError extends LlmError {
  constructor() {
    super('The model provider is rate limiting us');
  }
}

/** 5xx, network failure, or any other provider error. `status` is for logs only. */
export class LlmUnavailableError extends LlmError {
  constructor(readonly status?: number) {
    super(
      `The model provider is unavailable${status ? ` (HTTP ${status})` : ''}`,
    );
  }
}

/** Safety block, or an answer with neither text nor tool calls. */
export class LlmBlockedError extends LlmError {
  constructor(readonly reason: string) {
    super(`The model response was blocked or empty (${reason})`);
  }
}
