# Progress tracker

> The only context file agents may edit. Update it at the end of every step and every session.
> Write for a future agent with no memory of this session. Keep it short; replace stale lines.

## Current focus
- **Project:** AI shopping assistant (architecture.md §4.2)
- **Current feature:** F7 — in progress (plan approved)
- **Branch:** `feature/f7-chat-assistant`
- **Spec:** `context/features/f7-chat-assistant.md`
- **Steps:** 1 config + errors + SDK ✅ · 2 read SDK docs ✅ · 3 LLM clients ✅ · 4 orders/products methods + ports ✅ · 5 tools ✅ · 6 prompt + rate limit + loop + endpoint ✅ · 7 e2e ✅ · 8 wrap-up
- **Next action:** step 8

## Roadmap
| # | Feature | Scope | Status |
|---|---|---|---|
| F0–F5 | Shop: setup, auth, products, orders, web customer, web admin | api + web | ✅ Done (merged into `dev`) |
| F6 | Order proposals | api: migration, `ProposalsService`, `propose`, `POST /order-proposals/:id/confirm` + `cancel`, X1–X12 | ✅ Done (merged into `dev`) |
| F7 | Chat assistant | api: `POST /chat`, `LlmClient` (Gemini + Mock), tools, ports, system prompt, rate limit, S1–S17, L1–L7 | 🟡 In progress |
| F8 | Chat UI | web: floating button, panel, product cards, proposal card, UC1–UC9 | ⬜ Not started |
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

## Open questions
- (none yet)

## Proposed doc changes
- (none yet)

## Known gaps / tech debt
- `POST /orders` (cart checkout) has no idempotency key; only the UI disables the button.
- `shop_test` is never truncated between runs.
- Global rate limiting and token streaming not implemented.

## Done
- F0–F6: see `git log` on `dev`.

## Session log
| Date | Feature | Summary |
|---|---|---|
| 2026-12-21 | F5, F6 | F5 merged into `dev`. F6 built: migration, `ProposalsService.create`, confirm/cancel, shared order placement; 107 unit + 81 e2e pass; fail-proofs for X2 and X4 done |