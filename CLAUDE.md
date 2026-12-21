# CLAUDE.md

E-commerce app with limited-stock products: Angular frontend, NestJS API, PostgreSQL.
The core requirement is correctness under concurrency: never oversell, and exactly one buyer gets the last unit.

## Read these first, every session
1. `context/ai-workflow-rules.md` — how you work here (plan first, wait for approval, boundaries)
2. `context/architecture.md` — what we're building: requirements, data model, endpoints, critical flows, UI
3. `context/code-standards.md` — repo structure and conventions

If anything in a request conflicts with these files, stop and ask.
**Never edit these files or this one.** Propose changes in chat.

## Most important rules (short version)
- Plan → wait for approval → implement in small steps → report.
- Stock changes only via atomic conditional `UPDATE ... WHERE stock >= $qty` in a transaction. Never read-then-write.
- Money is integer cents. Cursor pagination everywhere. User identity comes from the JWT only.
- No new dependencies, schema/API changes, or destructive commands without approval.
- The UI must look polished: Angular Material (custom theme) + Tailwind, all 4 states (loading/empty/error/data).
  Use any available design skill/tool and check screens visually.
- Never claim done without running the tests.

## Commands
```bash
docker compose up -d                 # start PostgreSQL (host port 5434; dev DB "shop", test DB "shop_test")
                                     # shop_test is created only when the Docker volume is first created

# API
cd api
npm install
npm run build                        # migrations and seed run from dist/
npm run migration:run
npm run seed                         # admin user + sample products
npm run migration:generate --name=<name>   # then register it in src/database/migrations/index.ts
npm run start:dev
npm test                             # unit
npm run test:e2e                     # e2e, incl. concurrency test

# Web
cd web
npm install
npm start                            # http://localhost:4200
```