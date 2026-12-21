# Progress tracker

> The only context file agents may edit. Update it at the end of every step and every session.
> Write for a future agent with no memory of this session. Keep it short; replace stale lines.

## Current focus
- **Project:** AI shopping assistant (architecture.md §4.2)
- **Current feature:** F8 — in progress (user said: start without a plan, stop only on conflicts)
- **Branch:** `feature/f8-chat-ui`
- **Spec:** `context/features/f8-chat-ui.md`
- **Steps:** 1 API services + models ✅ · 2 ChatStore ✅ · 3 components ✅ · 4 mount in shell ✅ · 5 visual check · 6 manual Gemini check (≤ 10 messages) · 7 wrap-up
- **Next action:** step 5 (visual check with stubbed /chat responses)

## Roadmap
| # | Feature | Scope | Status |
|---|---|---|---|
| F0–F5 | Shop: setup, auth, products, orders, web customer, web admin | api + web | ✅ Done (merged into `dev`) |
| F6 | Order proposals | api: migration, `ProposalsService`, `propose`, `POST /order-proposals/:id/confirm` + `cancel`, X1–X12 | ✅ Done (merged into `dev`) |
| F7 | Chat assistant | api: `POST /chat`, `LlmClient` (Gemini + Mock), tools, ports, system prompt, rate limit, S1–S17, L1–L7 | ✅ Done (merged into `dev`) |
| F8 | Chat UI | web: floating button, panel, product cards, proposal card, UC1–UC9 | 🟡 In progress |
| F9 | Streaming (optional) | api + web: stream reply tokens and tool-step events | ⬜ Optional |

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
- Chat e2e: one shared `MockLlmClient`, `reset()` in `beforeEach`, then `enqueue(...)` the script; assert what the model received via `llm.requests`.

## Open questions
- (none yet)

## Proposed doc changes
- (none yet)

## Known gaps / tech debt
- `POST /orders` (cart checkout) has no idempotency key; only the UI disables the button.
- `shop_test` is never truncated between runs.
- Global rate limiting and token streaming not implemented.
- Chat search is a plain name `ILIKE` substring: multi-word queries that aren't a substring of the name find nothing (the prompt asks for 1–2 keywords).
- If the model fails after `propose_order` ran in an earlier round, the request is a 503 and the open proposal simply expires (10 min).
- The manual Gemini check (spec: 5 prompts) has not been run yet; it needs the user's go-ahead (quota).

## Done
- F0–F7: see `git log` on `dev`.

## Session log
| Date | Feature | Summary |
|---|---|---|
| 2026-12-21 | F7 | F7 built: config, LlmClient (Gemini + Mock), ports, 6 tools, loop, prompt, rate limit; 216 unit + 102 e2e pass; fail-proofs for S6 and the user-id privacy test done |
| 2026-12-21 | F5, F6 | F5 merged into `dev`. F6 built: migration, `ProposalsService.create`, confirm/cancel, shared order placement; 107 unit + 81 e2e pass; fail-proofs for X2 and X4 done |