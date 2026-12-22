# Progress tracker

> The only context file agents may edit. Update it at the end of every step and every session.
> Write for a future agent with no memory of this session. Keep it short; replace stale lines.

## Current focus
- **Project:** AI shopping assistant (architecture.md §4.2)
- **Current feature:** F9 — streaming chat replies (optional), plan approved 2026-12-22
- **Branch:** `feature/f9-streaming`
- **Spec:** `context/features/f9-streaming.md`
- **Approved choices:** loop uses only `LlmClient.generateStream` (`generate` removed; timeout/budget unit tests keep identical assertions, only stubbing changes); the interceptor's 401 handling is exported and reused by `ChatApi` (no behavior change); no compression in `app.setup.ts`, so no change there.
- **Steps:** 1 docs ✅ · 2+3 API model streaming + one loop with events ✅ (one commit: adding `generateStream` broke the `generate` stubs, so the switch had to land together) · 4 API `POST /chat/stream` + SSE writer + e2e ✅ · 5 web SSE parser + `ChatApi.stream` ✅ · 6 web store + UI ✅ · 7 visual check ✅ (9 screenshots, fake in-page stream; Stop aborts, proposal confirmable after Stop, partial text kept after an error and removed when blocked, `aria-busy` true → false) · full run ✅ (API unit 258, e2e 110, tsc, lint 0 warnings, build; web 133, build) · manual Gemini check ✅ (4 messages, `gemini-3.5-flash-lite`: tool rounds replayed without errors; proposal card arrived before the text and confirm → 201; Stop → `outcome=client_disconnected`, no tools; two user messages in a row accepted) · ⏳ waiting for merge approval
- **User addition (2026-12-22):** a safety block ends the stream with `error` `CHAT_UNAVAILABLE` + `details: { reason: 'blocked' }` (stream only; `POST /chat` JSON unchanged). In step 6 the store must REMOVE that message's partial text and show the normal unavailable message (other errors keep partial text); needs a store test.
- **Next action:** step 5 (web SSE parser + `ChatApi.stream`)

## Roadmap
| # | Feature | Scope | Status |
|---|---|---|---|
| F0–F5 | Shop: setup, auth, products, orders, web customer, web admin | api + web | ✅ Done (merged into `dev`) |
| F6 | Order proposals | api: migration, `ProposalsService`, `propose`, `POST /order-proposals/:id/confirm` + `cancel`, X1–X12 | ✅ Done (merged into `dev`) |
| F7 | Chat assistant | api: `POST /chat`, `LlmClient` (Gemini + Mock), tools, ports, system prompt, rate limit, S1–S17, L1–L7 | ✅ Done (merged into `dev`) |
| F8 | Chat UI | web: floating button, panel, product cards, proposal card, UC1–UC9 | ✅ Done (merged into `dev`) |
| F9 | Streaming (optional) | api + web: `POST /chat/stream` (SSE), one loop for both endpoints, Stop button | 🟡 In progress |

F6 and F8 can run in parallel (api vs web) once the proposal response shape (architecture §8.2) is fixed.
F7 depends on F6 (the `propose_order` tool uses `ProposalsService`).

## Decisions
| Date | Decision | Why |
|---|---|---|
| — | Assistant is a module inside the API (modular monolith), not a separate service | Mostly I/O wait on the LLM; provider quota is the bottleneck; can split later via ports |
| — | The model can only propose; only the Confirm button buys | The model is untrusted (mistakes, prompt injection) |
| — | Proposal TTL 10 minutes | Balance between convenience and price changes |
| — | Confirm rejects with `PRICE_CHANGED` if any price differs from the proposal | Customer pays exactly what they saw |
| — | `summarize_my_orders` computes totals in SQL | Models make arithmetic mistakes |
| — | Chat history lives on the client (`sessionStorage`), not in the DB | Stateless server; less scope |
| — | Rate limit is per API instance for now | Global limit needs Redis; documented limitation |
| — | Gemini free tier (Flash) behind `LlmClient`; Mock in all automated tests | Free; quota is small; tests must be deterministic |
| 2026-12-21 | Confirm's claim sets only `confirmed_at`; a final UPDATE sets `status = 'CONFIRMED'` + `order_id` together | The CHECK links them and Postgres can't defer a CHECK (architecture §9.3 updated) |
| 2026-12-21 | One stock UPDATE for cart orders and confirm: `AND ($3::int IS NULL OR price_cents = $3::int)` in `modules/orders/order-placement.ts` | No second copy of the stock logic; `$3` is NULL for `POST /orders` |
| 2026-12-21 | `ProposalsService.create` validates with `PlaceOrderDto` (class-validator) | Same limits as orders, one definition |
| 2026-12-21 | Proposal warnings only while `OPEN`; text "Only N left of <name>" even when N = 0 | A cancelled/confirmed proposal can't be bought; spec wording |
| 2026-12-21 | Gemini `providerData` = the model's whole `candidates[0].content`, replayed unchanged | Gemini 3 thought signatures must go back as-is; this is what the SDK's own loop does |
| 2026-12-21 | No `retryOptions` on the Gemini client | Without it the SDK makes exactly one attempt: our 15 s deadline holds and 429s don't burn quota |
| 2026-12-21 | Deadline = abort signal + `Promise.race` in `ChatService.generate` | Holds even if a client ignores the signal |
| 2026-12-21 | `CatalogPort.getById(user, productId)` (spec had no user) | Reuses `ProductsService.getById` visibility rules instead of a second lookup |
| 2026-12-21 | Order dates for the assistant are whole Israel-time days, converted in SQL (`::timestamp AT TIME ZONE`) | DST-correct; the model never converts time zones; `createdAt` sent as local "YYYY-MM-DD HH:mm" |
| 2026-12-21 | Every e2e app overrides `LLM_CLIENT` with a `MockLlmClient` (`test/support/create-test-app.ts`) | No e2e test can reach Gemini, whatever `.env` says |
| 2026-12-21 | Dev model: `gemini-3.5-flash-lite` (user set it in `.env`) | 3.8 Flash was too slow for the 15 s timeout (rounds timed out); Flash-Lite answers rounds in < 1 s |
| 2026-12-21 | Chat deadlines are config: `LLM_CALL_TIMEOUT_MS` = 30000 per model call, `CHAT_TURN_BUDGET_MS` = 60000 per turn; budget spent → loop stops, no further tools, 503 | One slow call can't eat a whole turn, and a turn can't run past what a browser waits for |
| 2026-12-21 | Gemini thinking = lowest level the model accepts (`minThinkingLevel`): `MINIMAL` for 3.x Flash / Flash-Lite, `LOW` for `gemini-3.8-flash` and 3.x Pro | Latency; per the docs 3.x can't turn thinking off |
| 2026-12-22 | F9: streamed Gemini rounds keep every chunk's `Content` in order, unchanged, as `providerData` (a list) and replay them as consecutive model turns | Docs don't cover signatures in streamed `generateContent`; this is what the SDK's own `Chat.sendMessageStream` records (`processStreamResponse` → `recordHistory`) |
| 2026-12-22 | F9: text from every round is streamed; rounds are joined with a blank line (`ROUND_TEXT_SEPARATOR`) in the deltas and in `reply` | A round is only known to be the last when it ends; "Let me check." + answer must not run together |
| 2026-12-22 | F9: blocked reason via a chat-module `ChatBlockedError extends ChatUnavailableError`; `stream()` adds `details: { reason: 'blocked' }` | `common/errors` is outside F9's allowed files; `/chat` JSON stays the same |
| 2026-12-22 | F9: `SseWriter` (headers + flush on open, `: ping` every `SSE_HEARTBEAT_MS` = 15 s, `res.on('close')` + `!writableEnded` → abort signal, no writes after close); controller consumes the rate limit before opening it | ST3: everything that can fail as JSON runs before the first header |
| 2026-12-22 | F9 web: `ChatApi.stream()` uses `fetch` + `ReadableStream` (not `HttpClient`); failures before the stream are `HttpErrorResponse` (JSON body, status 0 for network/early end), 401 → shared `handleUnauthorized`, 404 or no body → falls back to `POST /chat` as events | `HttpClient` can't hand over a streamed body; the store keeps one error mapping for both endpoints |
| 2026-12-22 | F9 web store: a failed stream keeps the assistant message (marked `failed`, with its products/proposal) and adds the F8 error bubble with Retry; a message with nothing left (e.g. 429, blocked with no products) is removed, so pre-stream errors look exactly like F8 | One Retry path for both endpoints; the blocked text never stays on screen |
| 2026-12-22 | F9 web UI: the step row ("Thinking…", "Searching products…"…) lives in the streaming message and disappears when text arrives; the log region is `aria-busy` while streaming | Step after text ("Let me check." → search) stays visible; screen readers announce the final message, not each chunk |
| 2026-12-22 | F9: `ChatService.stream()` maps errors with `AllExceptionsFilter.map()` (public) | Same `{ code, message, details }` as JSON responses, no second mapping |
| 2026-12-21 | F8: chat cleared only on explicit logout (`ChatStore.forgetUser` in `App.logout`); a 401 only drops the user from memory | Spec: 401 keeps history; logout must not leak it to the next user |
| 2026-12-21 | F8: proposal card adds a `cancelling` state; non-409 confirm/cancel failures return to `open` with a notice | Both endpoints are idempotent, so retrying is safe; result of a network failure is unknown |
| 2026-12-21 | F8: assistant replies are cut to 2000 chars in the history sent to `/chat` | API DTO caps content at 2000; a long reply would otherwise break every later request |
| 2026-12-21 | F8: launcher and panel are `@defer`red; `ChatStore` is eager (shell needs `useUser`/`forgetUser`) | Initial bundle +24 kB raw / +3.5 kB gzip |
| 2026-12-21 | Money strings via `common/money/format-cents.ts` (`en-US`, ILS → "₪1,234.50") | One deterministic formatter for the API (F7 tools use it too) |

## Notes for the next agent (gotchas)
- `dataSource.query()` returns `[rows, count]` for UPDATE; always use `queryRows` / `queryRowsOnce`.
- Cursor timestamps must stay as text with microseconds; never pass through a JS `Date`.
- Every new migration must be registered in `api/src/database/migrations/index.ts`; migrations run from `dist/`.
- ESM: `.js` in relative imports; `Relation<T>` on entity relations.
- e2e tests run on `shop_test` and leave tagged data behind; don't rely on empty tables.
- Order internals live in `modules/orders/order-placement.ts` (`reserveAndInsertOrder`, `explainReservationFailure`, `reservationError`, `orderTotalCents`, `runnerOf`). Reuse them; don't copy the SQL.
- In the stock UPDATE, `$3` must stay in the SQL even when unused: Postgres can't infer the type of a parameter that appears nowhere.
- F7: create proposals through `ProposalsService.create(user, items)` (exported by `ProposalsModule`). It throws `ValidationError`, `ProductNotFoundError`, `ProductUnavailableError`; turn them into tool error results.
- e2e for proposals: create them via `app.get(ProposalsService)`; there is no HTTP create endpoint.
- **@google/genai 3.12 quirks:** tools go in `config.tools[{ functionDeclarations }]` with `parametersJsonSchema` (not `parameters`); `systemInstruction` and `abortSignal` go in `config`; function results are one `{ role: 'user', parts: [{ functionResponse: { id?, name, response } }] }`; errors are `ApiError` with `.status`; retries only if `httpOptions.retryOptions` is set; automatic function calling only with callable tools (we pass plain declarations). Docs at ai.google.dev now redirect to aistudio.google.com and mostly describe the newer Interactions API; the installed `.d.ts` was the reliable source.
- npm blocks `protobufjs`'s postinstall script (an `@google/genai` dependency); the SDK works without it. Don't approve install scripts without asking.
- `npm run lint` exits 0 even with warnings: check its output (`grep -c warning`), not just the exit code.
- `LLM_PROVIDER=mock` with no script answers a fixed "mock mode" text: F8 can be built without Gemini quota.
- **Web typography:** `mat-font-*` classes are used since F4 but never emitted (theme has no `mat.system-classes()`), so they do nothing. The chat maps them to `--mat-sys-*` type tokens locally (`features/chat/chat-typography.ts`). Turning on system classes globally would change F4/F5 visuals — ask first.
- CDK `cdkTextareaAutosize` sizes the content box: put border/padding on a wrapper, not on the textarea (with `border-box` it collapses to one line minus padding).
- `viewChild('ref')` on an element with a Material directive (e.g. `mat-fab`) returns the directive; use `{ read: ElementRef }`.
- `white-space: pre-wrap` shows template whitespace: keep `{{ text }}` tight inside its element.
- Web visual checks: stub `/chat` and `/order-proposals/*` with CDP `Fetch.requestPaused` (answer the CORS preflight too); no quota, no DB changes.
- **Gemini thinking (docs checked 2026-12-21, aistudio.google.com/docs/thinking; ai.google.dev redirects there):** 3.x uses `thinkingLevel` (`thinkingBudget` is to be replaced); thinking can't be turned off, `minimal` is "near-off". `gemini-3.5-flash-lite` defaults to `minimal`; `gemini-3.8-flash` defaults to medium and rejects `minimal` (error). The docs advise `medium`/`high` on Flash-Lite for tool-calling agents ("prevent premature tool termination"): if the model stops calling tools, raise it to `low` first. SDK: `config.thinkingConfig.thinkingLevel` with `ThinkingLevel` (docs only show the Interactions API; the installed `.d.ts` confirms the field).
- F9 web tests: components that send through the real `ChatApi` must stub `fetch` (404 → `POST /chat` fallback), then answer `/chat` with `vi.waitFor(() => http.expectOne(...))` since the fallback starts after an `await`. The initial-bundle budget warning (500 kB) predates F9 (600.4 kB before, 601.9 kB after).
- F9 chat loop: first chunk within min(`LLM_CALL_TIMEOUT_MS`, budget left), later chunks within min(`STREAM_IDLE_TIMEOUT_MS` = 15 s, budget left); a client disconnect (abort signal) rejects the wait, aborts the provider call and stops before any further tool.
- The chat log line has `firstTokenMs=`, `roundMs=` (each model call) and `httpStatus=` (when Gemini returned one); still no message content.
- The dev seed has no mugs: the spec's example prompts about mugs get a "none found" answer; use a seeded product for manual checks.
- Stream e2e: Supertest `.buffer(true).parse(fn)` with the raw `IncomingMessage` reads the whole event stream (`test/chat-stream.e2e-spec.ts`).
- Chat e2e: one shared `MockLlmClient`, `reset()` in `beforeEach`, then `enqueue(...)` the script; assert what the model received via `llm.requests`.

## Open questions
- (none yet)

## Proposed doc changes
- (none yet)

## Known gaps / tech debt
- `POST /orders` (cart checkout) has no idempotency key; only the UI disables the button.
- `shop_test` is never truncated between runs.
- Global rate limiting not implemented.
- Chat search is a plain name `ILIKE` substring: multi-word queries that aren't a substring of the name find nothing (the prompt asks for 1–2 keywords).
- If the model fails after `propose_order` ran in an earlier round, the request is a 503 and the open proposal simply expires (10 min).
- Cancel of a proposal not checked against the real model (stubbed visual check + unit tests only). 8 real messages used in F8 checks.
- F9: with flash-lite, text arrives at the end of the turn (after the tool rounds), so streaming mainly shows the steps; deltas of one round land within ~50 ms. 4 real messages used in F9 checks; one real order placed in dev (2 × Ceramic Pour-Over Coffee Set).
- Mobile: the chat FAB can cover the last card's button at the very bottom of a page (no extra bottom padding on `main`).
- Pre-existing: `mat-font-*` utility classes are not generated app-wide (see gotchas).
- Web initial bundle is over the 500 kB budget (`ng build` warning): 600.4 kB before F9, 601.9 kB after (+1.5 kB). Predates F9; not addressed.

## Done
- F0–F8 and `fix/chat-llm-timeout`: see `git log` on `dev`. F8 manual checks: real Flash-Lite search → propose → confirm 201 → confirm again 200 (no second order), 9 s.

## Session log
| Date | Feature | Summary |
|---|---|---|
| 2026-12-22 | F8 | Real Flash-Lite confirm flow: search → propose → confirm 201 → My orders → confirm again 200 (no 2nd order); 9.0 s |
| 2026-12-21 | fix, F8 | `fix/chat-llm-timeout` merged into `dev` (api 235 unit + 102 e2e); `dev` merged into F8 (web 102); one real Flash-Lite message: searched twice, answered "no mugs", 2.5 s |
| 2026-12-21 | F8 | F8 built on `feature/f8-chat-ui`: API services, ChatStore, launcher/panel/bubbles/product + proposal cards, shell mount; web 102, api 216 + 102 e2e pass; visual check with stubbed API; manual Gemini check blocked (old API on :3000) |
| 2026-12-21 | F7 | F7 built: config, LlmClient (Gemini + Mock), ports, 6 tools, loop, prompt, rate limit; 216 unit + 102 e2e pass; fail-proofs for S6 and the user-id privacy test done |
| 2026-12-21 | F5, F6 | F5 merged into `dev`. F6 built: migration, `ProposalsService.create`, confirm/cancel, shared order placement; 107 unit + 81 e2e pass; fail-proofs for X2 and X4 done |