# F2 — Products API

> Time budget: 15 minutes. We are behind schedule: keep the scope exactly as written, nothing extra.
> Depends on F1. Read `CLAUDE.md` and all files in `context/` before starting. Present a plan and wait for approval.
> Git: create `feature/f2-products` from `dev` before writing any code (`ai-workflow-rules.md` §6).

## Goal
Admins manage products and stock safely under concurrency; everyone can browse and search the catalog
with cursor pagination. The cursor helper built here is reused by orders in F3.

## Endpoints (architecture §5)

| Method | Path | Who | Success |
|---|---|---|---|
| GET | `/products?search=&limit=&cursor=&includeInactive=` | Logged-in | 200 `{ data, nextCursor }` |
| GET | `/products/:id` | Logged-in | 200 product |
| POST | `/products` | `@Roles(ADMIN)` | 201 product |
| PATCH | `/products/:id` | `@Roles(ADMIN)` | 200 product |
| POST | `/products/:id/stock-adjustments` | `@Roles(ADMIN)` | 200 product (with new stock) |

**Product response:** `{ id, name, description, priceCents, stock, isActive, createdAt, updatedAt }`.
Never return the entity directly; map to a response DTO.

## Rules

### Create — `POST /products`
- Body: `name` (string, trimmed, 1–200 chars), `description` (optional, max 2000),
  `priceCents` (integer, 0–10,000,000), `stock` (integer, 0–1,000,000).
- Invalid values → 400 `VALIDATION_ERROR` (edge case M1).

### Edit — `PATCH /products/:id`
- Body: any of `name`, `description`, `priceCents`, `isActive`, with the same validation.
- Empty body → 400 `VALIDATION_ERROR` (M2).
- `stock` in the body → 400 (M3). This should come for free from `forbidNonWhitelisted`; test it anyway.
- Deactivating an already inactive product → 200, no error (M5).
- Set `updated_at = now()` explicitly.
- Unknown id → 404 `NOT_FOUND`. Invalid UUID → 400 (`ParseUUIDPipe`, mapped to our error shape).

### Stock adjustment — `POST /products/:id/stock-adjustments`
- Body: `{ delta }`, a non-zero integer between −100,000 and 100,000 (M4).
- **One atomic conditional statement. No read-then-write:**
  ```sql
  UPDATE products
  SET stock = stock + $delta, updated_at = now()
  WHERE id = $id AND stock + $delta >= 0
  RETURNING *;
  ```
- No row returned → one read to choose the error: product missing → 404 `NOT_FOUND`,
  otherwise → 409 `STOCK_BELOW_ZERO` with `details: { productId, currentStock, delta }` (C6).
  The read only picks the message; it never decides the update.
- Works on inactive products too (admins may restock before reactivating).

### Read — `GET /products/:id`
- Customers: inactive → 404 `NOT_FOUND` (A5). Admins: see it.

### List and search — `GET /products`
- `search`: trimmed; empty or whitespace → no filter (P2); longer than 100 chars → 400 (P3).
- **Escape `\`, `%` and `_`** in the search term before using it in `ILIKE '%' || $term || '%' ESCAPE '\'` (P1).
- Customers always get active products only. `includeInactive=true` is honored for admins only;
  for customers it is ignored.
- `limit`: default 20, integer 1–100, otherwise 400 (P5).
- Order: `created_at DESC, id DESC`. Fetch `limit + 1` to decide `nextCursor`.

## Cursor helper (`common/pagination/`) — reused in F3
- `encodeCursor({ createdAt, id })` → base64url of JSON. `decodeCursor(str)` → validated object.
- Malformed base64, bad JSON, missing fields, invalid UUID or invalid timestamp → 400 `INVALID_CURSOR` (P4).
  Add `InvalidCursorError` to `common/errors`.
- **Precision trap:** Postgres `timestamptz` stores microseconds; a JS `Date` keeps only milliseconds.
  If the cursor goes through `Date`, rows with the same millisecond get skipped or repeated (P6, P7).
  Select the cursor value as text from the DB (e.g. `created_at::text` or a `to_char` with microseconds)
  and compare with `$1::timestamptz` in SQL. Never round-trip it through `Date`.
- Generic type `CursorPage<T> = { data: T[]; nextCursor: string | null }`.

## Errors added in this feature
`InvalidCursorError` (400 `INVALID_CURSOR`), `StockBelowZeroError` (409 `STOCK_BELOW_ZERO`).
Nothing else.

## Out of scope
Orders, product images, categories, sorting options, hard delete, caching, any web work.

## Tests (Vitest unit, Supertest e2e on `shop_test`; tests create their own data)

Unit:
- Cursor helper: round-trip; each kind of invalid cursor → `InvalidCursorError`.
- Search escaping: `%`, `_`, `\`.
- `ProductsService`: stock adjustment error selection (404 vs 409).

e2e:
- [ ] A1: customer token on `POST /products`, `PATCH`, `stock-adjustments` → 403.
- [ ] M1: negative price, empty name, negative stock → 400.
- [ ] M2: empty PATCH → 400. M3: PATCH with `stock` → 400.
- [ ] M5: deactivate twice → 200 both times.
- [ ] A5: customer `GET` inactive product → 404; admin → 200.
- [ ] Customer list never includes inactive products, even with `includeInactive=true`.
- [ ] P1: a product named `50% off_deal` is found by searching `%` or `_` literally, and `%` alone doesn't match everything.
- [ ] P4: tampered cursor → 400 `INVALID_CURSOR`.
- [ ] P6/P7: create 25 products **in one INSERT so many share the same `created_at`**, page through with
      `limit=7` → every product exactly once, no duplicates, no gaps.
- [ ] C6: stock 3, delta −5 → 409 `STOCK_BELOW_ZERO`, stock still 3.
- [ ] **C5 concurrency: stock 5, 20 concurrent adjustments of −1 → exactly 5 succeed (200), 15 get 409, final stock 0.**
- [ ] **C5 concurrency: stock 10, 10 concurrent +1 and 10 concurrent −1 → all 200, final stock 10.**

## Acceptance criteria
- [ ] All tests above pass; lint and `tsc --noEmit` pass; F1 tests still pass.
- [ ] No read-then-write anywhere in stock code.
- [ ] Every query is parameterized; no string-built SQL with user input.
- [ ] Changes limited to `modules/products/`, `common/pagination/`, `common/errors/`, `app.module.ts`, tests.

## Report back
Acceptance checklist with evidence (test output), files changed, anything you assumed.
Then wait for my approval before merging `feature/f2-products` into `dev`.
