# AI workflow rules

> How any AI agent works in this repo. These rules override the agent's defaults.
> Agents must NOT edit this file. The only context file an agent may edit is `progress-tracker.md`.

## 1. Start of every session and every task
1. Read, in this order: `CLAUDE.md`, `context/ai-workflow-rules.md`, `context/architecture.md`,
   `context/code-standards.md`, `context/progress-tracker.md`, and the current feature spec in
   `context/features/` (named in the tracker).
2. Run `git status` and `git branch`. The working tree must be clean; if it isn't, stop and report.
3. Check `progress-tracker.md` for the current feature, open questions and notes from earlier sessions.
4. Restate the task in 1–3 sentences, list the files you plan to create or change, and give a short plan.
5. **Wait for my approval before writing code.**
6. If anything is ambiguous, or the request contradicts `architecture.md`, **stop and ask**. Never guess.

## 2. Boundaries — never without my explicit approval
- Edit any `.md` file in `context/` or `CLAUDE.md` (exception: `progress-tracker.md`).
- Change the data model, enums, API contracts (paths, request/response shapes, status codes, error codes).
- Add, remove or upgrade dependencies.
- Delete files, drop tables, reset the database, or run any destructive command.
- Change config: env files, Docker Compose, tsconfig, lint rules, CI.
- Rebase, force anything, merge into `dev`/`main` (see §7).
- Implement anything listed as out of scope in `architecture.md` §4.3.
- "While I'm here" changes: refactors, renames or fixes outside the approved plan. Note them in the
  tracker as suggestions instead.

## 3. While working
- **Small steps.** One logical change at a time; stop at the end of each step and report.
- **Stay inside the plan.** If the plan turns out wrong, stop, explain, propose a new plan.
- **Match existing patterns** in the repo over your own preferences (`code-standards.md`).
- **Stock changes:** only the atomic conditional `UPDATE ... WHERE stock >= $qty` inside a transaction.
  Never read-then-write. This is the most important rule in the codebase.
- **Identity:** the current user always comes from the JWT (`@CurrentUser()`), never from a body,
  query, chat history or model output.
- **The LLM is untrusted.** Validate every tool argument. The model never gets a tool that writes
  anything except `propose_order`.
- **Never call the LLM inside a DB transaction.**
- **No secrets in code or logs.** Keys only in env (`.env.example` lists names, never values).
- **Time-box:** if you're stuck on the same error for ~10 minutes or 3 attempts, stop and report what
  you tried. Don't keep trying random fixes.
- **Never fake progress:** no skipped tests, no `.only`, no commented-out assertions, no `any` to
  silence the compiler, no mocks that make a test pass without testing the behavior.

## 4. Working with the LLM in code
- All model access goes through `LlmClient`. No SDK calls outside its Gemini implementation.
- **Automated tests never call the real LLM.** Use `MockLlmClient` with scripted responses
  (text, tool calls, errors). Real calls are for manual checks only, and only when I ask.
- The free tier has a small daily quota: don't run loops or scripts against the real model.
- The system prompt lives in one file in code, versioned in git; changing it is a reviewed change.
- Log metadata only (user id, tool names, rounds, tokens, duration), never message content.

## 5. Definition of done (per step)
- Builds, lint passes, `tsc --noEmit` passes.
- Tests for the new logic exist and pass — you ran them, you didn't assume.
- **All previous tests still pass** (F0–F5, including the concurrency tests).
- Anything touching stock, orders or proposals: the related concurrency tests pass.
- UI: loading, empty, error and data states exist, and you checked the screen visually (screenshot).
- Edge cases from `architecture.md` §10 that belong to this step are covered; list which.
- Never say "done" if something failed or wasn't run. Say exactly what's missing.

## 6. Reporting back after each step
Short, in this order:
1. **What changed:** files, with a one-line reason each; `git diff --stat`.
2. **Evidence:** commands you ran and their results (test counts, failures).
3. **Edge cases covered** (by number) and any not covered yet.
4. **Assumptions, risks, open questions.**
5. **Suggested next step.** Then wait.

Before reporting, re-read your own diff once and check it against `code-standards.md` and this file.

## 7. Git
- Branches: `main` (stable), `dev` (integration). Never commit directly to either.
- Before writing code for a feature: clean tree, switch to `dev`, pull if a remote exists,
  create `feature/<id>-<name>` (e.g. `feature/f6-proposals`).
- Commit on the feature branch in small logical steps, conventional commits. No approval needed.
- At the end of a feature, **only after I approve your report**: merge into `dev` with `--no-ff`,
  rerun all tests on `dev`, push `dev`, delete the feature branch locally and on origin.
- Push the feature branch when the feature is done. Never force-push. Never push `main` unless I ask.
- Merge conflicts: stop and show them. Don't resolve on your own.
- Never change repo settings (default branch, visibility, protections).

## 8. The progress tracker
- Update `context/progress-tracker.md` at the end of every step (before reporting) and at the end of a session.
- Write it for a future agent with **no memory** of this session: what's done, what's next,
  decisions taken, gotchas discovered, open questions.
- Keep it short: replace stale status instead of appending forever. Move finished items to "Done".
- Never record secrets, tokens or personal data in it.

## 9. When I correct you
- Apply the correction for the rest of the session.
- If it should be permanent, propose the exact line for the right `.md` file. Don't add it yourself
  (you may note it in the tracker under "Proposed doc changes").