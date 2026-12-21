# F0 — Setup

> Time budget: 10 minutes. Ends at 0:10.
> Read `CLAUDE.md` and all files in `context/` before starting. Present a plan and wait for approval.

## Goal
Both apps run locally against a PostgreSQL database that already has the full schema and seed data,
so F1+ only add features, never infrastructure.

## Scope

### 1. Database
- `docker-compose.yml` at the repo root with PostgreSQL 16, a named volume, port `5432`, healthcheck.
- `.env.example` at the root with: `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`,
  `JWT_SECRET`, `JWT_EXPIRES_IN`, `API_PORT`.

### 2. API (`api/`)
- New NestJS app, TypeScript `strict: true`.
- Folder structure exactly as in `code-standards.md` (create empty module folders for auth, users, products, orders).
- `@nestjs/config` with env validation at startup (fail fast on a missing variable).
- TypeORM connected through `database/data-source.ts`, `synchronize: false`.
- **One initial migration** that creates the full schema from `architecture.md` section 4:
  enums, all four tables, all CHECK constraints, all indexes, the `pg_trgm` extension.
- TypeORM entities for `User`, `Product`, `Order`, `OrderItem` matching the schema
  (snake_case columns mapped to camelCase properties).
- `database/seed.ts`: 1 admin (`admin@shop.com`), 1 customer (`customer@shop.com`), ~10 products
  with realistic names and prices. Include **one product with stock 1** (used for the concurrency demo)
  and **one inactive product**. Seed must be safe to run twice (upsert by email / product name).
- Global `ValidationPipe` (`whitelist`, `forbidNonWhitelisted`, `transform`).
- CORS enabled for `http://localhost:4200`.
- `GET /health` → `{ status: "ok" }` (will be marked `@Public()` in F1).
- npm scripts: `start:dev`, `migration:generate`, `migration:run`, `migration:revert`, `seed`, `test`, `test:e2e`.
- Jest e2e config pointing at the real Postgres from Docker.

### 3. Web (`web/`)
- New Angular app: standalone components, routing, SCSS, strict mode.
- Angular Material installed with a **custom M3 theme** (brand primary color, neutral surfaces).
- Tailwind CSS installed and configured (layout and spacing only; must not fight Material's styles).
- Inter font and Material Symbols icons.
- `styles/` with design tokens as CSS variables (colors, spacing, radius).
- App shell: top toolbar with app name, empty main content area, placeholder routes for
  `/login`, `/catalog`, `/orders`, `/admin`.
- `environment.ts` with `apiUrl: 'http://localhost:3000'`.

## Approved dependencies (for this feature only)
API: `@nestjs/config`, `@nestjs/typeorm`, `typeorm`, `pg`, `class-validator`, `class-transformer`, `joi` (or `zod`) for env validation.
Web: `@angular/material`, `@angular/cdk`, `tailwindcss` (+ its PostCSS setup).
Anything else → ask first.

## Out of scope
Auth, guards, any feature endpoint, any real screen content.

## Acceptance criteria
- [ ] `docker compose up -d` starts Postgres and the healthcheck passes.
- [ ] `npm run migration:run` creates the schema; `\d products` shows the CHECK constraints and indexes.
- [ ] `npm run seed` runs twice without errors or duplicates.
- [ ] `npm run start:dev` starts the API; `GET /health` returns 200.
- [ ] `npm start` in `web/` shows the themed shell with the toolbar; Material button renders in the brand color; a Tailwind class (e.g. `p-4`) applies.
- [ ] Lint and build pass for both apps.

## Report back
Files created, the commands you ran and their results, and anything you assumed.
