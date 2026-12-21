# F6 — Order proposals

> Budget: ~25 minutes. API only (`api/`). Do not touch `web/`.
> Read `CLAUDE.md` and every file in `context/` first. Present a plan and wait for approval.
> Git: `feature/f6-proposals` from `dev`. Update `progress-tracker.md` at the end of each step.

## Goal
Introduce **order proposals**: a draft order with fixed prices that does not touch stock, and an atomic,
idempotent **confirm** that turns it into a real order using the existing stock logic.
F7's `propose_order` tool will call `ProposalsService.create`. F6 has **no HTTP endpoint for creating
proposals** (only the model creates them, in F7).

References: architecture §4.2, §7.2, §8.2, §8.3, §9.2, §9.3, §10.1 (X1–X12).

## Scope

### 1. Migration (new file, registered in `migrations/index.ts`)
Exactly the SQL in architecture §7.2: `proposal_status` enum (`OPEN`, `CONFIRMED`, `CANCELLED`),
`order_proposals`, `order_proposal_items`, the `CHECK` linking `CONFIRMED` ↔ `order_id`, the index.
Run it on `shop` and `shop_test`. `migration:revert` must work.

### 2. Entities and module
- `modules/proposals/`: `ProposalsModule`, `ProposalsService`, `ProposalsController`, `dto/`,
  entities `OrderProposal`, `OrderProposalItem` (`Relation<T>` on relations), status enum.
- Constants: `PROPOSAL_TTL_MINUTES = 10`. Reuse order limits (`MAX_QUANTITY_PER_LINE`, max lines)
  from the orders module; don't redefine them.

### 3. `ProposalsService.create(user, items)` — used by F7, tested directly
1. Validate: 1–50 lines, quantity integer 1–100, UUIDs. Merge duplicates (reuse `mergeAndSortItems`).
2. Read the products in one query (`WHERE id = ANY($1)`).
   Missing → `ProductNotFoundError`; inactive → `ProductUnavailableError` (F7 turns these into tool error results).
3. Insert the proposal + items in one transaction with **current DB prices**,
   `expires_at = now() + PROPOSAL_TTL_MINUTES`, total computed from those prices
   (same `PG_INTEGER_MAX` overflow check as orders).
4. Return `ProposalResponse` (architecture §8.2), including `availableStock` per item and a warning
   for each item where `quantity > stock` ("Only N left of <name>"). Stock is **not** changed.

### 4. `POST /order-proposals/:id/confirm` — `@Roles(UserRole.CUSTOMER)`
Follow architecture §9.3 exactly, inside `withTransactionRetry`:
1. **Claim:** `UPDATE order_proposals SET confirmed_at = now() WHERE id AND user_id AND status = 'OPEN' AND expires_at > now() RETURNING`.
   It sets only `confirmed_at` (it exists to lock the row); see step 5.
2. Load the proposal items, sorted by `product_id`.
3. Per item: `UPDATE products ... WHERE id AND is_active AND stock >= qty AND price_cents = proposal price RETURNING`.
4. Insert `orders` + `order_items` with the proposal prices.
5. `UPDATE order_proposals SET status = 'CONFIRMED', order_id = $orderId` in one statement
   (the CHECK requires both together and Postgres can't defer a CHECK).
6. Commit → **201** with the order (`OrderResponse`, same shape as `POST /orders`).

Failures (decided **after** the transaction, with one read; the read never decides a sale):
- Claim found no row: not found or other user → 404 `NOT_FOUND`; `CONFIRMED` → **200 with the existing order**;
  `CANCELLED` → 409 `PROPOSAL_CANCELLED`; `OPEN` but expired → 409 `PROPOSAL_EXPIRED`.
- An item update found no row → rollback (proposal stays `OPEN`) → `PRODUCT_NOT_FOUND`,
  `PRODUCT_UNAVAILABLE`, `PRICE_CHANGED` (`details: { productId, oldPriceCents, newPriceCents }`)
  or `INSUFFICIENT_STOCK` (`details: { productId, requested, available }`), checked in that order.

**Reuse, don't duplicate:** refactor the order-placing internals in `OrdersService` into a shared
function (e.g. `reserveAndInsertOrder(runner, userId, lines, expectedPrices?)`) used by both
`POST /orders` and confirm. With `expectedPrices` the UPDATE adds `AND price_cents = $3`.
All F3 tests must still pass unchanged.

Return status: 201 for a new order, 200 for an already-confirmed proposal. Set it explicitly in the
controller (e.g. `@Res({ passthrough: true })`), keep the controller thin.

### 5. `POST /order-proposals/:id/cancel` — `@Roles(UserRole.CUSTOMER)`
- `UPDATE order_proposals SET status = 'CANCELLED' WHERE id AND user_id AND status = 'OPEN' RETURNING`.
- No row → one read: not found / other user → 404; already `CANCELLED` → 200 (idempotent);
  `CONFIRMED` → 409 `PROPOSAL_ALREADY_CONFIRMED`.
- Cancelling an expired `OPEN` proposal is allowed (200).
- Returns `ProposalResponse`.

### 6. Errors (add to `common/errors`)
`ProposalExpiredError` (409 `PROPOSAL_EXPIRED`), `ProposalCancelledError` (409 `PROPOSAL_CANCELLED`),
`ProposalAlreadyConfirmedError` (409 `PROPOSAL_ALREADY_CONFIRMED`), `PriceChangedError` (409 `PRICE_CHANGED`).
All four are listed in architecture §8.3.

## Approved dependencies
None.

## Out of scope
Chat, tools, LLM, `POST /order-proposals` (creation over HTTP), listing proposals, web work.

## Tests

**Unit (Vitest)**
- `create`: price snapshot from DB, total, warnings when quantity > stock, merge duplicates,
  limits (X11), missing/inactive product errors.
- Error selection after a failed claim (404 / 200-existing / cancelled / expired).
- Error selection after a failed item update (not found / unavailable / price changed / stock).

**e2e (Supertest, `shop_test`, tests create their own data and call `ProposalsService.create` from the testing module)**
- [ ] X1: confirm twice sequentially → 201 then 200, **same order id**, one order row.
- [ ] **X2: 10 concurrent confirms of one proposal → exactly one order; every response has that order id.**
- [ ] X3: expired proposal (set `expires_at` in the past in the test) → 409 `PROPOSAL_EXPIRED`, stock unchanged.
- [ ] X4: price changed after the proposal → 409 `PRICE_CHANGED` with old/new prices; stock unchanged; proposal still `OPEN`.
- [ ] X5: stock dropped below the proposal quantity → 409 `INSUFFICIENT_STOCK`; proposal still `OPEN`.
- [ ] X6: product deactivated → 409 `PRODUCT_UNAVAILABLE`.
- [ ] X7: another customer confirms or cancels my proposal → 404; nothing changes.
- [ ] X8: confirm a cancelled proposal → 409 `PROPOSAL_CANCELLED`; cancel a confirmed one → 409 `PROPOSAL_ALREADY_CONFIRMED`;
      cancel twice → 200 both times.
- [ ] **X9: two proposals (two customers) for the last unit, confirmed concurrently → one 201, one 409 `INSUFFICIENT_STOCK`, stock 0.**
- [ ] X12: two-item proposal where the second item fails → no stock change on either item, no order rows.
- [ ] L1: admin token on confirm/cancel → 403.
- [ ] Invalid UUID in the path → 400.
- [ ] The confirmed order appears in `GET /orders` for that customer with the proposal prices.

Prove the key tests can fail: temporarily remove `AND status = 'OPEN'` from the claim and confirm X2 fails;
temporarily remove the price condition and confirm X4 fails. Mention it in the report.

## Acceptance criteria
- [ ] All tests above pass, plus **all F0–F5 tests** (unit + e2e); lint and `tsc --noEmit` pass.
- [ ] Stock is only changed through the shared conditional UPDATE; no read-then-write; no second copy of order logic.
- [ ] Every query parameterized; the LLM is not involved anywhere in F6.
- [ ] Changes limited to: `modules/proposals/`, `modules/orders/` (shared-function refactor only),
      `common/errors/`, `common/money/` (shared cents formatter), `database/` (migration + entities list),
      `app.module.ts`, tests.
- [ ] `progress-tracker.md` updated: F6 status, decisions, gotchas.

## Report back
Checklist with evidence (test output, especially X2 and X9), `git diff --stat`, edge cases covered,
assumptions. Then wait for approval before merging `feature/f6-proposals` into `dev`.