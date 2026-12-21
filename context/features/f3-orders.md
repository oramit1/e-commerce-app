# F3 — Orders API

> Time budget: 20 minutes. This is the core of the whole app: correctness over everything else.
> Depends on F2 (reuses the cursor helper and products). Read `CLAUDE.md` and all files in `context/`
> before starting. Present a plan and wait for approval.
> Git: create `feature/f3-orders` from `dev` before writing any code (`ai-workflow-rules.md` §6).

## Goal
Customers place orders of one or more products. Under any amount of concurrency: stock never goes
negative, an order is all-or-nothing, the last unit goes to exactly one buyer, and the price charged
is the price in the database at that moment.

## Endpoints (architecture §5)

| Method | Path | Who | Success |
|---|---|---|---|
| POST | `/orders` | `@Roles(CUSTOMER)` | 201 order |
| GET | `/orders?limit=&cursor=&userId=` | Logged-in | 200 `{ data, nextCursor }` |
| GET | `/orders/:id` | Owner or admin | 200 order |

**Order response:**
```json
{
  "id": "...", "userId": "...", "status": "CREATED", "totalCents": 13000, "createdAt": "...",
  "items": [
    { "productId": "...", "productName": "Mug", "quantity": 2, "unitPriceCents": 4000, "lineTotalCents": 8000 }
  ]
}
```
`unitPriceCents` is the snapshot from `order_items`. `productName` is the current product name (joined).

## Place an order — `POST /orders`

### Input
- Body: `{ items: [{ productId, quantity }] }`.
- `items`: 1–50 entries (O1, O3). `productId`: UUID (O5). `quantity`: integer 1–100 (O2, O3).
- Unknown fields such as `price` or `userId` → 400 via whitelist (O8). Limits as named constants.
- Admin token → 403 (A7).

### Flow (architecture §6) — implement exactly this
1. **Merge** duplicate `productId`s, summing quantities (O4). Re-check the 100 limit after merging.
2. **Sort** by `productId` so every transaction locks rows in the same order (C4).
3. In **one transaction**, for each item in that order:
   ```sql
   UPDATE products
   SET stock = stock - $qty, updated_at = now()
   WHERE id = $id AND is_active = true AND stock >= $qty
   RETURNING id, price_cents;
   ```
4. If any UPDATE returns no row: **throw inside the transaction** so everything rolls back (C3).
   Then, outside the decision, one read picks the error:
   - product doesn't exist → 404 `PRODUCT_NOT_FOUND` (O6)
   - inactive → 409 `PRODUCT_UNAVAILABLE` (O7, C7)
   - otherwise → 409 `INSUFFICIENT_STOCK` with `details: { productId, requested, available }`
5. Compute line totals and the order total **from the prices returned by the UPDATEs** (C8).
   If the total exceeds the Postgres `INTEGER` max (2,147,483,647) → throw inside the transaction,
   400 `VALIDATION_ERROR` (`ORDER_TOTAL_TOO_LARGE` in details). (50 lines × 100 × 10,000,000 can overflow.)
6. Insert into `orders`, then all `order_items` in one multi-row INSERT.
7. Commit, return 201 with the full order.

### Retry
- Wrap the **whole transaction** (not single statements) in a retry helper.
- Retry only on Postgres `40P01` (deadlock) and `40001` (serialization failure): up to 3 attempts,
  random backoff 10–50 ms. After that → 503 `SERVICE_BUSY`. Any other error → no retry.
- Add `ServiceBusyError`, `ProductNotFoundError`, `ProductUnavailableError`, `InsufficientStockError`.

### Why this is correct (for the report and the interview)
Postgres default isolation is READ COMMITTED. When a conditional UPDATE waits on a row another
transaction locked, it **re-evaluates the WHERE on the newest committed row** after the lock is released.
So the second buyer of the last unit sees `stock = 0`, `stock >= 1` is false, no row → 409.
No `SELECT ... FOR UPDATE`, no higher isolation level needed. The `CHECK (stock >= 0)` is the safety net.

## Read orders

### `GET /orders`
- Cursor pagination with the F2 helper (same microsecond rule, same `INVALID_CURSOR`).
- Customer: always `WHERE user_id = <id from token>`. A `userId` query param is **ignored** (A3).
- Admin: all orders; optional `userId` (UUID) filter.
- Items for the whole page in **one** query: `WHERE order_id = ANY($ids)` joined to products for the name.
  No query per order (no N+1).
- Never filter by `products.is_active` here (P8).

### `GET /orders/:id`
- Owner or admin → 200. Someone else's order or unknown id → 404 `NOT_FOUND` (A2). Invalid UUID → 400.

## Out of scope
Payment, cancellation, idempotency keys (O9), order status changes, any web work.

## Tests (Vitest unit, Supertest e2e on `shop_test`; tests create their own data)

Unit:
- Merge + sort of items.
- Retry helper: retries on `40P01` / `40001`, stops after 3 → `ServiceBusyError`, no retry on other errors.
- Error selection after a failed UPDATE (404 / 409 unavailable / 409 insufficient).

e2e — concurrency (the most important tests in the repo):
- [ ] **C1: product with stock 1, 20 concurrent orders by 20 different customers → exactly one 201,
      19 × 409 `INSUFFICIENT_STOCK`, final stock 0, exactly one order row for that product.**
- [ ] **C2: stock 5, two concurrent orders of 3 → one 201, one 409, final stock 2.**
- [ ] **C3: order of [A ×1, B ×10] where B has stock 2 → 409; A's stock unchanged; no order and no order_items rows created.**
- [ ] **C4: 10 concurrent orders of (A, B) and 10 of (B, A) with enough stock → all 201, no 500/503,
      final stocks correct.**
- [ ] C8: change a product's price after the customer "saw" it, then order → order uses the new price.

e2e — input and authorization:
- [ ] O1 empty items, O2 bad quantities, O5 bad UUID, O8 extra `price` field → 400.
- [ ] O4: same product twice (1 + 2) → one line with quantity 3.
- [ ] O6 unknown product → 404 `PRODUCT_NOT_FOUND`; O7 inactive product → 409 `PRODUCT_UNAVAILABLE`; stock unchanged in both.
- [ ] A7: admin `POST /orders` → 403.
- [ ] A2: customer B gets customer A's order → 404.
- [ ] A3: customer passes `?userId=<other customer>` → still only their own orders.
- [ ] Admin sees orders of several customers; `?userId=` filters correctly.
- [ ] P8: deactivate a product after ordering → the order still shows the item with its snapshot price.
- [ ] Pagination: 15 orders, `limit=4` → each order exactly once, items included.

## Acceptance criteria
- [ ] All tests above pass, plus all F1 and F2 tests; lint and `tsc --noEmit` pass.
- [ ] No read-then-write on stock; no `SELECT ... FOR UPDATE`; every query parameterized.
- [ ] No N+1 in the list endpoint.
- [ ] Entities use `Relation<T>` (ESM rule).
- [ ] Changes limited to `modules/orders/`, `common/errors/`, `common/` retry helper, `app.module.ts`, tests.

## Report back
Acceptance checklist with evidence (test output, especially the concurrency tests), files changed,
anything you assumed. Then wait for my approval before merging `feature/f3-orders` into `dev`.
