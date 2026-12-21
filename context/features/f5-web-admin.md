# F5 — Web: admin tools

> Time budget: 10 minutes. Web only (`web/`). Do not touch `api/`.
> **Depends on F4** (shell, auth, interceptor, API services, money pipe, states). Start only after
> `feature/f4-web-customer` is merged into `dev`.
> Read `CLAUDE.md` and all files in `context/` before starting. Present a plan and wait for approval.
> Git: create `feature/f5-web-admin` from `dev` before writing any code (`ai-workflow-rules.md` §6).

## Goal
An admin can manage products and stock and see all orders from the UI, with the same look and
the same 4 states as the customer screens.

## Access
- New lazy route `/admin` with an **admin guard** (role from the current user signal). A customer opening `/admin`
  is redirected to `/catalog` with a snackbar "Admins only".
- Toolbar shows an "Admin" link only for admins.
- Remove F4's note "Admin tools are available through the API".
- The UI hiding links is convenience only; the API already enforces roles (A1).

## Screens

### Products — `/admin/products` (default admin page)
- Material table: name, price, stock, status chip (Active / Inactive), updated date, row actions.
- Search field (same debounce as the catalog) and "Load more" with the cursor.
  Always calls `GET /products?includeInactive=true`.
- Stock column highlights low stock (≤ 5) and 0.
- Row actions:
  - **Edit** → dialog with name, description, price (entered in ₪, converted to integer cents; no floats in the request),
    `PATCH /products/:id`. Send only changed fields; if nothing changed, the Save button stays disabled (M2).
  - **Activate / Deactivate** → `PATCH { isActive }` with a confirm dialog for deactivation.
  - **Adjust stock** → dialog with a signed integer delta (quick buttons −10, −1, +1, +10 plus a number field),
    showing "Current: X → New: Y". `POST /products/:id/stock-adjustments`.
    On 409 `STOCK_BELOW_ZERO`: show the message with `details.currentStock` inside the dialog and refresh the row
    (someone may have bought units meanwhile).
- "New product" button → dialog with name, description, price, initial stock → `POST /products`;
  the new product appears at the top of the table.
- Form validation mirrors the API limits (name 1–200, description ≤ 2000, price 0–100,000 ₪, stock 0–1,000,000,
  delta non-zero, |delta| ≤ 100,000). API `VALIDATION_ERROR` details are shown on the matching fields.
- All save buttons: disabled + spinner while submitting (U5). Success → snackbar + row updated in place.

### Orders — `/admin/orders`
- List of all orders, newest first: date, short order id, short user id, status, total, item count;
  expandable items (reuse the F4 order list component if possible).
- Filter by user id (UUID text field; invalid UUID shows a field error, doesn't call the API).
- "Load more" with the cursor.

## Approved dependencies
None.

## Out of scope
User management, editing orders, bulk actions, charts, CSV export.

## Tests
- Unit: admin guard (admin allowed, customer redirected), ₪ → cents conversion (e.g. `12.5` → `1250`, no float drift),
  stock dialog "new value" calculation.

## Acceptance criteria
- [ ] Build and unit tests pass; F4 tests still pass.
- [ ] As `admin@shop.com`: create a product, edit its price, deactivate and reactivate it, adjust stock up and down,
      try to go below zero and see the 409 message, see orders from several customers and filter by one.
- [ ] As `customer@shop.com`: no Admin link; `/admin` redirects.
- [ ] **Visual check:** screenshots of the products table, edit dialog, stock dialog (including the 409 state)
      and the orders page, desktop and mobile. Fix anything that looks off before reporting.
- [ ] Loading, empty and error states for both admin pages.

## Report back
Checklist with evidence (attach the screenshots), files changed, anything you assumed.
Then wait for my approval before merging `feature/f5-web-admin` into `dev`.
