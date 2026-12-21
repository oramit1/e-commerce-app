# F4 — Web: customer experience

> Time budget: 20 minutes. Web only (`web/`). Do not touch `api/`.
> The API contracts are in architecture §5 and the F1–F3 specs. F3 (orders) may still be in progress in
> another session: build against the documented contract, not against running code.
> Read `CLAUDE.md` and all files in `context/` before starting. Present a plan and wait for approval.
> Git: create `feature/f4-web-customer` from `dev` before writing any code (`ai-workflow-rules.md` §6).

## Goal
A customer can log in, browse and search the catalog, build a cart, place an order, see a clear message
when someone else bought the item first, and see their order history. It must look polished (architecture §10).

## Design direction
- App name **Stockwise**, brand color `#4F46E5` (from F0 theme). Neutral light surfaces, rounded corners (12px cards),
  generous spacing, Inter font, Material Symbols icons.
- If a design skill or tool is available to you (e.g. a frontend-design skill), use it before building the screens.
- Every data view has 4 states: **loading** (skeleton cards/rows, not a lone spinner), **empty** (friendly text + action),
  **error** (message + Retry button), **data**.
- Responsive: product grid 1 column on mobile → 2 → 3 → 4 on wide screens.

## Screens and behavior

### App shell
- Top toolbar: logo + "Stockwise" (link to catalog), "My orders" link, cart button with item-count badge,
  user menu showing the email with "Log out".
- Toolbar items except the logo are hidden on the login page.

### Login — `/login`
- One email field (Material form field, label, validation message) and a "Continue" button.
- Button disabled + spinner while submitting (U5). API error → inline message.
- After login: go to `returnUrl` if present, else `/catalog`.
- If the logged-in user is ADMIN, show a small note: "Admin tools are available through the API" (F5 is cut). Admins can still browse.

### Catalog — `/catalog`
- Search field at the top, debounced 300 ms, trimmed; updates the URL query param `search`.
- Product cards: name, short description (2 lines max, ellipsis), price (money pipe), stock badge:
  "In stock" / "Only N left" (N ≤ 5) / "Sold out".
- **Sold out (U2):** card visually muted, "Add to cart" disabled.
- "Add to cart" adds 1 (or increments); can't exceed the shown stock or 100 per product.
- "Load more" button at the bottom using `nextCursor`; hidden when `nextCursor` is null; spinner while loading.
- Empty search result: "No products match "<term>"" + "Clear search" button.

### Cart — side drawer (Material sidenav, opens from the right)
- Lines: name, unit price, quantity stepper (min 1, max min(stock, 100)), line total, remove button. Order total at the bottom.
- "Place order" button → `POST /orders`. Disabled + spinner while submitting (U5, also guards double click O9).
- **Success:** clear the cart, snackbar "Order placed", navigate to `/orders`.
- **409 `INSUFFICIENT_STOCK` (U1):** keep the cart, mark the failing line with "Only N left" (from `details.available`)
  or "Sold out", adjust the max, snackbar explaining someone else just bought it. Refresh that product's data.
- **409 `PRODUCT_UNAVAILABLE` / 404 `PRODUCT_NOT_FOUND`:** mark the line "No longer available" and let the user remove it.
- Empty cart: friendly empty state + "Browse products" button.
- Cart state: a signal-based service. Persist to `localStorage` per user (wrap in try/catch; if storage fails, keep it in memory).

### My orders — `/orders`
- List of the customer's orders, newest first: date, short order id, status chip, total, item count.
- Each order expands to show its items (name, quantity, unit price, line total). No separate details page (cut-list item 2).
- "Load more" with the cursor.
- Empty state: "No orders yet" + "Browse products".

## Core plumbing (`core/`)
- `AuthService`: login, token in `localStorage` (try/catch), current user as a signal (from `GET /auth/me`
  on startup if a token exists), logout.
- HTTP interceptor: adds `Authorization: Bearer`; on **401** clears the token and redirects to
  `/login?returnUrl=<current url>` (U3).
- Route guard: logged-in required for everything except `/login`.
- API services per resource (`ProductsApi`, `OrdersApi`) with typed models matching the API DTOs.
  Components never use `HttpClient` directly.
- Error helper: turns an API error into `{ code, message, details }` for components.
- Shared `money` pipe: cents → `₪` formatted (`Intl.NumberFormat`, `he-IL`, ILS), shown left-to-right correctly.
- Network error / 500 / 503 (U4): error state with Retry; never an endless spinner.

## Approved dependencies
None. Use what F0 installed (Angular Material, CDK, Tailwind).

## Out of scope
Admin screens (F5 is cut), order details page, payment, registration, i18n beyond the money format.

## Tests
- Unit: cart service (add, increment, max limits, remove, total), error helper, interceptor 401 redirect, money pipe.
- No browser e2e tests (time).

## Acceptance criteria
- [ ] `npm run build` and unit tests pass.
- [ ] With the API running and seeded: log in as `customer@shop.com`, search, add to cart, place an order,
      see it in My orders.
- [ ] Buying the stock-1 product from two browser sessions: the second gets the U1 message and the cart stays.
- [ ] **Visual check:** take screenshots of login, catalog (desktop and mobile width), cart drawer with items,
      a sold-out card, and My orders. Look at them and fix anything that looks off (spacing, alignment,
      contrast, overflowing text) before reporting.
- [ ] Loading, empty and error states exist for catalog, cart and orders.
- [ ] No hard-coded colors or inline styles; theme tokens and Tailwind only.

## Report back
Checklist with evidence (attach the screenshots), files changed, anything you assumed.
Then wait for my approval before merging `feature/f4-web-customer` into `dev`.
