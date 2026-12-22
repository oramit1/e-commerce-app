# F9 — Streaming chat replies (optional)

> Budget: ~30 minutes. API + web. **Depends on F7, F8 and `fix/chat-llm-timeout` merged into `dev`.**
> Read `CLAUDE.md` and every file in `context/` first. Present a plan and wait for approval.
> Git: `feature/f9-streaming` from `dev`. Update `progress-tracker.md` at the end of each step.
> If time runs short, this whole feature can be dropped: `POST /chat` keeps working.

## Goal
Make the chat feel live: the user sees what the assistant is doing ("Searching products…") and the reply
appears word by word, instead of waiting for one full response. `POST /chat` stays as-is (fallback and tests).

References: architecture §4.2 (perceived speed), §5.4, §8.2, §9.4, §10.4.

## Approved for this feature
- No new dependencies (use the Gemini SDK's streaming method, Node streams, browser `fetch`).
- New endpoint `POST /chat/stream` (already in architecture §8.2).
- No new env vars: reuse `LLM_CALL_TIMEOUT_MS` and `CHAT_TURN_BUDGET_MS` from the timeout fix.

## 1. Protocol: `POST /chat/stream`
- Same guards, body DTO, limits and rate limit as `POST /chat`. A stream counts as one message for the rate limit.
- **Order matters:** guards, validation **and the rate-limit check** all run before any stream header is written.
  So 400, 401, 403 and 429 return a **normal JSON error** (ST3). Nothing calls the LLM before the headers are sent,
  so `CHAT_UNAVAILABLE` and every other later failure arrive as an `error` **event**, never as JSON.
- Then: `200` with `Content-Type: text/event-stream`, `Cache-Control: no-cache`, `Connection: keep-alive`,
  `X-Accel-Buffering: no` (stops proxies like nginx from buffering); headers flushed immediately.
- Body: Server-Sent Events format (`id:` / `event:` / `data:` one-line JSON / blank line), `id` increasing from 1.

| Event | Data | When |
|---|---|---|
| `status` | `{ step: 'thinking' \| 'searching_products' \| 'checking_orders' \| 'preparing_proposal' }` | First event of every stream (`thinking`), and before each tool runs (mapping below) |
| `products` | `{ products: ChatProduct[] }` | After a `search_products` / `get_product` result. Always the **full current list** (newest first, deduped, ≤ 10, same rules as F7); the client replaces, not appends |
| `proposal` | `{ proposal: ProposalResponse }` | After `propose_order` succeeds |
| `delta` | `{ text: string }` | Each text chunk from the model, in any round (see §2) |
| `done` | `{ reply: string }` | End of the turn; `reply` = all text of the turn, joined. Then the stream closes |
| `error` | `{ code, message, details? }` | Any failure after the stream started (e.g. `CHAT_UNAVAILABLE`). Then the stream closes |

Tool → step mapping: `search_products`, `get_product` → `searching_products`;
`list_my_orders`, `get_my_order`, `summarize_my_orders` → `checking_orders`; `propose_order` → `preparing_proposal`.

- Heartbeat: a comment line `: ping` every 15 s from the moment headers are sent until the stream closes,
  so idle connections aren't cut. Clear the timer on close.
- Exactly one terminal event (`done` or `error`) per stream, except after a client disconnect (nothing is written then).
- Why not `EventSource`: it only supports GET and can't send the `Authorization` header. The client uses
  `fetch` with a readable stream; the server just writes the SSE text format.

## 2. Server changes (`modules/chat/`)
- **One loop, two outputs.** Refactor `ChatService` so the tool loop emits events to a sink
  (`ChatEventSink`). `reply()` (for `POST /chat`) collects the events into the existing response;
  `stream()` writes them to the HTTP response. **No second copy of the loop.**
- `LlmClient` gets `generateStream(request, signal): AsyncIterable<LlmStreamChunk>`, where a chunk is
  `{ type: 'text'; text }`, `{ type: 'tool_calls'; calls }` (complete calls only; the Gemini client
  accumulates partial parts) or `{ type: 'usage'; usage }`. `MockLlmClient` supports scripted chunk sequences.
- The Gemini streaming call must use **the same settings as the non-streaming call**: the same
  `thinkingConfig` (`minThinkingLevel(model)`), and the same thought-signature handling: signatures that arrive
  in streamed chunks are attached to their tool calls (`providerData`) and sent back in the next round.
- **Text in every round is streamed.** A round isn't known to be the last one until it ends, and a model can send
  some text ("Let me check…") and then a tool call in the same response. So every `text` chunk becomes a `delta`
  as it arrives; if the round then ends with tool calls, the loop continues. `done.reply` (and the `reply` of
  `POST /chat`) is all the turn's text joined in order. Tool rounds additionally produce `status`, `products`, `proposal`.
- **Timeouts, using the existing config:**
  - Each model call: the first chunk must arrive within `LLM_CALL_TIMEOUT_MS` or what's left of the turn budget,
    whichever is smaller.
  - Between chunks: `STREAM_IDLE_TIMEOUT_MS` (constant, 15 s; once a stream has started, chunks come quickly).
  - Whole turn: `CHAT_TURN_BUDGET_MS`. When it's spent: stop, run no further tools, send `error` `CHAT_UNAVAILABLE`
    (same rule as the timeout fix).
- **Client disconnect:** listen for `close` **on the response** (`res.on('close')` with `!res.writableEnded`).
  Don't use the request's `close` event: for a POST, Node fires it once the request body has been read, not when the
  client goes away. On disconnect: abort the `AbortController` → stop the LLM call, run no further tools,
  write nothing more, clear the heartbeat. Log `outcome: 'client_disconnected'`.
  A proposal created before the disconnect is fine: it was never confirmed and expires by itself.
- **Errors after the headers are sent must never reach the global exception filter** (it would try to send JSON
  on a response that already started and crash with "headers already sent"). `stream()` catches everything,
  maps it with the same error mapping as F7, writes one `error` event and ends the response.
- Controller: use the raw response (`@Res()`), keep it thin; SSE formatting in a small tested helper
  (`sse-writer.ts`: one-line JSON per `data:`, writes `id`/`event`/`data`, refuses to write after close).
- Logging: same metadata as F7 (incl. `roundMs`, `httpStatus`) plus `firstTokenMs`. Never content.
- Compression: if `app.setup.ts` enables compression, exclude `text/event-stream` responses (it buffers the stream).
  This is the only change allowed outside `modules/chat/` on the API.

## 3. Web changes
- `ChatApi.stream(messages): Observable<ChatStreamEvent>` in `core/`, using `fetch` + `ReadableStream`,
  `environment.apiUrl`, and an `AbortController`. **Unsubscribing aborts the fetch.**
  - It adds the `Authorization` header from `AuthService` itself (the HTTP interceptor doesn't apply to `fetch`).
  - Non-2xx response: read the body as JSON (`{ code, message, details }`) and emit an error, like `HttpClient` errors.
    401 → the same logout/redirect as the interceptor.
  - 2xx: decode with `TextDecoder` (streaming mode, so multi-byte characters such as Hebrew aren't split) and feed the parser.
- **SSE parser** (`core/sse-parser.ts`): handles events split across network chunks, several events in one
  chunk, multi-line `data:`, `\r\n` line endings, comment lines (`: ping`) and a trailing partial line.
  Pure, unit tested.
- `ChatStore`:
  - On send: create the assistant message right away in a `streaming` state.
  - `status` → step text ("Thinking…", "Searching products…", "Checking your orders…", "Preparing your order…");
    `products` → replace the message's products; `proposal` → attach; `delta` → append text;
    `done` → finalize (replace text with `reply`); `error` → keep partial text, mark failed, show Retry.
  - **Stop button** (replaces Send while streaming): unsubscribes (aborts); message marked "Stopped", partial text kept.
  - Persistence and history: finished messages are persisted and sent as history as before.
    A stopped or failed message **is persisted with its products and proposal** (a proposal that arrived is real and
    can still be confirmed), but its partial **text is never sent as history**.
  - Pre-stream JSON errors (400, 429) handled exactly like F8. `CHAT_UNAVAILABLE` arrives as an `error` event and
    shows the same F8 message.
  - Retry after a failed stream may create a second proposal if the first one already arrived; that's acceptable
    (both are valid until they expire; only a confirm buys).
- UI: blinking caret at the end of the streaming text; the step text replaces "Thinking…".
  `aria-live` announces the final message once, not every chunk. Text still rendered as plain text (ST10).
- Fallback: if `/chat/stream` returns 404 or streaming isn't supported, use `POST /chat` (F8 path).

## Edge cases
| # | Case | Expected |
|---|---|---|
| ST1 | **[test]** Client disconnects mid-turn | LLM call aborted, no further tools run, nothing written after close, heartbeat cleared |
| ST2 | **[test]** LLM fails or times out mid-stream | One `error` event, stream closes, no "headers already sent" crash; UI keeps partial text + Retry |
| ST3 | **[test]** 400/401/403/429 | Normal JSON error, no stream started |
| ST4 | **[test]** Event split across chunks / several events in one chunk / `: ping` / `\r\n` / Hebrew split mid-character | Parser and decoder yield the right events and text |
| ST5 | **[test]** Exactly one terminal event | Every stream ends with one `done` or one `error` |
| ST6 | **[test]** Tool rounds, turn budget and proposal limits | Same as F7 / the timeout fix (S5, S6, budget) on the streaming path |
| ST7 | **[test]** Text then a tool call in the same round | Text streamed as `delta`; loop continues; `done.reply` contains all text |
| ST8 | User presses Stop | Request aborted; "Stopped"; partial text not sent as history; a received proposal stays confirmable |
| ST9 | Proxy buffering | `X-Accel-Buffering: no`, no compression on event streams |
| ST10 | Reply text contains HTML | Still rendered as plain text |
| ST11 | Long silence while a tool runs | Heartbeats keep the connection open |

## Out of scope
Resuming a stream after reconnect (`Last-Event-ID`), WebSockets, Redis pub/sub, multiple instances sharing streams.

## Tests (never the real LLM)
API unit: `sse-writer` format and no writes after close; `ChatService` event order with scripted streams
(status → status → products → … → delta… → done); text-then-tool-call round (ST7); disconnect aborts and stops tools
(ST1); mid-stream error and timeout (ST2); budget and limits on the streaming path (ST6); `POST /chat` reply equals the
joined text.
API e2e: read the whole stream with Supertest; check headers, event order, increasing ids and a single terminal event
(ST5); pre-stream errors are JSON (ST3). Existing `POST /chat` tests still pass unchanged.
Web unit: SSE parser and decoder (ST4); store handling of each event type, Stop (ST8), error with partial text (ST2),
products replaced not appended; 401 from the stream triggers logout; unsubscribing aborts the fetch.

## Acceptance criteria
- [ ] All tests pass, plus all F0–F8 tests; lint and `tsc --noEmit` pass.
- [ ] One tool loop shared by `/chat` and `/chat/stream`.
- [ ] Manual check (≤ 5 messages with `LLM_PROVIDER=gemini`): steps visible, text streams, Stop works,
      proposal card appears during the stream and can be confirmed.
- [ ] Visual check: screenshots of a reply mid-stream with a step label, a stopped reply, and an error after partial text.
- [ ] Changes limited to: `api/src/modules/chat/`, `api/src/app.setup.ts` (compression exclusion only, if needed),
      `web/src/app/core/` (chat API, SSE parser), `web/src/app/features/chat/`, tests.
- [ ] `progress-tracker.md` updated.

## Report back
Checklist with evidence, `git diff --stat`, ST cases covered, first-token latency you observed.
Then wait for approval before merging `feature/f9-streaming` into `dev`.
