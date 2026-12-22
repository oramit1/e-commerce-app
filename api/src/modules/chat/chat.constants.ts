/** Every chat limit in one place (architecture §4.2, F7 spec). */
export const MAX_HISTORY_MESSAGES = 20;
export const MAX_MESSAGE_CHARS = 2000;
export const MAX_TOOL_ROUNDS = 5;
export const MAX_TOOL_CALLS_PER_ROUND = 5;

/** DI token for the chat deadlines (from config: LLM_CALL_TIMEOUT_MS, CHAT_TURN_BUDGET_MS). */
export const CHAT_TIMEOUTS = Symbol('CHAT_TIMEOUTS');

export interface ChatTimeouts {
  /** One model call. */
  callTimeoutMs: number;
  /** The whole turn: every model call and tool run together. */
  turnBudgetMs: number;
}

/** Once a model stream has started, chunks come quickly; a longer silence means it stalled. */
export const STREAM_IDLE_TIMEOUT_MS = 15_000;
/** A comment line on open event streams, so idle connections aren't cut while a tool runs. */
export const SSE_HEARTBEAT_MS = 15_000;
/** Between rounds of streamed text, so two rounds don't run together in the reply. */
export const ROUND_TEXT_SEPARATOR = '\n\n';

/** Per user, per API instance (L6): at most this many messages in the window. */
export const CHAT_RATE_LIMIT = 10;
export const CHAT_RATE_WINDOW_MS = 60_000;

export const MAX_SEARCH_RESULTS = 10;
export const MAX_DESCRIPTION_CHARS = 200;
export const MAX_ORDERS_PER_TOOL_CALL = 10;
export const DEFAULT_ORDERS_PER_TOOL_CALL = 5;
export const MAX_DATE_RANGE_DAYS = 366;
export const MAX_SEARCH_QUERY_CHARS = 100;
/** Products returned with one reply, newest first. */
export const MAX_PRODUCTS_IN_REPLY = 10;

/** "Today", "last week" and order date filters are all in this zone. */
export const ASSISTANT_TIME_ZONE = 'Asia/Jerusalem';

/** Sent when the model loops past MAX_TOOL_ROUNDS (S5). */
export const FALLBACK_REPLY =
  "I couldn't complete that, please rephrase your request.";
