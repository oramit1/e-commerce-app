# Code standards

> Conventions for this repo. Agents must NOT edit this file.
> Goal: code that a new developer understands quickly and that is hard to break by accident.

## 1. Repo structure
```
/
├── CLAUDE.md
├── context/
│   ├── architecture.md
│   ├── ai-workflow-rules.md
│   ├── code-standards.md
│   ├── progress-tracker.md
│   └── features/               # one spec per feature (f6-proposals.md, ...)
├── docker-compose.yml          # PostgreSQL (host port 5434)
├── docker/postgres/init/       # creates shop_test on first volume creation
├── .env.example
├── api/                        # NestJS (ESM)
│   ├── src/
│   │   ├── main.ts · app.module.ts · app.setup.ts
│   │   ├── config/             # typed, validated config from env
│   │   ├── database/           # data source, entities list, migrations/ (+ index.ts), seed
│   │   ├── common/
│   │   │   ├── auth/ decorators/ guards/ filters/ errors/ pipes/
│   │   │   ├── money/          # formatCents: cents → "₪1,234.50" (one formatter for the whole API)
│   │   │   ├── database/       # queryRows, queryRowsOnce, withTransactionRetry
│   │   │   └── pagination/     # cursor encode/decode, CursorPage<T>
│   │   └── modules/
│   │       ├── health/ auth/ users/ products/ orders/
│   │       ├── proposals/      # order proposals + confirm/cancel
│   │       └── chat/
│   │           ├── chat.controller.ts · chat.service.ts · chat.module.ts
│   │           ├── dto/
│   │           ├── llm/        # llm-client.ts (interface), gemini.client.ts, mock.client.ts
│   │           ├── tools/      # one file per tool + tool-registry.ts
│   │           ├── ports/      # CatalogPort, OrdersPort, ProposalsPort (+ in-process adapters)
│   │           ├── prompt/     # system-prompt.ts
│   │           └── rate-limit/ # per-user limiter
│   └── test/                   # e2e tests
└── web/src/app/
    ├── core/                   # auth, interceptors, guards, API services
    ├── shared/                 # reusable components, pipes (money)
    ├── features/
    │   ├── auth/ catalog/ orders/ admin/
    │   └── chat/               # chat button, panel, message list, product + proposal cards
    └── styles/                 # theme, tokens
```
Feature modules: `*.module.ts`, `*.controller.ts`, `*.service.ts`, `dto/`, `*.service.spec.ts`
(+ `entities/` when they own tables). Infrastructure modules may be controller-only.

## 2. Writing understandable code
- **Names say what, not how:** `confirmProposal`, not `handle2`; `isExpired`, not `flag`.
- **Small functions, one job each.** If you need "and" to describe it, split it.
- **Early returns** over nested ifs. Max ~2 levels of nesting.
- **No magic numbers or strings:** named constants (`PROPOSAL_TTL_MINUTES`, `MAX_TOOL_ROUNDS`).
- **Comments explain why**, not what. Every non-obvious SQL statement gets a one-line "why" comment.
- **One way to do a thing.** Reuse existing helpers (`queryRows`, `withTransactionRetry`, cursor,
  errors, UUID pipe) instead of writing a second version.
- **No dead code**, no commented-out code, no leftover `console.log`.
- **Make illegal states unrepresentable:** DB constraints and TypeScript types first, runtime checks second.

## 3. TypeScript
- `strict: true`. No `any` (use `unknown` + narrowing). No non-null `!` without a comment why.
- `async/await` only, no `.then()` chains.
- ESM: relative imports end in `.js`; `import.meta.dirname`, not `__dirname`.
- TypeORM relations typed as `Relation<T>` (ESM circular imports).
- Prefer `readonly` and immutable data; don't mutate function arguments.

## 4. Naming
| Thing | Convention | Example |
|---|---|---|
| Files | kebab-case | `propose-order.tool.ts` |
| Classes, types, enums | PascalCase | `ProposalsService`, `ProposalStatus` |
| Variables, functions | camelCase | `confirmProposal` |
| Constants | UPPER_SNAKE_CASE | `MAX_TOOL_ROUNDS` |
| DB tables / columns | snake_case, plural tables | `order_proposals.expires_at` |
| API paths | kebab-case, plural nouns | `/order-proposals/:id/confirm` |
| JSON fields | camelCase | `unitPriceCents`, `expiresAt` |
| Money | integer, suffix `Cents`; display string suffix `Formatted` | `totalCents`, `totalFormatted` |
| LLM tools | snake_case verbs | `search_products`, `propose_order` |

## 5. Backend (NestJS)
- **Controllers are thin:** validate input, call one service method, return a DTO.
- **Services hold business logic; transactions live in services.** Keep transactions short.
- **DTOs for every input and output**, validated with class-validator. Never return entities.
- Global `ValidationPipe`: `whitelist`, `forbidNonWhitelisted`, `transform`.
- **Errors:** throw domain errors (`AppError` subclasses); the global filter maps them to `{ code, message, details }`.
  New error codes must match `architecture.md` §8.3.
- **SQL:** parameterized only (`$1`). Never concatenate user or model input into SQL.
  Use `queryRows(runner, …)` inside transactions and `queryRowsOnce(dataSource, …)` outside.
- **Migrations:** new file for every change, registered in `database/migrations/index.ts`, hand-written SQL.
  Never edit a migration that already ran outside your machine.
- **Auth:** routes are protected by default. Customer-only routes use `@Roles(UserRole.CUSTOMER)`.
  Identity only via `@CurrentUser()`.
- **Config:** `@nestjs/config`, validated at startup. New env vars: add to validation and `.env.example`.

## 6. LLM and tools
- **`LlmClient` interface** is provider-agnostic: messages in, `{ text } | { toolCalls }` out, typed errors
  (`LlmTimeoutError`, `LlmRateLimitedError`, `LlmUnavailableError`, `LlmBlockedError`).
  Only `gemini.client.ts` imports the Gemini SDK.
- **One file per tool**, each exporting: `name`, `description` (written for the model, short and precise),
  `parameters` (JSON schema), `validate(args: unknown)`, `execute(args, user)`.
- **Tool arguments are untrusted input:** validate type, ranges and lengths with the same limits as the
  matching DTOs. Invalid → return `{ error: '…' }` to the model.
- **Tool results are small and minimal:** only fields the model needs; truncate long text; cap list sizes;
  include `…Formatted` money strings so the model never converts cents.
- **Tools depend on ports**, not on other modules' internals or repositories.
- **System prompt:** one exported constant/function in `prompt/system-prompt.ts`, with the rules from
  `architecture.md` §4.2. Today's date is injected per request.
- Every limit (rounds, tool calls per round, history length, message length, timeout, rate limit)
  is a named constant or config value.

## 7. Frontend (Angular)
- Standalone components, signals, `OnPush`. Feature folders, lazy routes.
- HTTP only through services in `core/`. Typed models matching API DTOs.
- Material components + theme tokens; Tailwind for layout/spacing only. No inline styles or hard-coded colors.
- Every data view: loading / empty / error / data.
- Money via the shared pipe. Never compute totals in the UI from model text; use API numbers.
- Chat state in a signal-based `ChatStore`; history persisted to `sessionStorage` (try/catch).
- Components stay presentational where possible; logic in stores/services.

## 8. Testing
- **Unit (Vitest):** business rules and error selection; tool validation; chat loop with `MockLlmClient`
  (text reply, tool round, max rounds, unknown tool, LLM errors).
- **e2e (Supertest, `shop_test`):** each endpoint's happy path and main errors; tests create their own data.
- **Never call the real LLM in automated tests.** Inject `MockLlmClient` in the testing module.
- **Mandatory concurrency tests:** last unit (existing), concurrent confirms of one proposal (X2),
  two proposals for the last unit (X9).
- Test names describe behavior: `it('returns the same order when a proposal is confirmed twice')`.
- Prove important tests can fail: when you add a guard, briefly remove it and confirm the test fails.

## 9. Git
- `feature/<id>-<name>` from `dev` → `--no-ff` merge into `dev` after approval → `main` only on request.
- Small commits, one logical change each. Conventional commits:
  `feat(proposals): confirm proposals atomically`, `fix:`, `test:`, `refactor:`, `docs:`, `chore:`.