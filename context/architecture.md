# Architecture

> Source of truth for what we are building. Agents read this every session.
> Agents must NOT edit this file. Propose changes in chat instead (see `ai-workflow-rules.md`).

## 1. App overview

An online shop where products have **limited stock**. Admins manage the catalog and stock.
Customers browse, search and place orders for one or more products, and see their order history.

The core challenge is **correctness under concurrency**: stock must never go below zero, and when
two customers try to buy the last unit, exactly one succeeds.

The app must also **look good**: a clean, modern, consistent UI (see section 10).

### In scope
- Simple email login (no password), two roles: `ADMIN`, `CUSTOMER`
- Product management (admin), catalog + search (everyone)
- Placing orders with one or more items (all-or-nothing)
- Order history (customer: own orders, admin: all orders)

### Out of scope (for now)
- Real authentication (passwords, sign-up flow, OAuth)
- Payments (an order that was created successfully counts as placed)
- Order cancellation
- Duplicate-submit protection / idempotency keys (planned next, design must allow it)
- Caching, queues, multi-region, DevOps

## 2. Tech stack

| Layer | Choice |
|---|---|
| Frontend | Angular (latest stable, standalone components, signals) |
| UI | Angular Material (M3) with a custom theme + Tailwind CSS for layout and spacing |
| Backend | NestJS (TypeScript) |
| Database | PostgreSQL |
| ORM | TypeORM with migrations (`synchronize: false`) |
| Validation | class-validator / class-transformer (global `ValidationPipe`) |
| Auth | JWT issued on email login, Nest Guards for auth and roles |
| Tests | Vitest (unit), Supertest (e2e), including a concurrency test |
| Local env | Docker Compose for PostgreSQL (host port `5434`; databases `shop` for dev and `shop_test` for e2e tests) |

## 3. Requirements

### Functional
- **Roles:** `ADMIN` and `CUSTOMER`.
- **Login:** `POST /auth/login` with an email returns a JWT. An unknown email creates a `CUSTOMER`.
  Admins are created by a seed script.
- **Admin:** create and edit products, deactivate a product (soft delete, never hard delete),
  adjust stock **relatively** (`+20` / `-3`), never by setting an absolute value.
- **Catalog:** everyone can list and search products by name, with cursor pagination.
  Customers see active products only.
- **Orders:** a customer places an order with one or more `{ productId, quantity }` items.
  **All-or-nothing:** if any item lacks stock, the whole order fails and nothing changes.
  The price at purchase time is stored on each order item.
- **Order history:** customers see only their own orders; admins see all orders (optional `userId` filter).

### Non-functional
- **Consistency over availability for stock and orders.** It is better to reject an order than to
  oversell. Stock decrement is atomic, inside a transaction, and the DB enforces `stock >= 0`.
  The catalog may show slightly stale stock.
- **Scalability:** the API is stateless (can run multiple instances). Indexes for search and
  pagination. Cursor pagination everywhere. We know the DB, and especially "hot" products, is the
  bottleneck at peak (e.g. Black Friday).
- **Maintainability:** modular structure (auth, users, products, orders). `order_status` enum is the
  hook for adding payment later (`PENDING_PAYMENT`, `PAID`, `FAILED`, ...).
- **Money:** always integer cents. Never floats.

## 4. Data model (PostgreSQL)

```sql
CREATE TYPE user_role AS ENUM ('ADMIN', 'CUSTOMER');
CREATE TYPE order_status AS ENUM ('CREATED');  -- later: PENDING_PAYMENT, PAID, FAILED, CANCELLED

CREATE TABLE users (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email       TEXT NOT NULL UNIQUE,
  role        user_role NOT NULL DEFAULT 'CUSTOMER',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE products (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name         TEXT NOT NULL,
  description  TEXT,
  price_cents  INTEGER NOT NULL CHECK (price_cents >= 0),
  stock        INTEGER NOT NULL CHECK (stock >= 0),   -- last line of defense against overselling
  is_active    BOOLEAN NOT NULL DEFAULT true,         -- soft delete
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE orders (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      UUID NOT NULL REFERENCES users(id),
  status       order_status NOT NULL DEFAULT 'CREATED',
  total_cents  INTEGER NOT NULL CHECK (total_cents >= 0),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE order_items (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id          UUID NOT NULL REFERENCES orders(id),
  product_id        UUID NOT NULL REFERENCES products(id),
  quantity          INTEGER NOT NULL CHECK (quantity > 0),
  unit_price_cents  INTEGER NOT NULL CHECK (unit_price_cents >= 0),  -- price snapshot at purchase time
  UNIQUE (order_id, product_id)
);

-- Indexes
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE INDEX idx_products_name_trgm      ON products USING GIN (name gin_trgm_ops);
CREATE INDEX idx_products_active_created ON products (created_at DESC, id DESC) WHERE is_active = true;
CREATE INDEX idx_orders_user_created     ON orders (user_id, created_at DESC, id DESC);
CREATE INDEX idx_orders_created          ON orders (created_at DESC, id DESC);
CREATE INDEX idx_order_items_order       ON order_items (order_id);
```

`orders` is the receipt header (who, when, status, total). `order_items` are the receipt lines
(which product, how many, at what price). One-to-many.

## 5. API endpoints

| Method | Path | Who | Notes |
|---|---|---|---|
| GET | `/health` | Public | `{ status: "ok" }`. Infrastructure endpoint. |
| POST | `/auth/login` | Public | `{ email }` → `{ token }`. Unknown email creates a CUSTOMER. |
| GET | `/auth/me` | Any logged-in user | `{ id, email, role }` from the token. |
| GET | `/products?search=&limit=&cursor=` | Any logged-in user | Customers: active only. Admin may pass `includeInactive=true`. |
| GET | `/products/:id` | Any logged-in user | 404 for inactive products (customers). |
| POST | `/products` | Admin | Create with initial stock. |
| PATCH | `/products/:id` | Admin | Name, description, price, `isActive`. **Not stock.** |
| POST | `/products/:id/stock-adjustments` | Admin | `{ delta }`. Relative, atomic, cannot go below 0 (409). |
| POST | `/orders` | Customer | `{ items: [{ productId, quantity }] }`. 201, or 409 `INSUFFICIENT_STOCK`. |
| GET | `/orders?limit=&cursor=` | Customer / Admin | Customer: own only (user id from token, never from query). Admin: all, optional `userId`. |
| GET | `/orders/:id` | Owner / Admin | Includes items. 404 (not 403) for someone else's order. |

### Pagination (cursor)
- Sort: `created_at DESC, id DESC`. Cursor = base64 of last row's `{ createdAt, id }`, opaque to the client.
- Query `limit + 1` rows; if the extra row exists, return `nextCursor`, else `null`.
- Response: `{ data: [...], nextCursor: string | null }`. No `total`.

```sql
WHERE ... AND ($cursorCreatedAt IS NULL OR (created_at, id) < ($cursorCreatedAt, $cursorId))
ORDER BY created_at DESC, id DESC
LIMIT $limit + 1;
```

- Order lists: fetch items for the whole page in one query (`WHERE order_id = ANY($ids)`). No N+1.

### Errors
Consistent body: `{ code: string, message: string, details?: object }`
| Code | Status | When |
|---|---|---|
| `VALIDATION_ERROR` | 400 | Invalid body/query. `details` = `[{ field, messages }]` |
| `INVALID_CURSOR` | 400 | Cursor can't be decoded or has the wrong shape |
| `UNAUTHORIZED` | 401 | Missing, malformed or expired token |
| `FORBIDDEN` | 403 | Wrong role |
| `NOT_FOUND` | 404 | Unknown route, or a resource the user may not see |
| `PRODUCT_NOT_FOUND` | 404 | An order item references a product that doesn't exist (`details.productId`) |
| `PRODUCT_UNAVAILABLE` | 409 | An order item references an inactive product (`details.productId`) |
| `INSUFFICIENT_STOCK` | 409 | Not enough stock (`details.productId`, `details.requested`) |
| `STOCK_BELOW_ZERO` | 409 | Admin stock adjustment would make stock negative |
| `SERVICE_BUSY` | 503 | Transaction still failing after retries (deadlock / serialization) |
| `INTERNAL_ERROR` | 500 | Anything unexpected. Generic message, real error only in logs |

## 6. Critical flow: placing an order

1. Validate: items not empty, quantities positive integers. Merge duplicate `productId`s.
2. **Sort items by `productId`** so concurrent orders lock rows in the same order (prevents deadlocks).
3. In **one transaction**, for each item:
   ```sql
   UPDATE products
   SET stock = stock - $qty, updated_at = now()
   WHERE id = $id AND is_active = true AND stock >= $qty
   RETURNING price_cents;
   ```
   No row returned → rollback → find out why with one read (product missing / inactive / not enough stock)
   → 404 `PRODUCT_NOT_FOUND`, 409 `PRODUCT_UNAVAILABLE` or 409 `INSUFFICIENT_STOCK`.
   (This read happens only after the failed write, to pick the error message. It never decides whether to sell.)
4. Insert `orders` and `order_items` using the **prices returned by the UPDATE**, compute the total.
   Prices sent by the client, if any, are ignored.
5. Commit.
6. If Postgres reports a deadlock (`40P01`) or serialization failure (`40001`), retry the whole
   transaction up to 3 times with a short random backoff, then return 503 `SERVICE_BUSY`.

**Never** read stock and then write it in a separate step (read-then-write race).
Stock adjustments use the same pattern: `SET stock = stock + $delta WHERE id = $id AND stock + $delta >= 0`.

**Proof required:** an e2e test fires ~20 concurrent orders at a product with stock 1 → exactly one 201,
the rest 409, final stock 0.

## 7. Auth

- `POST /auth/login` returns a JWT with `{ sub: userId, email, role }`.
- Find-or-create is one atomic statement: `INSERT ... ON CONFLICT (email) DO UPDATE ... RETURNING`.
- `JwtAuthGuard` (global) authenticates every route except those marked `@Public()`.
- `RolesGuard` + `@Roles('ADMIN')` decorator for admin routes.
- `@CurrentUser()` decorator gives handlers the user from the token.
- Replacing this with real auth later should only touch the auth module.

## 8. Edge cases

Every case below must be handled. Cases marked **[test]** must have an automated test
(unit or e2e) in the feature that implements them.

### 8.1 Concurrency and stock
| # | Case | Expected behavior |
|---|---|---|
| C1 | **[test]** 20 customers order the last unit at the same time | Exactly one 201, the rest 409 `INSUFFICIENT_STOCK`, final stock 0, exactly one order row |
| C2 | **[test]** Stock 5, two concurrent orders of 3 each | One succeeds, one gets 409. Stock ends at 2, never negative |
| C3 | **[test]** Multi-item order where the last item is out of stock | Whole order fails. **No stock changed** on any item, no order rows |
| C4 | **[test]** Two concurrent orders with the same two products in opposite order (A,B) and (B,A) | No deadlock error reaches the client (items sorted by `productId`; retry on `40P01`) |
| C5 | **[test]** Admin adjusts stock (+10) while orders are being placed | No lost updates: final stock = start + 10 − units sold |
| C6 | **[test]** Admin adjustment would make stock negative (stock 3, delta −5) | 409 `STOCK_BELOW_ZERO`, stock unchanged |
| C7 | Admin deactivates a product while a customer is ordering it | The order either completes before or fails with 409 `PRODUCT_UNAVAILABLE`. Never a half state |
| C8 | **[test]** Admin changes the price after the customer loaded the catalog | Order uses the current DB price. Response shows the real total |
| C9 | **[test]** 5 concurrent first logins with the same new email | All 200, exactly one user row |

### 8.2 Order input
| # | Case | Expected behavior |
|---|---|---|
| O1 | **[test]** Empty `items` array | 400 `VALIDATION_ERROR` |
| O2 | **[test]** Quantity 0, negative, decimal, or a string | 400 `VALIDATION_ERROR` |
| O3 | Quantity above 100 per line, or more than 50 lines | 400 `VALIDATION_ERROR` (limits as constants) |
| O4 | **[test]** Same `productId` twice in one order | Merged into one line with the summed quantity |
| O5 | **[test]** `productId` that isn't a valid UUID | 400 `VALIDATION_ERROR` |
| O6 | **[test]** Valid UUID of a product that doesn't exist | 404 `PRODUCT_NOT_FOUND`, nothing changed |
| O7 | **[test]** Inactive product | 409 `PRODUCT_UNAVAILABLE`, nothing changed |
| O8 | Client sends a `price` or `userId` field in the body | 400 (whitelist). Prices and owner never come from the client |
| O9 | Double click on "Place order" | Out of scope on the API for now (idempotency is next). UI disables the button while submitting |

### 8.3 Authorization and visibility
| # | Case | Expected behavior |
|---|---|---|
| A1 | **[test]** Customer calls an admin endpoint | 403 `FORBIDDEN` |
| A2 | **[test]** Customer opens another customer's order | 404 `NOT_FOUND` (don't reveal it exists) |
| A3 | **[test]** Customer passes `?userId=` to `GET /orders` | Ignored. Always their own orders |
| A4 | **[test]** No token / garbage token / expired token | 401 `UNAUTHORIZED` |
| A5 | **[test]** Customer requests an inactive product by id | 404 `NOT_FOUND`. Admin can see it |
| A6 | **[test]** Email with different casing or spaces | Same user (trim + lowercase) |
| A7 | Admin calls `POST /orders` | 403. Only customers place orders |

### 8.4 Catalog, search and pagination
| # | Case | Expected behavior |
|---|---|---|
| P1 | **[test]** Search containing `%` or `_` | Escaped, treated as literal characters |
| P2 | Empty or whitespace-only search | No filter applied |
| P3 | Search longer than 100 characters | 400 `VALIDATION_ERROR` |
| P4 | **[test]** Tampered or invalid cursor | 400 `INVALID_CURSOR` |
| P5 | `limit` missing / 0 / above 100 | Default 20; 0 or above 100 → 400 |
| P6 | **[test]** Products created while a client is paging | No duplicates or skipped items between pages |
| P7 | **[test]** Many rows with the same `created_at` | Still stable thanks to `id` tie-breaker |
| P8 | Past orders containing a now-inactive product | Still shown in full with the snapshot price (order queries never filter on `is_active`) |

### 8.5 Admin product management
| # | Case | Expected behavior |
|---|---|---|
| M1 | **[test]** Negative price, empty name, negative initial stock | 400 `VALIDATION_ERROR` |
| M2 | `PATCH` with an empty body | 400 `VALIDATION_ERROR` |
| M3 | **[test]** `PATCH` containing `stock` | 400 (stock changes only via `stock-adjustments`) |
| M4 | Adjustment with `delta` 0 or non-integer | 400 `VALIDATION_ERROR` |
| M5 | Deactivating an already inactive product | 200, no change (idempotent) |

### 8.6 UI
| # | Case | Expected behavior |
|---|---|---|
| U1 | Catalog showed stock, but the order fails with 409 (someone bought it first) | Clear message ("Only X left" / "Sold out"), refresh that product, keep the rest of the cart |
| U2 | Out-of-stock product | Card shows "Sold out", add button disabled |
| U3 | Any 401 | Clear token, redirect to login, keep the page they were on for after login |
| U4 | Network error / 500 / 503 | Error state with retry. No infinite spinners |
| U5 | Submitting a form | Button disabled + spinner until the response |

## 9. High-level design

```mermaid
flowchart LR
  U[Browser] -->|static files| CDN[CDN / static hosting<br/>Angular SPA]
  U -->|HTTPS + JWT| LB[Load balancer<br/>rate limiting]
  LB --> API1[NestJS API instance 1]
  LB --> API2[NestJS API instance N]
  API1 --> POOL[Connection pooler<br/>PgBouncer]
  API2 --> POOL
  POOL --> PG[(PostgreSQL primary<br/>stock, orders, users)]
  PG -. replication .-> RR[(Read replica<br/>catalog reads)]
  API1 -. cache catalog .-> REDIS[(Redis)]
  API2 -. cache catalog .-> REDIS
  API1 -. later: payments .-> PAY[Payment provider]
  PG -. later: outbox .-> W[Background worker]
  W -.-> PAY
```

Solid lines: what we build now. Dashed lines: how it scales later. **Do not implement the dashed parts**
unless a feature spec asks for it.

Inside each API instance: `auth`, `users`, `products`, `orders` modules over a shared `common`
layer (guards, error filter, pagination).

### Scalability

| Concern | Now (in this build) | Later (when traffic needs it) |
|---|---|---|
| API load | Stateless API, JWT (no server sessions) → any instance can serve any request | Run N instances behind a load balancer, autoscale on CPU / latency |
| Static frontend | Angular build output | Serve from a CDN |
| DB connections | TypeORM pool with an explicit max (`DB_POOL_MAX`) | PgBouncer in transaction mode, so many instances don't exhaust Postgres connections |
| Catalog reads (most traffic) | Indexes (trigram, partial `created_at`), cursor pagination, no `COUNT(*)` | Read replica and/or Redis cache with a short TTL. Allowed because the catalog may show slightly stale stock |
| Stock writes (correctness) | Always on the primary, short transactions, one conditional `UPDATE` per item | Stays on the primary. Never served from cache or replica |
| Hot product at peak (Black Friday) | Row lock serializes buyers of the same product; each transaction is milliseconds | Rate limit per user; queue / waiting room for flash sales; or a fast gate in Redis (atomic `DECR`) in front of the DB, with the DB still the source of truth |
| Large order history | Composite indexes + cursor pagination | Partition `orders` by time if it grows very large |
| Slow external calls (payments) | Not in scope | Never inside the stock transaction. Outbox table + background worker, with idempotency keys |
| Abuse / spikes | Input limits (O3, P3, P5) | Rate limiting at the load balancer |
| Visibility | Nest's default logger; the error filter logs unexpected errors with method and path; error codes | Structured JSON logs with request ids, metrics (latency, 409 rate, retries), tracing, alerts |

## 10. UI / UX

The app must look polished and modern, not like a default scaffold.

- **Design system:** Angular Material (M3) with a custom theme (brand primary color, neutral surfaces,
  rounded corners). Tailwind for layout and spacing. One icon set (Material Symbols).
- **Design tokens:** colors, spacing, radius and typography defined once (CSS variables / theme), never hard-coded per component.
- **Typography:** one clean sans-serif (e.g. Inter), clear hierarchy.
- **Every data view has 4 states:** loading (skeletons), empty (friendly message + action), error (message + retry), data.
- **Feedback:** snackbars for success/failure, disabled + spinner on submit buttons, clear message when an item is out of stock.
- **Responsive:** works on mobile and desktop. Product grid of cards; order history as a list/table.
- **Accessible:** sufficient contrast, labels on inputs, keyboard navigable.
- **Tools:** if a design skill or plugin is available to the agent (e.g. a frontend-design skill, or Figma via MCP),
  use it for layout and visual decisions. Check screens visually (browser/screenshot) before calling UI work done.

### Screens
- Login (email only)
- Catalog: search bar, product cards (name, price, stock badge, "Out of stock" state), "Load more"
- Cart / order form: choose quantities, place order
- My orders: list with status, total, date; order details
- Admin: products table (create, edit, deactivate, adjust stock), all orders