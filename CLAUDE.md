# CLAUDE.md

Stockwise: an online shop with limited stock (Angular + NestJS + PostgreSQL).
Current project: an **AI shopping assistant** (chat) that answers questions about the catalog and the
customer's orders, and can **propose** orders that the customer confirms with a button.

## Before any work — every session, every task
Read these files in full, in this order, before planning or writing anything:
1. `context/ai-workflow-rules.md` — how you work here: plan first, wait for approval, boundaries, git
2. `context/architecture.md` — what the system is: requirements, design, data model, API, edge cases
3. `context/code-standards.md` — structure and conventions
4. `context/progress-tracker.md` — where we are, decisions, gotchas, open questions
5. The spec of the current feature in `context/features/` (named in the tracker)

Then run `git status` and `git branch`, and present your plan. **Do not write code before I approve.**
If a request conflicts with these files, stop and ask.

## Non-negotiable rules (short version)
- Plan → approval → small steps → tests → report → wait.
- Stock changes only via the atomic conditional `UPDATE ... WHERE stock >= $qty` in a transaction. Never read-then-write.
- The current user comes only from the JWT. Tools have no `userId`.
- The LLM is untrusted: it can only propose orders; only `POST /order-proposals/:id/confirm` buys.
- Never call the LLM inside a DB transaction. Never call the real LLM in automated tests.
- No new dependencies, schema/API changes, config changes or destructive commands without approval.
- Never edit `context/*.md` or this file, except `context/progress-tracker.md`, which you update after every step.
- Never claim done without running the tests (all of them, including F0–F5).
- Every feature on `feature/<id>-<name>` from `dev`; merge only after my approval.

## Commands
```bash
docker compose up -d                       # Postgres on host port 5434 (dev "shop", test "shop_test")

# API
cd api
npm run build                              # migrations and seed run from dist/
npm run migration:run
npm run seed                               # admin@shop.com, customer@shop.com, sample products
npm run start:dev
npm test                                   # unit (Vitest)
npm run test:e2e                           # e2e on shop_test
npm run lint && npx tsc --noEmit

# Web
cd web
npm start                                  # http://localhost:4200
npm test
npm run build
```

## Environment
`.env` at the repo root (see `.env.example`). Chat adds: `LLM_PROVIDER` (`gemini` | `mock`),
`GEMINI_API_KEY`, `GEMINI_MODEL` (copy the exact model id from Google AI Studio).
Never commit `.env` or print keys.