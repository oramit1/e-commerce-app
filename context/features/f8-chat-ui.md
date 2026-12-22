# F8 — Chat UI (web)

> Budget: ~30 minutes. Web only (`web/`). Do not touch `api/`.
> Can start in parallel with F7: build against the contracts in architecture §8.2 (`POST /chat`, proposal
> response, confirm/cancel) and F7 spec §1. The final manual check needs F6 + F7 merged.
> Read `CLAUDE.md` and every file in `context/` first. Present a plan and wait for approval.
> Git: `feature/f8-chat-ui` from `dev`. Update `progress-tracker.md` at the end of each step.

## Goal
A customer opens a chat from a floating button, talks to the assistant, sees products and order
proposals as cards inside the conversation, and confirms or cancels a proposal with buttons.
It must feel responsive and match the app's design system (architecture §11).

References: architecture §4.2, §8.2, §8.3, §10.4 (UC1–UC9), §11.

## Approved dependencies
None. No markdown or chat UI libraries.

## 1. API services (`core/`)
- `ChatApi.send(messages: ChatMessageDto[]): Observable<ChatResponse>` → `POST /chat`.
- `ProposalsApi.confirm(id)` → `POST /order-proposals/:id/confirm` (treat **200 and 201 the same**: success with an order).
- `ProposalsApi.cancel(id)` → `POST /order-proposals/:id/cancel`.
- Typed models exactly matching the API: `ChatResponse { reply; products?; proposal? }`,
  `ChatProduct`, `ProposalResponse` (items, `totalCents`, `totalFormatted`, `expiresAt`, `warnings`, `status`).
- Errors through the existing error helper (`{ code, message, details }`).

## 2. State: `ChatStore` (`features/chat/chat.store.ts`, signals)
- `messages`: list of `{ id, role: 'user' | 'assistant' | 'error', text, products?, proposal?, createdAt }`.
- `status`: `idle | sending`. Only one request at a time (UC1).
- `send(text)`:
  1. Trim; ignore empty; max 2000 chars (input enforces it too).
  2. Append the user message immediately (UC1), set `sending`.
  3. Send **only the last 20 `user`/`assistant` messages, as `{ role, content }` text** (UC9). Never send error
     bubbles, products, proposals or ids.
  4. Success → append the assistant message with `products` / `proposal` attached.
  5. Failure → append an `error` message with a Retry action (UC5). Retry resends the same history
     **without duplicating** the user message.
- Proposal card state lives in the store too (`open | confirming | confirmed | cancelled | expired | failed`),
  so it survives closing and reopening the panel.
- Persistence: `sessionStorage`, keyed by user id, wrapped in try/catch (fall back to memory) (UC6).
  Clear on logout. Don't persist across users.
- `clear()` starts a new conversation.

## 3. Components (`features/chat/`)

### `ChatLauncherComponent`
- Floating round button (Material FAB, chat icon) bottom-**end** (bottom-right in LTR, bottom-left in RTL).
- Rendered from the app shell **only for logged-in customers**; never on `/login`, never for admins (UC7).
- `aria-label="Open shopping assistant"`. Toggles the panel.

### `ChatPanelComponent`
- Desktop: anchored panel ~380×600 above the launcher, with elevation and rounded corners.
  Mobile (< 640px): full screen (UC8).
- Header: title "Stockwise assistant", "New chat" (clears, with confirm if there are messages), close button.
  `Esc` closes; focus moves to the input when opened and back to the launcher when closed.
- Message list: auto-scrolls to the newest message; `aria-live="polite"` for assistant messages.
- Input: multi-line textarea, `Enter` sends, `Shift+Enter` new line, character counter near the limit,
  disabled while `sending` (UC1).
- Working indicator while `sending`: animated dots + "Thinking…". (Step-by-step status comes with streaming, F9.)
- Empty state: short intro + 3 clickable example prompts:
  "Show me mugs under ₪50", "What did I order last month?", "Order 2 of the cheapest mug".

### Message bubbles
- User: end-aligned, brand color. Assistant: start-aligned, neutral surface. Error: error color + Retry button.
- **Render text as plain text** (interpolation, preserve line breaks with CSS). Never `innerHTML`: the text
  comes from an LLM and may contain anything.
- `dir="auto"` on each bubble so Hebrew and English both render correctly.

### `ChatProductCardComponent` (compact, inside the conversation)
- Name, price (money pipe from `priceCents`), stock badge (same rules as the catalog: "Only N left" ≤ 5, "Sold out").
- "Add to cart" uses the **existing cart service** (same limits as the catalog); disabled when sold out.
- Show at most 10; if more than 3, show 3 with "Show more".

### `ProposalCardComponent` (the most important part)
- Built **only from `proposal` data**, never from the assistant's text (S13).
- Items table: name, quantity, unit price, line total; total in bold; warnings ("Only 2 left of …") above the buttons.
- Expiry hint from `expiresAt` ("Valid for 8 more minutes"); when it passes, state `expired`:
  Confirm disabled, text "This proposal expired. Ask me for a new one."
- Buttons: **Confirm** (primary) and **Cancel**.
  - Confirming: both disabled + spinner (also blocks double click; the API is idempotent anyway).
  - 200/201 → `confirmed`: "Order placed" + link to My orders; snackbar "Order placed" (UC3).
  - 409 → `failed` with a clear reason (UC4):
    `PRICE_CHANGED` → "The price of <name> changed from ₪X to ₪Y."; `INSUFFICIENT_STOCK` → "Only N left of <name>.";
    `PRODUCT_UNAVAILABLE` → "<name> is no longer available."; `PROPOSAL_EXPIRED` → expired state;
    `PROPOSAL_CANCELLED` → cancelled state. Each with "Ask me for an updated proposal."
  - Cancel → `cancelled`: card muted, "Cancelled".
- Names in error messages come from the proposal items (match by `productId`), not from the model.

## 4. Error handling (UC5, UC6)
| Response | UI |
|---|---|
| 429 `CHAT_RATE_LIMITED` | Error bubble: "You're sending messages too fast. Try again in N s." Retry enabled after the countdown |
| 503 `CHAT_UNAVAILABLE` | Error bubble: "The assistant isn't available right now." + Retry |
| Network error / 500 | Error bubble: "Something went wrong." + Retry |
| 401 | Existing interceptor (redirect to login); history stays in `sessionStorage` |
| 400 | Shouldn't happen; generic error bubble, log to console in dev only |

The rest of the app keeps working whatever the chat's state.

## 5. Design (architecture §11)
- Material components + theme tokens; Tailwind for layout. No hard-coded colors or inline styles.
- Same typography, radius and spacing as the catalog cards. Product and proposal cards look like smaller
  versions of existing cards.
- Smooth open/close (Material/CDK animation or CSS transform), respecting `prefers-reduced-motion`.
- If a design skill or tool is available, use it before building the panel.

## Out of scope
Streaming and step-by-step status (F9), voice, attachments, markdown rendering, chat for admins, API changes.

## Tests (Vitest / Angular testing)
- `ChatStore`: send success appends user then assistant; only last 20 text messages are sent; no error
  bubbles/products/proposals in the request; failure appends error; Retry doesn't duplicate the user message;
  `sessionStorage` throwing → still works in memory; logout clears; one request at a time.
- `ProposalCardComponent`: confirm → confirmed (both 200 and 201); each 409 code → right message;
  expired disables Confirm; double click sends one request; cancel → cancelled.
- `ChatLauncherComponent`: visible for customers, hidden for admins and on `/login`.
- Message bubble renders `<b>hi</b>` as literal text (no HTML).
- API services hit the right URLs (HttpTestingController).

## Acceptance criteria
- [ ] Build and all web unit tests pass (including F4/F5 tests).
- [ ] UC1–UC9 handled; list them in the report.
- [ ] Manual check (after F6 + F7 are merged, `LLM_PROVIDER=gemini`, **at most ~10 messages** to save quota):
      search for a product, ask about past orders, get a proposal, confirm it, see it in My orders;
      confirm the same card again (no second order); cancel another proposal.
- [ ] **Visual check:** screenshots of the closed launcher, empty state, a conversation with product cards,
      a proposal card in each state (open, confirmed, failed with PRICE_CHANGED, expired), an error bubble,
      and mobile full screen. Fix what looks off before reporting.
- [ ] No `innerHTML`, no hard-coded colors, no new dependencies.
- [ ] Changes limited to: `features/chat/`, `core/` (chat + proposals API services and models),
      the app shell (mounting the launcher), shared styles/tokens if needed.
- [ ] `progress-tracker.md` updated.

## Report back
Checklist with evidence (test output, screenshots), `git diff --stat`, UC cases covered, assumptions.
Then wait for approval before merging `feature/f8-chat-ui` into `dev`.
