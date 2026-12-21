# AI workflow rules

> Rules for any AI agent working in this repo. These override the agent's own defaults.
> Agents must NOT edit this file.

## 1. Before starting any task
- Read `CLAUDE.md`, `context/architecture.md`, `context/code-standards.md` and this file.
- Restate the task in 1–3 sentences and list the files you plan to create or change.
- Give a short plan (steps). **Wait for my approval before writing code.**
- If anything is ambiguous or contradicts `architecture.md`, **stop and ask**. Do not guess.

## 2. Boundaries — never do these without explicit approval
- **Do not edit any `.md` file in `context/` or `CLAUDE.md`.** If you think one should change,
  propose the exact change in chat and wait.
- Do not change the data model, enums, or API contracts (paths, request/response shapes, status codes).
- Do not add, remove or upgrade dependencies.
- Do not delete files, drop tables, reset the database or run destructive commands.
- Do not change config: env files, Docker Compose, tsconfig, lint rules, CI.
- Do not rebase, force anything, or merge into `dev`/`main` without my approval. Pushing follows section 6.
- Do not implement anything listed as out of scope (payments, cancellation, real auth, idempotency) unless I ask.

## 3. While working
- Work in **small steps**: one module/feature at a time. Stop at the end of each step and report.
- Stay inside the approved plan. If you discover something that needs a different approach, stop and explain.
- Follow `code-standards.md`. Match existing patterns in the repo over your own preferences.
- Stock changes: always the atomic conditional `UPDATE ... WHERE stock >= $qty` inside a transaction.
  Never read-then-write. This is the most important rule in the codebase.
- Never trust ids from the client for ownership. The current user always comes from the JWT.
- No secrets in code. Use env variables and `.env.example`.
- No `any`, no commented-out code, no TODOs left without telling me.

## 4. Definition of done (per step)
- Code compiles, lint passes.
- Tests for the new logic exist and pass (run them, don't assume).
- For anything touching stock or orders: the concurrency e2e test passes.
- For UI work: loading, empty, error and data states exist, and you checked the screen visually.
- Never say "done" if tests fail or were not run. Say exactly what is missing.

## 5. Reporting back after each step
Keep it short:
- What changed (files)
- How to run / test it
- Anything you assumed, skipped, or are unsure about
- The suggested next step (wait for approval)

## 6. Git workflow (every feature)
- Branches: `main` (stable), `dev` (integration). Never commit directly to either.
- **Before writing any code** for a feature: make sure the working tree is clean, switch to `dev`,
  and create a branch named after the feature spec: `feature/f1-auth`, `feature/f2-products`, ...
- Commit on the feature branch in small logical steps (conventional commits, see `code-standards.md`).
  No approval needed for commits on the feature branch.
- **At the end of the feature**, only after the definition of done is met and I approve your report:
  merge into `dev` with `git merge --no-ff feature/<name>`, run the tests again on `dev`,
  then delete the feature branch.
- If the merge has conflicts, stop and show them. Don't resolve them on your own.
- Merging `dev` into `main` happens only when I ask.
- Remote `origin` is my GitHub repo. Push the feature branch when the feature is done, and push `dev`
  after a merge. Never force-push, never push `main` without my request,
  and never change repo settings (default branch, visibility, protections).

## 7. When I correct you
- Apply the correction and keep it for the rest of the session.
- If the correction should be a permanent rule, suggest the exact line to add to the relevant `.md` file. Don't add it yourself.