# Roadmap

> Time budget: 90 minutes. Backend correctness first, UI second.
> Each feature gets its own file in `context/features/` before work starts.
> Agents must NOT edit this file.

| # | Feature | Time | Ends at | Done when |
|---|---|---|---|---|
| F0 | Setup | 10 min | 0:10 | Postgres in Docker, Nest + Angular apps run, first migration with full schema, seed (1 admin, ~10 products) |
| F1 | Auth | 8 min | 0:18 | `POST /auth/login` returns JWT, global `JwtAuthGuard`, `@Public`, `@Roles`, `@CurrentUser`, error filter |
| F2 | Products API | 15 min | 0:33 | Create, edit, deactivate, `stock-adjustments` (atomic), list with search + cursor, get by id |
| F3 | Orders API | 20 min | 0:53 | `POST /orders` atomic + all-or-nothing, list with cursor, get by id with ownership. **Concurrency e2e test passes** |
| F4 | Web: customer | 20 min | 1:13 | Themed layout, login, catalog with search + load more, order form, my orders |
| F5 | Web: admin | 10 min | 1:23 | Products table: create, edit, deactivate, adjust stock |
| — | Buffer + demo prep | 7 min | 1:30 | Run concurrency test live, rehearse the explanation of the order flow and trade-offs |

## Checkpoints
- **0:33** — if Products API isn't done, cut search to plain `ILIKE` and move on.
- **0:53** — the backend core must be done here. This is what the interview is really about.
- **1:13** — if behind, skip F5 and demo admin actions through the API (curl / HTTP file).

## Cut list (in this order if time runs short)
1. Admin UI (F5) → demo via API calls instead
2. Order details page → show items inline in the list
3. Trigram index → plain `ILIKE`
4. Cursor pagination in the UI → first page only (API still supports cursors)

## Never cut
- Atomic stock decrement in a transaction
- All-or-nothing multi-item order
- Concurrency e2e test
- Ownership check on orders
