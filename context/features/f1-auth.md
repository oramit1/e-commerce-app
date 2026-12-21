# F1 — Auth and error handling

> Time budget: 8 minutes. Ends at 0:18 on the roadmap (we're running a few minutes late; keep it tight).
> Depends on F0. Read `CLAUDE.md` and all files in `context/` before starting. Present a plan and wait for approval.
> Git: create `feature/f1-auth` from `dev` before writing any code (`ai-workflow-rules.md` §6).

## Goal
Every request knows who the user is and what role they have, every route is protected by default,
and every error leaves the API in the same `{ code, message, details? }` shape.
Replacing this with real auth later must only touch the `auth` module.

## Scope (API only, no web work in this feature)

### 1. Login — `POST /auth/login` (`@Public()`)
- Body: `{ email }`. Validate with `@IsEmail()`. Normalize: trim + lowercase (edge case A6).
- **Find-or-create in one atomic statement** (edge case C9: two first logins with the same new email
  must not create two users or fail on the unique constraint):
  ```sql
  INSERT INTO users (email) VALUES ($1)
  ON CONFLICT (email) DO UPDATE SET email = EXCLUDED.email
  RETURNING id, email, role;
  ```
  New users are always `CUSTOMER`. Admins come only from the seed.
- Response `200`: `{ token }`.
- JWT payload: `{ sub: userId, email, role }`, signed with `JWT_SECRET`, expiry `JWT_EXPIRES_IN`
  (both already validated in config from F0).

### 2. Current user — `GET /auth/me`
- Returns `{ id, email, role }` from the token (architecture §5).

### 3. Guards and decorators (`common/`)
- `JwtAuthGuard` registered **globally** (`APP_GUARD`). Skips routes marked `@Public()`.
  Missing, malformed or expired token → `401 UNAUTHORIZED` (edge case A4).
- `RolesGuard` registered globally after `JwtAuthGuard`. Routes with `@Roles('ADMIN')` (or `'CUSTOMER'`)
  require that role, otherwise `403 FORBIDDEN`. Routes without `@Roles` only require a logged-in user.
- `@Public()`, `@Roles(...roles)`, `@CurrentUser()` decorators. `@CurrentUser()` returns
  `{ id, email, role }` typed as `AuthUser`.
- Mark `GET /health` as `@Public()`.
- Accepted trade-off (no action): the role is read from the token, so a role change applies only after the token expires.

### 4. Errors (`common/errors`, `common/filters`)
- `AppError` base class with `code`, `httpStatus`, `message`, optional `details`.
  Subclasses now: `UnauthorizedError`, `ForbiddenError`, `NotFoundError`.
  Product, stock and retry errors from architecture §5 come in F2/F3. Don't add them now.
- Global exception filter (registered in `app.setup.ts` so e2e tests get it too) that maps:
  - `AppError` → its status and `{ code, message, details }`
  - `ValidationPipe` errors → `400 VALIDATION_ERROR`, `details` = `[{ field, messages }]`
  - Other Nest `HttpException`s → matching status with a matching code (e.g. unknown route → `404 NOT_FOUND`)
  - Anything else → `500 INTERNAL_ERROR` with a generic message. Log the real error with Nest's
    default `Logger`, including HTTP method and path. Never send stack traces.
- No new logger or logging library (structured logs are "later", architecture §9).

## Approved dependencies (for this feature only)
`@nestjs/jwt`. No Passport. Anything else → ask first.

## Out of scope
Passwords, sign-up flow, refresh tokens, logout, rate limiting, structured logging, any web/Angular work.

## Tests (Vitest for unit, Supertest for e2e against `shop_test`; tests create their own data)

Unit:
- `RolesGuard`: allows when no `@Roles`; allows a matching role; rejects another role with `ForbiddenError`.
- Exception filter: maps `AppError`, a validation error, an `HttpException` and an unknown error correctly;
  the 500 response contains no stack trace.

e2e:
- [ ] Login with a new email → 200 + token; `GET /auth/me` with it returns role `CUSTOMER`.
- [ ] Seeded admin logs in → `GET /auth/me` returns role `ADMIN`. (The test creates its own admin row; don't depend on seed data.)
- [ ] A6: login with `Or@X.com ` and `or@x.com` → same user id.
- [ ] C9: **5 concurrent first logins with the same new email → all 200, exactly one row in `users`.**
- [ ] Invalid email → 400 `VALIDATION_ERROR` with `details`.
- [ ] Extra body field → 400 `VALIDATION_ERROR` (whitelist).
- [ ] A4: `GET /auth/me` without a token → 401; with a garbage token → 401; with an expired token → 401
      (sign one with a past expiry in the test).
- [ ] `GET /health` without a token → 200.
- [ ] Unknown route → 404 in the `{ code, message }` shape.

## Acceptance criteria
- [ ] All tests above pass; lint and `tsc --noEmit` pass.
- [ ] No route is reachable without a token unless it has `@Public()`.
- [ ] Every error response has the `{ code, message, details? }` shape.
- [ ] Nothing outside `modules/auth/`, `modules/users/`, `common/`, `app.setup.ts`, `app.module.ts`
      and the `@Public()` on health was changed.
- [ ] ESM rules followed (`.js` relative imports).

## Report back
Acceptance checklist with evidence (test output), files changed, anything you assumed.
Then wait for my approval before merging `feature/f1-auth` into `dev`.
