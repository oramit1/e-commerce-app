# Code standards

> Conventions for this repo. Agents must NOT edit this file.

## 1. Repo structure

```
/
├── CLAUDE.md
├── context/
│   ├── architecture.md
│   ├── ai-workflow-rules.md
│   └── code-standards.md
├── docker-compose.yml          # PostgreSQL
├── docker/postgres/init/       # creates shop_test on first volume creation
├── .env.example
├── .gitignore
├── api/                        # NestJS
│   ├── src/
│   │   ├── main.ts
│   │   ├── app.module.ts
│   │   ├── app.setup.ts        # global pipes, CORS (shared by main.ts and e2e tests)
│   │   ├── config/             # typed, validated config from env
│   │   ├── database/
│   │   │   ├── data-source.ts
│   │   │   ├── data-source-options.ts
│   │   │   ├── entities.ts     # list of all entities
│   │   │   ├── migrations/     # + index.ts: every migration registered here
│   │   │   ├── seed.ts         # admin user + sample products
│   │   │   └── seed-data.ts
│   │   ├── common/
│   │   │   ├── decorators/     # @Public, @Roles, @CurrentUser
│   │   │   ├── guards/         # JwtAuthGuard, RolesGuard
│   │   │   ├── filters/        # global exception filter → { code, message, details }
│   │   │   ├── errors/         # domain error classes + codes
│   │   │   └── pagination/     # cursor encode/decode, CursorPage<T>
│   │   └── modules/
│   │       ├── health/         # infrastructure, controller only
│   │       ├── auth/
│   │       ├── users/
│   │       ├── products/
│   │       └── orders/
│   └── test/                   # e2e tests (incl. orders.concurrency.e2e-spec.ts)
└── web/                        # Angular
    └── src/app/
        ├── core/               # auth service, interceptors, guards, api client
        ├── shared/             # reusable UI components, pipes (e.g. money pipe)
        ├── features/
        │   ├── auth/
        │   ├── catalog/
        │   ├── orders/
        │   └── admin/
        └── styles/             # theme, tokens
```

Each feature module contains: `*.module.ts`, `*.controller.ts`, `*.service.ts`, `entities/`, `dto/`, `*.service.spec.ts`.
Small infrastructure modules with no business logic (like `health`) may have only a module and a controller.

## 2. General (TypeScript)
- `strict: true`. No `any` (use `unknown` + narrowing if needed).
- Prefer small, focused functions. Early returns over nested ifs.
- `async/await`, never mixed with `.then()` chains.
- No magic numbers or strings: constants or enums.
- Comments explain **why**, not what.
- The API is ESM: relative imports end in `.js`; use `import.meta.dirname`, not `__dirname`.
- TypeORM entities that reference each other must type the relation as `Relation<T>`
  (e.g. `order: Relation<Order>`). Without it, ESM circular imports fail at startup.

## 3. Naming
| Thing | Convention | Example |
|---|---|---|
| Files | kebab-case | `stock-adjustment.dto.ts` |
| Classes, types, enums | PascalCase | `OrdersService`, `OrderStatus` |
| Variables, functions | camelCase | `placeOrder` |
| Constants | UPPER_SNAKE_CASE | `MAX_PAGE_SIZE` |
| DB tables / columns | snake_case, plural tables | `order_items.unit_price_cents` |
| API paths | kebab-case, plural nouns | `/products/:id/stock-adjustments` |
| JSON fields | camelCase | `unitPriceCents`, `nextCursor` |
| Money fields | suffix `Cents`, integer | `priceCents` |

## 4. Backend (NestJS)
- **Controllers are thin:** parse input, call service, return DTO. No business logic, no DB access.
- **Services hold business logic.** Transactions live in services (`dataSource.transaction(...)`).
- **DTOs for every input and output.** Validate with class-validator. Never return entities directly.
- Global `ValidationPipe` with `whitelist: true, forbidNonWhitelisted: true, transform: true`.
- **Errors:** throw domain errors (e.g. `InsufficientStockError`); the global filter maps them to
  `{ code, message, details }` and the right HTTP status.
- **Database:** migrations only, `synchronize: false`. Every new migration must be registered in
  `api/src/database/migrations/index.ts`. Migrations and seed run from `dist/` (build first).
  Never edit a migration that has already run outside your machine; add a new one. Use the query builder or parameterized raw SQL
  for the atomic stock update. Never string-concatenate SQL.
- **Auth:** every route is protected by default; mark public routes with `@Public()`.
  Admin routes use `@Roles('ADMIN')`. Use `@CurrentUser()`; never read user id from body/query for ownership.
- Pagination: always cursor-based via the shared helper. Default `limit` 20, max 100.
- Config through `@nestjs/config`, validated at startup. No `process.env` scattered in code.

## 5. Frontend (Angular)
- Standalone components, signals for local state, `OnPush` change detection.
- Feature folders, lazy-loaded routes. Route guards for logged-in and admin.
- All HTTP calls go through services in `core/` (components never call `HttpClient` directly).
- HTTP interceptor adds the JWT and handles 401 (redirect to login).
- Typed models matching the API DTOs.
- Use Angular Material components + theme tokens. Tailwind for layout/spacing only. No inline styles, no hard-coded colors.
- Every data view handles loading / empty / error / data.
- Display money with a shared pipe (cents → formatted currency).

## 6. Testing
- Unit tests for services (business rules, error cases).
- Unit tests use Vitest.
- e2e tests (Supertest, real Postgres from Docker) for each endpoint's happy path and main errors.
- e2e tests run only against the `shop_test` database and create their own data; never depend on seed data.
- **Mandatory:** concurrency test for ordering the last unit, and a test that a multi-item order
  with one out-of-stock item changes nothing (all-or-nothing).
- Test names describe behavior: `it('rejects the order when stock is insufficient')`.

## 7. Git
- Branch flow (details in `ai-workflow-rules.md` §6): `feature/<spec-name>` from `dev` → merge `--no-ff` into `dev` → `main` only on request.
- Small commits, one logical change each.
- Conventional commits: `feat(orders): place order with atomic stock decrement`, `fix:`, `test:`, `refactor:`, `chore:`.