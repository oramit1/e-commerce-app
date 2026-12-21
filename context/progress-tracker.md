# Progress tracker

> The only context file agents may edit. Update it at the end of every step and every session.
> Write for a future agent with no memory of this session. Keep it short; replace stale lines.

## Current focus
- **Project:** AI shopping assistant (architecture.md §4.2)
- **Current feature:** F6 — in progress (plan approved)
- **Branch:** `feature/f6-proposals`
- **Spec:** `context/features/f6-proposals.md`
- **Steps:** 1 migration + entities ✅ · 2 errors + shared order function ✅ · 3 `create` + formatter ✅ · 4 confirm/cancel ✅ · 5 e2e + fail-proofs · 6 wrap-up
- **Next action:** step 5

## Roadmap
| # | Feature | Scope | Status |
|---|---|---|---|
| F0–F5 | Shop: setup, auth, products, orders, web customer, web admin | api + web | ✅ Done (merged into `dev`) |
| F6 | Order proposals | api: migration, `ProposalsService`, `propose`, `POST /order-proposals/:id/confirm` + `cancel`, X1–X12 | 🟡 In progress |
| F7 | Chat assistant | api: `POST /chat`, `LlmClient` (Gemini + Mock), tools, ports, system prompt, rate limit, S1–S17, L1–L7 | ⬜ Not started |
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

## Notes for the next agent (gotchas)
- `dataSource.query()` returns `[rows, count]` for UPDATE; always use `queryRows` / `queryRowsOnce`.
- Cursor timestamps must stay as text with microseconds; never pass through a JS `Date`.
- Every new migration must be registered in `api/src/database/migrations/index.ts`; migrations run from `dist/`.
- ESM: `.js` in relative imports; `Relation<T>` on entity relations.
- e2e tests run on `shop_test` and leave tagged data behind; don't rely on empty tables.

## Open questions
- (none yet)

## Proposed doc changes
- (none yet)

## Known gaps / tech debt
- `POST /orders` (cart checkout) has no idempotency key; only the UI disables the button.
- `shop_test` is never truncated between runs.
- Global rate limiting and token streaming not implemented.

## Done
- F0–F5: see `git log` on `dev`.

## Session log
| Date | Feature | Summary |
|---|---|---|
| — | — | — |