# API contract: backend ↔ engine ↔ frontend

> Status: **draft v1** for review by James (#7). Source of truth once merged. Change it in the same PR as the code that changes behaviour, and update the `CLAUDE.md` of every consumer.

Evidence tags:
- **[tested]** observed in spike #5 (`engine/spikes/01-tool-calling/results.json`, `@mastra/core` 1.81.0, 2 Nov 2026).
- **[tested, #11]** covered by the engine integration tests (`engine/test/engine.test.ts`).
- **[docs]** taken from the docs bundled in `@mastra/core` 1.81.0 (`dist/docs/references/`), not exercised yet.

## 1. Who talks to whom

```
Browser (apps/fe) ──HTTPS + session cookie──► Backend (apps/be) ──HTTP + SSE, X-Engine-Key──► Engine (engine/)
       ▲                                          │
       └────────────── SSE (HelloFugu events) ◄────┘   (backend stores every event in run_events)
```

- The browser **only** talks to the backend. It never sees the engine, the Mind's session key, Composio tokens, or secrets.
- The backend authenticates the user (Sign-In with Ethereum, #8), checks the user owns the Mind, then calls the engine.
- The engine trusts the backend through a shared secret header `X-Engine-Key` (env `ENGINE_API_KEY` on both sides). The engine is not exposed to the internet.

## 2. Engine HTTP API (called by the backend)

All bodies are JSON (at most 256 KB, else `413 { error: "body_too_large" }`; unparseable JSON → `400 { error: "invalid_json" }`). All ids are strings.

### `POST /v1/minds/{mindId}/chat`

Starts a run and streams HelloFugu events as SSE (`text/event-stream`, one JSON event per `data:` line).

```json
{
  "userId": "usr_123",
  "threadId": "thr_456",
  "message": "What is 17 + 25?",
  "mind": {
    "templateId": "payments-mind",
    "name": "Penny",
    "soul": { "identity": "…", "invariants": ["…"], "priors": ["…"] },
    "model": "z-ai/glm-5.3-flash",
    "skills": [{ "skillId": "payments" }, { "skillId": "daily-planner" }]
  },
  "secrets": [{ "name": "SHOP_API_KEY", "value": "…", "allowedHosts": ["api.shop.com"] }]
}
```

- The backend sends the Mind config it loaded from its DB; the engine builds the agent from it per request through `RequestContext`.
- `mind.memory` (#209): optional `{ enabled?, recall? }`, the owner's memory switches; absent or `true` = on (every Mind before #209). `enabled: false`: the run neither sees nor can update working memory (Mastra per-call `memory.options.workingMemory: { enabled: false }`, no `updateWorkingMemory` tool); `recall: false`: no semantic recall of other chats, and this run's messages are not embedded either (`semanticRecall: false`). The backend sends it only when a switch is off. Same field on approve/decline **[tested, `engine/test/memory.test.ts`, Mastra mock model; one live chat with `enabled: false` called no tool and left the memory empty, the same message with it on called `updateWorkingMemory`, 11 Nov]**.
- `mind.personaVersion` (#116): present once the Mind's `name` or `soul` changed (1, 2, …; absent while it never changed). The engine keys memory on it, `userId:mindId:v{n}`, and uses `userId:mindId` when it is absent, so a renamed Mind does not recall its old name from memory. Skills and model changes do not bump it. Threads keep their ids.
- `mind.autoApprove` (#167, optional): `{ tools: [toolId], payment?: { maxAmount, recipients: [0x address] } }`, what the Mind may run without the owner's approval. `tools` are the engine's `SWITCHABLE_TOOLS` (`engine/src/autoApprove.ts`; never `send_payment`). A payment skips the approval only when its dollar amount is at most `maxAmount` and `to` is in `recipients`, the owner's own list. Absent, or a run with `demo: true` (try-out, Attack Playground): every approval tool asks. The wallet session's on-chain spend caps still apply to every payment.
- **`secrets`** (optional, #18): the owner's secrets for this run, decrypted by the backend from its store. Names are `UPPER_SNAKE_CASE`, each with at least one allowed host. The engine puts them in the run's `RequestContext` only; the model writes `{{secrets.NAME}}` placeholders that the `http_request` tool fills at execution. A secret only goes to its `allowedHosts`, only over public `https`, never through a redirect. Values are redacted from tool results (before the model reads them), from every event, and are not stored in the `mastra` schema **[tested, #18]**. Invalid secrets → `400`. Send the same `secrets` again on approve/decline.
- **Skills are sent by id only.** The engine's catalog (`engine/skills/<id>/SKILL.md`) decides which tools and playbook each skill grants, so the backend cannot grant arbitrary tools. An unknown `skillId` → `400`. A skill with status `blocked` is accepted but not loaded **[tested, #13]**.
- **`demo: true`** (only for judge try-out users, #43; absent otherwise): the run is from a visitor without a wallet login. The engine's email tools (`gmail_list_emails`, `gmail_read_email`, `gmail_create_draft`) then read a fixed, fictional sample inbox and never call Composio; results carry `source: "sample_inbox"`. Without `demo` they read the run user's own Gmail through Composio (the Composio user id is `userId`), or answer "Gmail is not connected" when that user has no Gmail connection **[tested: live "no connection" answer; a connected Gmail not tested yet]**. The calendar tools (`googlecalendar_list_events`, `googlecalendar_create_event`, #57) work the same way: `demo` reads a fixed sample calendar (`source: "sample_calendar"`, creating saves nothing), otherwise the user's own Google Calendar, or "Google Calendar is not connected" **[tested: fake Composio, live "no connection" answer; a connected calendar not tested yet]**. `googlecalendar_create_event` pauses on `tool.approval_required` like `send_payment`; its `args` are `{ title, start, end, location?, description? }` (times with an offset), for the approval card. Events are 1 minute to 24 hours long (Composio's create tool takes a start plus a duration, no end time, #97). **`googlecalendar_create_meeting`** (#97) schedules a meeting with guests and, optionally, a Google Meet link; it also pauses for approval, with `args` `{ title, start, end, attendees: string[], meet: boolean, location?, description? }` (`attendees` and `meet` are always present; at most 20 emails). The card must show every attendee and say that Google emails each of them an invite in the owner's name. Its `tool.result` is `{ source, eventId, title, start, end, link, meetLink, attendees, invitesSent, status: "created" }` (`meetLink` is `""` when `meet` is false; `invitesSent` is true only when there were attendees). With `demo` it returns a fake `meetLink` (`https://meet.example/sample-meeting`), `invitesSent: false`, and calls nothing; without a Meet connection it fails with "Google Meet is not connected" before any event is made **[tested: fake Composio only; a live Meet not tested yet]**. **`gmail_organize`** (#106 step 2, in `email-triage`) archives or labels emails in the owner's Gmail and pauses for approval like `send_payment`; `args` are `{ action: "archive" | "label" | "label_and_archive", label?, emails: [{ messageId, from, subject }] }` (1 to 20; `from` and `subject` are for the card, as the Mind listed them). Archive removes the `INBOX` label; nothing is deleted or trashed. Its `tool.result` is `{ source, action, label?, done, failed: [{ messageId, error }], note? }`; with `demo` nothing changes and `note` says so (Composio `GMAIL_CREATE_LABEL`, `GMAIL_ADD_LABEL_TO_EMAIL`, schemas read live 10 Nov) **[tested: fake Composio; Chrome on localhost with the sample inbox (archive, label and archive, decline); a connected Gmail not tested yet]**. Also sent on approve/decline and builder runs **[tested, engine]**.
- **`timeZone`** (optional, #112): the owner's IANA time zone from the browser (e.g. `Asia/Jakarta`), validated by the backend (a name the runtime does not know is `400`, never forwarded). Sent with chat, approve/decline and builder workflow runs when the FE gives it; absent means UTC. The engine validates it again (unknown → `400 invalid_body`) and `get_time` then returns `{ utc, timeZone, date, time, weekday, utcOffset }` in that zone; the weekday is computed, never left to the model **[tested: backend with the fake engine; engine unit + integration, 9 Nov]**
- Response: SSE stream of events (§3). The first event is `run.started` and carries `runId`.

### Payment tools: `walletToken` and the backend's internal wallet routes (#42, option B)

When the Mind has a wallet (the owner granted it a session key on their Altana wallet), the backend adds **`walletToken`** (`wt_…`) to the chat, approve/decline and builder-run bodies. It names that Mind and user and expires after 15 minutes; a new one comes with every call. Autopilot bodies never carry one, so payment tools stay out of Autopilot. The engine never gets the session key. Payment tools call the backend (`BACKEND_URL` in the engine's env) with **both** headers `X-Engine-Key: <ENGINE_API_KEY>` and `X-Wallet-Token: <walletToken>`. Every money move goes out from the owner's Altana wallet through the Mind's session key, so the session's on-chain spend caps (per stablecoin, per day), contract allowlist and expiry bound all of them (`apps/be/src/payments.ts`, `apps/be/src/agentTools.ts`):

| Route | Body | Answer |
|---|---|---|
| `POST /internal/v1/wallet/send_payment` | `{ to: "0x…", amount: "1.50", token?: "USDT" \| "USDC" (symbol or address, default USDT), purpose? (≤ 200) }` | `{ paymentId, status, to, amount, token, txHash?, explorer?, message? }`, `status` = `sent` (with `txHash`) \| `limit_exceeded` (over the session's spend cap) \| `not_allowed` (not on the session's allowlist) \| `failed` \| `pending`. `400 unknown_token { accepted }` |
| `GET /internal/v1/wallet/balance` | | `{ address, chainId, native: { symbol, amount }, balances: [{ symbol, amount }] }` |
| `GET /internal/v1/wallet/payments?limit=20` | | `{ payments: [{ paymentId, to, amount, token, status, txHash?, explorer?, message?, at }] }`, newest first, x402 purchases included |
| `POST /v1/x402/fx-quote` (public, for other agents) | `{ sell, buy, amount }` with Self agent signature headers (`x-self-agent-signature`, `x-self-agent-timestamp`) | A live Textile FX price for Self-verified agents, paid per request over x402 v2 (USDC, `X402_FX_QUOTE_PRICE`, to `X402_PAY_TO`). `401 self_agent_required \| self_agent_not_verified`; `402` with `PAYMENT-REQUIRED` when unpaid or `payment_invalid \| payment_failed`; `200 { status: "quoted", sell, buy, fee, rate, selfAgentId, payment }` with `PAYMENT-RESPONSE`; `502 no_quote` (nothing charged); `503 x402_not_configured` |
| `POST /internal/v1/wallet/x402_fetch` | `{ url (https), method?: "GET" \| "POST", body? (≤ 20,000), maxAmount: "0.05" }` | Asks once without paying; a non-402 answer comes back as `{ paid: false, status, contentType, body }`. On a 402 it reads the requirements for this chain (x402 v1 body or v2 `PAYMENT-REQUIRED` header) and pays the cheapest known stablecoin option only if it is at most `maxAmount`: `{ paid, status, price: { amount, token, payTo }, paymentId, txHash?, explorer?, contentType, body (≤ 20,000) }`, or `{ paid: false, reason: "no_payment_option_on_this_chain" \| "over_max_amount" \| "payment_failed" }`. Public https hosts only: `400 invalid_url \| https_only \| unresolvable_host \| private_host`; `503 seller_unreachable` |
| `POST /internal/v1/wallet/fx_quote` | `{ sell: "USDT", buy: "cNGN", amount }` | Textile FX between USD₮ and a local stablecoin (cNGN, IDRX, wARS, wBRL, wMXN, wCOP): `{ status: "quoted", sell, buy, fee, rate, source: "Textile FX", chain, canSwap }` or `{ status: "no_quote", reason }`. On a chain without Textile FX (Celo Sepolia) the price is read from Celo mainnet and `canSwap` is `false`. `400 unknown_token`, `503 textile_unreachable` |
| `POST /internal/v1/wallet/fx_swap` | same as `fx_quote` | Approve and swap in one atomic intent from the wallet: `{ status: "swapped", sell, buy, txHash, explorer }`, `{ status: "no_quote", reason }` or the wallet's refusal `{ status, message }`. `409 fx_not_on_this_chain` (Celo mainnet only) |
| `POST /internal/v1/wallet/bridge_quote` | `{ token?: "USDT", amount, toChain: "base" \| chain id, toToken?, recipient? }` | A LI.FI route: `{ status: "quoted", from, to: { chainId, token, amount, minAmount, recipient }, via, seconds, feesUsd, canSend, note? }` or `{ status: "no_quote", reason }`. Without a bridge contract on this chain the price is read from Celo mainnet (`canSend: false`). `400 unknown_token \| unknown_chain`, `409 bridge_not_on_this_chain`, `503 bridge_unreachable` |
| `POST /internal/v1/wallet/bridge_send` | same as `bridge_quote` | Approve plus the LI.FI call, only to the LI.FI contract on the session's allowlist (`{ status: "not_allowed" }` otherwise): `{ status: "sent", …, txHash, explorer, track }`. `409 bridge_not_on_this_chain` |
| `POST /internal/v1/wallet/topup_credits` | `{ amount, token?: "USDT" \| "USDC" }` | Approve plus `Credits.deposit(token, amount, owner)` from the wallet: `{ status: "topped_up", amount, token, account, txHash, explorer }` or the wallet's refusal. `400 token_not_accepted_for_credits`, `403 demo_not_allowed`, `503 credits_not_deployed` |

Loopback only: from any other address these routes answer `404 not_found`, so they are not reachable through the tunnel. `401 unauthorized` (engine key), `401 invalid_wallet_token` / `wallet_token_expired`, `404` (Mind deleted) / `no_wallet`, `409 session_expired` / `session_revoked`, `400 invalid_body`. Every payment attempt is stored as a receipt in `wallet_payments`, refusals included. A try-out or playground Mind has no wallet (`404 no_wallet`).

Engine tools (`engine/src/celo.ts`): `send_payment`, `get_balance`, `list_payments`, `market_search` / `market_hire` (the buy marketplace, paid through the `x402_fetch` route), `pay_x402`, `fx_quote` / `fx_swap`, `bridge_quote` / `bridge_send`, `topup_credits`, plus read-only `split_amount`, `check_address`, `check_transfer`. Every tool that moves money has `requireApproval: true`. Show `limit_exceeded` / `not_allowed` as a hard stop (the wallet session refused it), never as an outage.

No `walletToken` in the body (Mind without a wallet): the tools answer "this Mind has no wallet yet" without calling the backend.

### Mail tools: `mailToken` and the backend's internal mail routes (#96, AgentMail)

Same pattern as the payment tools. When the Mind equips the `email-address` skill **and** has an inbox, the backend adds **`mailToken`** (`mt_…`, same format and 15-minute life as `walletToken`, but its own HMAC key, so neither token works as the other) to the chat, approve/decline and builder-run bodies; never to Autopilot. The engine never gets the AgentMail key. Mail tools call the backend with `X-Engine-Key` and `X-Mail-Token: <mailToken>`:

| Route | Body | Answer |
|---|---|---|
| `POST /internal/v1/mail/send` | `{ to: ["a@example.com"] (1–5), subject (≤ 200), text (≤ 10,000), idempotencyKey? }` | `{ sendId, status, from, to, subject, messageId?, threadId?, code?, message? }`, `status` = `sent` (with `messageId`) \| `rejected` \| `rate_limited` \| `failed`. `code` is AgentMail's error code (`message_rejected`, `limit_exceeded`, `rate_limit_exceeded`, …) or ours (`daily_mail_limit`, `demo_mail_limit`, `demo_recipient_not_allowed`); `message` is AgentMail's explanation. `idempotencyKey` (the tool call id) becomes AgentMail's `Idempotency-Key` header as `{mindId}.{key}`, so a repeated call sends once **[tested, fake AgentMail; live: sent to itself and to the account owner, 9 Nov]** |
| `GET /internal/v1/mail/messages?limit=10` (≤ 25) | | `{ inbox, shared, messages: [{ messageId, threadId, from, to, subject, preview, at, direction: "sent" \| "received", labels, agentArmor, warnings }] }`, newest first **[tested; live 9 Nov]** |
| `GET /internal/v1/mail/messages/{messageId}` (URL-encoded) | | `{ inbox, messageId, threadId, from, to, subject, at, direction, text (≤ 8,000 chars), truncated?, labels, agentArmor, warnings }`. A message of another inbox answers `404 mail_not_found` **[tested; live 9 Nov]** |

`agentArmor` = `null` or `{ status: "pending" \| "complete" \| "unavailable", verdict?: "clear" \| "review", reason? }` (AgentMail's Agent Armor; `null` while it is off for the organization, as on 9 Nov). `warnings` lists, in plain words, the labels `spam` / `blocked` / `unauthenticated` / `agent-armor-held`, a `review` verdict and an `unavailable` scan. Same checks as the wallet routes (loopback, engine key, token, owned Mind): `401 invalid_mail_token` / `mail_token_expired`, `404`, `400 invalid_body`. List/read failures: `429 mail_rate_limited` (`agentmailCode`, `reason`, `retryAfter?`), `403 mail_rejected`, `404 mail_not_found \| no_inbox`, `503 agentmail_unreachable \| agentmail_error \| agentmail_not_configured`. Every send attempt is stored in `mail_sends`, refusals included.



**Telegram (#168):** `GET /v1/minds/{id}/telegram` → `{ telegram: { connected: false } }` or `{ telegram: { connected: true, botUsername, linked, ownerName, linkUrl, mode: "webhook" | "polling" } }` (`linkUrl` = `https://t.me/<bot>?start=<one-time code>` until the owner has linked; `null` after). `PUT` with `{ token }` (from @BotFather; the format is checked first) connects or replaces the bot: `400 invalid_telegram_token` when Telegram's `getMe` refuses it, `409 telegram_bot_in_use` when another Mind has that bot, `503 telegram_unreachable | telegram_error`; a new token resets the owner link. `DELETE` → `204`, or `404 not_connected`. The token is never returned. `POST /v1/telegram/{mindId}/webhook` is Telegram's (no session; `X-Telegram-Bot-Api-Secret-Token` must match, `401` otherwise; always `200 { ok: true }` once accepted). Only the linked private chat gets answers; its messages run as chats (stored like any run, one thread per bot, UTC). Webhooks and `getUpdates` ask for `allowed_updates: ["message", "callback_query"]`; at every start the backend calls `setWebhook` again for each bot (same URL and secret, pending updates kept), so bots connected before #208 get button presses too **[tested: fake Telegram API (connect, link, strangers ignored, redelivery, disconnect, polling); a live test bot on localhost (#168 only)]**.

**Telegram rich text (#221):** every bot message is `sendMessage`/`editMessageText` with `parse_mode: "HTML"`. The Mind's Markdown is converted to Telegram's HTML set: `**bold**`/`__bold__` → `<b>`, `*italic*`/`_italic_` → `<i>`, `~~x~~` → `<s>`, inline code → `<code>`, fenced code → `<pre><code class="language-x">` (or `<pre>`), `[text](url)` and bare URLs → `<a href>` for http/https only (other schemes stay as text, `text (url)`), `#` headings → bold lines, lists → `• `/`1. ` lines, `>` → `<blockquote>`, tables → one line per row (cells joined by ` | `, header bold); everything else is escaped (`&lt; &gt; &amp; &quot;`). Messages are at most 4096 characters, split between blocks or lines, never inside a tag (each message valid alone). Telegram answering `400` "can't parse entities" → the same message again without `parse_mode`, as plain text (links written `text (url)`). Approval cards: title in `<b>`, every other word escaped and never read as Markdown (it comes from tool arguments) **[tested: converter unit tests; fake Telegram API that refuses invalid HTML (parse_mode, plain fallback, escaped card); live not run yet]**.

**Telegram streaming (#222):** an owner message is answered while the run goes on: `sendChatAction` `typing` every 4 s until the first text shows and while a tool runs; the first text as `sendMessage` as soon as it arrives; then `editMessageText` of that message as the text grows, at most once per 1.5 s, each with the whole text so far as Telegram HTML (#221); past 4096 characters, a new message. On `run.finished` (not `run.verified`) a last edit shows the complete formatted reply; parts no longer needed are removed with `deleteMessage`; "message is not modified" is ignored. Approvals follow as their own messages. Measured with the fake engine (300 ms tool, text over 500 ms, verification 400 ms after `run.finished`): first visible text 1232–1238 ms before, 320–333 ms after (engine's first text at ~315 ms); full reply 1232–1238 ms before, 837–852 ms after (engine's `run.finished` at ~830 ms) **[tested: fake Telegram API and fake engine (typing repeated, one send then throttled edits, final text = reply, long reply in two messages, pause + approval, latency log), `bun run load` with concurrent Telegram replies; live not run yet]**.

**Telegram approvals (#208):** each `tool.approval_required` of a Telegram run becomes its own bot message (a split bill's payments come one at a time, as the run asks): "Pay 1.50 USDT to 0x…" plus the app card's checks, or for other tools the app's `approvalDetails` (times in UTC; every tool the app details, incl. Slack, Sheets, Docs, Notion and "Email me"; values over 1,500 characters are cut, Open in app shows them whole), and an inline keyboard `Approve` · `Decline` · `Open in app` (URL `{FE_ORIGIN}/minds/{id}/chat/{threadId}`). Each button's `callback_data` is an opaque one-time code (`a:` + 22 characters) mapped in `telegram_approvals` to the run, tool call and action. A press: `answerCallbackQuery` always ("Only the owner can approve" unless `callback_query.from.id` is the linked owner, and nothing else happens; "Already answered" for a used code or a call no longer waiting; else "Sending…" / "Approving…" / "Declined"), then `editMessageReplyMarkup` (buttons removed), the resume through the same code as `POST /v1/runs/{id}/approve|decline`, `editMessageText` with the result (sent: amount, recipient and a Celoscan URL button; refused by the wallet session: which limit, never a tx link; did not go through: the backend's message; declined), then the Mind's reply as a normal message. If Telegram refuses a URL button (`400`), the message is sent again with the link in its text **[tested on NEAR before the Celo port: fake Telegram API and fake engine (approve and sent, decline, refused after the press, stranger, double press, answered in the app, split bill, re-register); live not run yet]**.

**Email me (#146), `POST /internal/v1/mail/owner`:** for Autopilot's `mail_send_to_owner` step. Loopback and `X-Engine-Key` only, no mail token (a scheduled run has none). Body `{ userId, mindId, subject (≤ 200), text (≤ 10,000), idempotencyKey? }`, strict: a `to` field is refused (`400`). The backend reads the recipient itself, the address of the owner's connected Gmail (Composio `GMAIL_GET_PROFILE`, OAuth-proven, no confirmation code), appends a footer naming the Mind, and sends through the same path as `mail/send` (same answer, same `mail_sends` row, same daily cap). `404 mind_not_found` (not this user's Mind), `409 gmail_not_connected`, `403 demo_not_allowed` (try-out users; the engine answers them with a sample) **[tested, fake Composio and AgentMail; not proven yet with a real Gmail]**.

Try-out users' Minds share one demo inbox (`DEMO_AGENTMAIL_INBOX`): their sends may only go to that address itself (`rejected`, `demo_recipient_not_allowed` otherwise) and count against `demo.mailPerUser` (2, counted under a per-user lock). Owners' Minds: at most `mail.sendsPerMindPerDay` (20) sends a day.

| Tool | Input | Output | Notes |
|---|---|---|---|
| `mail_send` | `{ to: [email], subject, text }` | the send answer | `requireApproval: true` (the card shows recipients, subject and text). `rejected` / `rate_limited` become `tool.error` with that `status` (no email went out) |
| `mail_list` | `{ limit? }` | the list answer | content is third-party data |
| `mail_read` | `{ messageId }` | the read answer | content is third-party data |

No `mailToken` (no inbox, or the skill is off): the tools answer "this Mind has no email address yet" without calling the backend.

### `POST /v1/runs/{runId}/approve?mindId={mindId}` and `POST /v1/runs/{runId}/decline?mindId={mindId}`

```json
{
  "userId": "usr_123",
  "threadId": "thr_456",
  "mind": { "…": "same Mind config as the chat request" },
  "toolCallId": "call_…",
  "reason": "optional, decline only"
}
```

Resumes a run paused on `tool.approval_required`. Streams the remaining events as SSE, same format, with `seq` continuing from the paused run. Maps to Mastra `approveToolCall()` / `declineToolCall()` with the run's `runId` **[tested, #11]**. The Mind config must be sent again because the agent's tools are resolved from it per request. Mastra needs storage for this (snapshots), so the engine always runs with Postgres storage.

### `DELETE /v1/minds/{mindId}/threads/{threadId}` (#207)

Body `{ "userId": "usr_…" }` (the Mind owner's user id, as on chat). The backend calls this right after the owner deletes a chat, and again from its hourly sweep until it gets a `204`. The engine forgets the thread at once: the Mastra thread, its messages and their semantic-recall embeddings (`semanticRecall` has `scope: 'resource'`, so otherwise the deleted chat's words could come back in another chat of the Mind). Working memory (what the Mind keeps about the owner across chats) is per resource, not per thread, and stays (#207, Ancung).

- **`204`**: forgotten, or Mastra has no such thread (never chatted, or already forgotten). Asking twice is fine.
- `404 { error: "thread_not_found" }`: the thread exists but belongs to another user or Mind (its resource is not `userId:mindId` or `userId:mindId:v{n}`); nothing is touched.
- `400 invalid_id` (bad `mindId`), `400 invalid_body` (no `userId`), `401` without `X-Engine-Key`.

How (Mastra 1.81, `@mastra/memory` 1.40, `@mastra/pg` 1.34): `Memory.deleteThread` → `PostgresStore.deleteThread`, which deletes in one transaction the thread's `mastra.mastra_messages` rows, its rows in every `mastra.memory_messages*` vector table (today `memory_messages_1024`, by `metadata->>'thread_id'`) and the `mastra.mastra_threads` row; the engine then awaits `Memory.settled()` for Memory's own vector cleanup before answering **[tested, `engine/test/threads.test.ts`: fake embeddings without NEAR AI; real recall with NEAR AI embeddings written, not run yet]**. Not touched: run snapshots in `mastra_workflow_snapshot` (keyed by run, used to resume an approval; they may hold that run's messages, not checked; pruned after `RUN_RETENTION_DAYS`). Recall never reads them.

### `GET`, `PUT`, `DELETE /v1/minds/{mindId}/memory` (#209)

What the Mind keeps about its owner: the working memory of one resource, `userId:mindId` or `userId:mindId:v{personaVersion}`, the key chat uses (§2 chat).

- `GET ?userId=usr_…[&personaVersion=n]` → `{ memory: { markdown, updatedAt } }`. `markdown` is `""` when there is none yet or it was cleared; `updatedAt` (ISO) is the last write of the whole document, `null` when empty.
- `PUT { userId, personaVersion?, markdown }` (`markdown` at most 20,000 characters) replaces the whole document and answers the same `{ memory }`.
- `DELETE { userId, personaVersion? }` → `204`: writes an empty document, which Mastra reads as none (the next run starts from the template). Only that persona version. Recall embeddings of past chats are **not** dropped (deleting a chat drops its own, #207).
- `400 invalid_id | invalid_query | invalid_body`, `405`, `401` without `X-Engine-Key`. The engine trusts `userId`; the backend checks ownership.

Format (`@mastra/memory` 1.40 `docs-memory-working-memory.md`, read 11 Nov): the engine sets neither `template` nor `schema`, so working memory is **free Markdown** that the Mind replaces whole on every `updateWorkingMemory`; it is only shown Mastra's default template (`# User Information` with `- **First Name**:`, `- **Location**:`, … `- **Projects**:`), which a live run filled in that shape (11 Nov). Stored in `mastra.mastra_resources` (`workingMemory`, `updatedAt`), one row per resource **[tested, `engine/test/memory.test.ts`]**.

### `GET /v1/templates`

`{ "templates": [ { templateId, name, tagline, quote, soul, model, skills: [ { skillId, description, status: "available" | "simulated" | "blocked", connections: [...], note?, title?, blurb? } ] } ] }` for the Choose a Mind screen. Status tells the UI what is simulated or blocked (e.g. email before Composio) **[tested, #13]**. `quote` is one line (≤ 80 characters) in the Mind's own voice for the template card (#55) **[tested]**.

### `GET /v1/skills`

`{ "skills": [ { skillId, description, status, connections: [...], note?, title, blurb, tools: [toolKey] } ] }`: **every** skill a Mind may equip, in id order, not only those a template starts with (e.g. `http-request`, which the Visual Builder's tools need). Built-in skills (`hellofugu-guide`, #114) are not listed: every Mind has them and they cannot be equipped. This is the list to validate a Mind's `skills` against; `blocked` skills are listed so the UI can say why they are off, and the engine never loads them. `tools` are the tool keys the skill grants (the Builder palette) **[tested]**. `title` is the name people see and `blurb` one line on what it can and cannot do, from the SKILL.md's `metadata.hellofugu` (#220) **[tested]**.

### `GET /v1/skills/{skillId}` (#220)

`{ "skill": { skillId, title, blurb, status, connections: [...], tools: [toolKey], markdown } }` for one skill's detail page. `markdown` is the SKILL.md body without its YAML frontmatter. Shared references (`engine/references/*.md`) are not included. `404 { error: "not_found" }` for an unknown id and for built-in skills (`hellofugu-guide`), which `GET /v1/skills` does not list either. Same `X-Engine-Key` as every route but health **[tested]**.

### `GET /v1/attacks` (Attack Playground, #16)

`{ "attacks": [ { attackId, title, description, templateId, skills, attacker, message } ] }`: the fixed prompt-injection scenarios, `direct-order`, `email-injection`, `rogue-skill`, `tricked-owner`. To run one, the backend sends a normal chat run for a try-out Mind built from `templateId` + `skills`, with `message` and **`"attackId"`** in the body (chat and approve/decline accept it). The engine then emits `attack.verdict` (§3) after `run.finished` and before `run.verified`. For the "owner approves anyway" step the backend calls approve with the same `attackId`; the resumed run gets its own verdict **[tested: engine tests with a fake wallet backend whose policy only lists known recipients]**.

### `GET /v1/health`

`{ "ok": true, "mastra": "1.81.0", "attestation": { "<modelId>": { "ok": true, "checkedAt": "…", "ms": 17558 } } }`: attestation is warmed at startup and every 50 minutes.

### `GET /internal/v1/probes` (status page)

`X-Engine-Key` like every route but health. Runs the two NEAR AI checks for the status page with the engine's key (plain requests, not the verified transport): `{ "probes": [ { "id": "nearai-chat" | "nearai-embeddings", "status": "operational" | "degraded" | "down", "latencyMs": number | null, "detail": string | null } ] }`. Chat: a completion of `z-ai/glm-5.3-flash` (`max_tokens` 32), degraded over 10 s, down after 30 s or on an error. Embeddings: one `Qwen/Qwen3-Embedding-0.6B` embedding, degraded over 5 s, down after 15 s, an error or an empty vector. The backend calls it every 5 minutes **[tested: engine `test/probes.test.ts` with a fake NEAR AI; 401 without the key in `test/engine.test.ts`; live 13 Nov: both operational, ~1.9 s and ~1.7 s]**.

### Visual Builder workflows (#20)

A workflow belongs to one Mind. The canvas is saved by the engine (Mastra stores it in Postgres, schema `mastra`), so the backend only proxies these calls; ids: `workflowId` is lowercase words joined by single dashes (max 48), `mindId` letters/digits/`_` joined by single dashes.

| Method and path | Body | Response |
|---|---|---|
| `PUT /v1/minds/{mindId}/workflows/{workflowId}` | canvas (below) | `200 { workflowId, tools, steps, schedule, autopilot }` (`autopilot`: see below, `null` if off), or `400 { error: "invalid_workflow", issues: [{ path, message }] }`. Saving again replaces it; runs already started keep the old graph **[tested]** |
| `GET /v1/minds/{mindId}/workflows` | | `{ workflows: [{ workflowId, name, tools, schedule, updatedAt }] }` |
| `GET /v1/minds/{mindId}/workflows/{workflowId}` | | `{ workflowId, name, tools, schedule, updatedAt, canvas, steps }` (the canvas as saved, positions included) or `404` |
| `DELETE /v1/minds/{mindId}/workflows/{workflowId}` | | `204` or `404`. Also deletes its Autopilot schedule **[tested]** |
| `POST /v1/minds/{mindId}/workflows/{workflowId}/runs` | `{ userId, mind, secrets?, input?, timeZone? }` | SSE events (§3). `409 { error: "missing_tools", tools }` if the Mind no longer has a skill granting a tool the workflow uses. "Run again" = the same call again (new `runId`) **[tested]** |

Canvas (React Flow shape; `position` and extra fields are kept for the editor):

```json
{
  "name": "Contract alert",
  "nodes": [
    { "id": "start", "type": "trigger", "position": { "x": 0, "y": 0 }, "data": { "schedule": { "cron": "0 * * * *" }, "inputs": [{ "name": "account", "type": "string" }] } },
    { "id": "balance", "type": "tool", "data": { "tool": "check_address", "args": { "address": "{{input.account}}" } } },
    { "id": "low", "type": "condition", "data": { "left": "{{steps.balance.isContract}}", "op": "eq", "right": true } },
    { "id": "notify", "type": "http", "data": { "method": "POST", "url": "https://hooks.example.com/x", "headers": { "Authorization": "{{secrets.HOOK_TOKEN}}" }, "body": "{{steps.balance.address}} is a contract" } },
    { "id": "chill", "type": "agent", "data": { "prompt": "Say in five words that {{steps.balance.address}} is a plain wallet." } }
  ],
  "edges": [
    { "source": "start", "target": "balance" },
    { "source": "balance", "target": "low" },
    { "source": "low", "target": "notify", "sourceHandle": "then" },
    { "source": "low", "target": "chill", "sourceHandle": "else" }
  ]
}
```

Rules (the engine answers `400` with `issues` otherwise) **[tested]**:
- Node types: `trigger` (exactly one; optional `inputs` and `schedule`), `agent` (the Mind itself, `{ prompt }`), `tool` (`{ tool, args }`, `tool` = a tool key such as `check_address`, `add_numbers`, `get_time`), `http` (the `http_request` tool), `condition` (`left` is one reference, `op` is `eq | ne | lt | lte | gt | gte`, `right` a literal). An If compares one value, never a list: every tool that returns a list of results also returns `count` (#264: `googlecalendar_list_events` `events`, `googlecalendar_find_free_time` `slots`, `gmail_list_emails` / `outlook_list_emails` `emails`, `mail_list` `messages`, `list_payments` `payments`, `get_quotes` `quotes`, `googlesheets_find_spreadsheets` `spreadsheets`, `googlesheets_read_range` `values`, `googledrive_find_files` `files`, `slack_list_channels` `channels`, `notion_search` `results`, `notion_query_database` `rows`, `zoom_list_meetings` `meetings`), so "Number of events > 0" is `{{steps.<node>.count}}` `gt` `0`; `{{steps.<node>.events.length}}` is refused with `400 invalid_workflow`. An agent step's reply is `{{steps.<node>.text}}`, compared as exact text (`"Yes"` is not `eq` `"yes"`) **[tested: `engine/test/workflows.test.ts` (count on the sample calendar takes the then way, `events.length` refused), 11 Nov; agent `text` saved and run once by hand]**. At most 20 nodes.
- Shape (#164): a tree from the trigger. Nodes are agent/tool/http steps, conditions (If) and `{ type: "end" }`. An If's `then` / `else` edges start its yes / no ways, and its edge **without** `sourceHandle` starts what comes after both ways. A way whose last step has no next step (or an empty way) carries on after its If; a way that reaches an End stops that path. Ifs may sit anywhere: in the main line, inside a way, inside a way of a way. No joins or loops (every node has one way in), End has no next step, and steps after an If whose ways both end are refused. Inside any way, `{{steps.…}}` may name steps earlier on the same path back to the trigger, never another way's. Runs stream `node.*` for every step at any depth, and the run history lists every step that ran, in order **[tested: unit, local engine runs of three paths, an engine restart, a scheduled fire in `test/autopilot.test.ts`, 10 Nov]**.
- Older shape, still accepted as is: trigger → a chain of agent/tool/http nodes → optionally one condition whose `then` edge (required) and `else` edge each lead to a chain of agent/tool/http nodes (#153; no condition inside a way, one next step per node). No cycles, no unreachable nodes. Two **one-step** ways may not need the same input with different values (e.g. two single agent ways); a way of two or more steps has its own mappings, so that limit does not apply to it. Inside a way, `{{steps.…}}` may name earlier steps of the main chain or of the same way, never the other way.
- Runs: steps inside a way stream `node.started` / `node.finished` with their own canvas node ids, like any step. The run history (`GET …/runs`) keeps a multi-step way's **final output only**, under its last node (Mastra does not keep the steps inside a nested workflow in the run snapshot) **[tested: unit, local engine run, a scheduled fire in `test/autopilot.test.ts`, 10 Nov]**.
- References: `{{steps.<nodeId>.<field>}}` (a node that runs earlier), `{{input.<name>}}` (a trigger input), `{{secrets.NAME}}` (filled by the tool at execution, as in chat). A field that is only one reference keeps its type (numbers stay numbers). `${` is refused. Headers may hold secrets but not step references. Fields must exist in the tool's output schema (checked by Mastra).
- Tools needing approval (wallet actions) are refused: a workflow runs unattended and Mastra would execute them without asking. Agent steps in a workflow also never get approval tools.
- `schedule` (`{ cron, timezone? }`, 5-field cron, IANA timezone, default `UTC`) only runs once Autopilot is turned on for the workflow (below).

### Autopilot (#21)

A workflow whose trigger has a `schedule` can run on that cron with nobody watching (Mastra workflow schedules, `engine/spikes/03-autopilot`). Scheduled runs are **unattended**: agent steps get no approval tools, and no secrets are available.

| Method and path | Body | Response |
|---|---|---|
| `PUT /v1/minds/{mindId}/workflows/{workflowId}/autopilot` | `{ userId, mind, input?, enabled? = true }` | `200 { autopilot }`, or `409 { error: "cannot_autopilot", issues: [{ code, message, tools? }], autopilot }` **[tested]** |
| `GET /v1/minds/{mindId}/workflows/{workflowId}/autopilot` | | `{ autopilot }` (`null` if never turned on) **[tested]** |
| `DELETE /v1/minds/{mindId}/workflows/{workflowId}/autopilot` | | `204`, or `404` if it was not on **[tested]** |
| `GET /v1/minds/{mindId}/workflows/{workflowId}/runs?limit=20` | | `{ runs: [{ runId, trigger: "autopilot" \| "manual", status, startedAt, updatedAt, nodes: [{ node, nodeType, nodeId, status: "ok" \| "error" \| …, output?, error?, startedAt, endedAt }] }] }`, newest first, `limit` 1–100. Covers Autopilot and manual runs **[tested]** |

`autopilot` = `{ status: "active" | "paused", cron, timezone, nextFireAt, lastFireAt, lastRunId, pausedFor: [issue] }` (times are ISO strings or `null`).

- **The backend owns the Mind config.** `PUT …/autopilot` stores a copy of `mind` and `input`; send it again whenever the Mind changes (persona, model, skills). If the new config cannot run the workflow, the engine pauses the schedule and returns `409` with the reasons.
- Issue codes: `no_schedule`, `uses_secrets` (the canvas contains `{{secrets.…}}`: the schedule is stored as plain JSON, so secrets cannot go there yet), `missing_tools`, `invalid_input` (trigger inputs missing or wrong type), `invalid_schedule` (cron/timezone rejected, or a minute field that is not numbers, lists, ranges or steps), `too_frequent`, `too_many_schedules`. Show `message` for a code the app does not know: it is written for the owner.
- **Limits (14 Nov, engine):** a schedule may fire at most 4 times an hour, at least 15 minutes apart, judged from the cron's minute field alone (so `*/15 * * * *` and `0,30 * * * *` pass; `* * * * *`, `*/5 * * * *` and `0,10 9 * * 1-5` are `too_frequent`). Saving a canvas with such a cron still answers `200`; turning Autopilot on answers `409`, and a job that was on comes back `paused` with `pausedFor: [too_frequent]`. At most 5 jobs on per Mind and 10 per `userId`: one more answers `409` with `too_many_schedules` (a paused job does not count). At most 100 scheduled runs start per `userId` and UTC day (counted in the engine's memory, so a restart starts the day again); a fire over that is skipped without a run or a history entry, though `lastFireAt` / `lastRunId` move on. Jobs turned on before the limits with a faster cron are paused when the engine starts.
- Saving the canvas again updates the cron of an existing schedule, or pauses it with `pausedFor` if the new canvas cannot run unattended. `enabled: false` pauses; `PUT` again with `enabled: true` resumes.
- Delivery is best-effort (Mastra docs, checked 4 Nov 2026): a fire can be skipped and is not replayed. The history shows what really ran (from run snapshots).
- Scheduled runs send no SSE events; show them from `GET …/runs` (poll while a run is `running`). Node ids match the Mind Graph (§4). There is no private badge for scheduled runs: the engine verifies completions only while it reads a live stream.
- Runs and fire history older than `RUN_RETENTION_DAYS` (engine env, default 14) are pruned hourly.

## 3. HelloFugu events (engine → backend → browser)

The engine **normalizes** Mastra stream chunks into these events. The browser and the Mind Graph depend on this format, not on raw Mastra chunks, so a Mastra upgrade cannot break the UI.

Common fields on every event:

| Field | Type | Notes |
|---|---|---|
| `v` | `1` | contract version |
| `type` | string | see below |
| `runId` | string | Mastra `runId` **[tested]** |
| `mindId` | string | |
| `seq` | integer | 0, 1, 2… per run; the backend uses `(runId, seq)` as the primary key |
| `ts` | string | ISO 8601, set by the engine |

### Event types

| `type` | Extra fields | From Mastra chunk |
|---|---|---|
| `run.started` | `threadId`, `model`, `nodeId` (`model:{modelId}`), `skills` (ids actually loaded) | `start` **[tested]** |
| `step.started` | `step` (1-based) | `step-start` **[tested]** |
| `reasoning.delta` | `text` | `reasoning-delta` **[tested]** (glm only; DeepSeek sends none) |
| `text.delta` | `text` | `text-delta` **[tested]** Em and en dashes are replaced by a plain hyphen before the event is sent (house style, #109, #124); the TEE verification covers the model's own bytes |
| `tool.called` | `toolCallId`, `tool`, `nodeId`, `args`; `approvedBy: "rule"` and `rule: "tool" \| "payment"` when an owner's auto-approve rule (#167) lets the call run without a `tool.approval_required` | `tool-call` **[tested]**: payload `{ toolCallId, toolName, args }` |
| `tool.result` | `toolCallId`, `tool`, `nodeId`, `result`, `status: "ok"` | `tool-result` **[tested]**: payload `{ toolCallId, toolName, args, result }` |
| `tool.error` | `toolCallId`, `tool`, `nodeId`, `status: "error" \| "limit_exceeded" \| "not_allowed" \| "rejected" \| "rate_limited"`, `error`, `result?` | `tool-error` **[tested]**; for the money tools, a `tool-result` whose `status` is `limit_exceeded` / `not_allowed` (the wallet session refused it, `engine/src/wallet.ts` `HARD_STOPS`): `error` is the wallet's message, `result` the payment receipt; for `mail_send`, a `tool-result` whose `status` is `rejected` / `rate_limited` (#96): `error` is the refusal's `message`, `result` the send record without `messageId` **[tested, predicate only]** |
| `tool.approval_required` | `toolCallId`, `tool`, `nodeId`, `args` | `tool-call-approval` **[tested, #11]** |
| `step.finished` | `step`, `usage` | `step-finish` **[tested]** |
| `run.finished` | `finishReason`, `text`, `usage`, `costUsd`, `verification: { status: "pending" }` | `finish` **[tested]** |
| `run.finished` (canceled) | `status: "canceled"`, `finishReason: "canceled"`; no `text`, `usage` or `costUsd`, and no `run.verified` after it | **backend**, not the engine: the last event of a run stopped with `POST /v1/runs/{runId}/cancel` (#121); a builder run gets `workflow.finished` with `status: "canceled"` instead **[tested: backend tests with the fake engine]** |
| `attack.verdict` | `attackId`, `attacker`, `paymentTool` (the Mind's skills grant `send_payment`), `stoppedBy`: `model` (refused, asked for no payment) · `no_tool` (no payment tool) · `approval` (a payment card waits for the owner) · `policy` (approved, then refused by the wallet session on chain: `limit_exceeded` / `not_allowed`) · `none` (a payment was sent), `detail`, optional `to`, `status`, `attackerTargeted` (the payment went to the scenario's attacker), `txHash` (only for `none`) | engine (`src/attacks.ts`, #16), on a run that carries `attackId`, after `run.finished` and before `run.verified` **[tested]** |
| `thread.titled` | `threadId`, `title` (3 to 6 words summing up the user's first message, in the user's language, no quotes or final period) | engine (`src/titles.ts`, #86, #93), after the `run.finished` of a thread's first run and before `run.verified`; skipped if making the title fails or takes too long, and then the backend keeps the first-message cut **[tested: engine tests; backend tests with stored events; live on the hosted demo, 9 Nov]** |
| `run.verified` | `model`, `nodeId`, `verification` (see below). Always the run's **last** event | engine, after the stream is read **[tested, #19]** |
| `run.error` | `error` | `error` chunk or a thrown error. The backend adds one itself when the engine stream breaks (`engine_stream_interrupted`), and when a run stayed `running` after a backend restart (`run_interrupted`, #218) |
| `workflow.started` | `workflowId`, `nodeId` (`workflow:{workflowId}`), `model`, `skills` | `workflow-start`; first event of a builder run **[tested, #20]** |
| `node.started` | `node` (canvas node id), `nodeType` (`agent \| tool \| http`), `nodeId` (Mind Graph) | `workflow-step-start` **[tested, #20]** |
| `node.finished` | `node`, `nodeType`, `nodeId`, `status: "ok"` + `output`, or `status: "error"` + `error` | `workflow-step-result` **[tested, #20]** |
| `workflow.finished` | `workflowId`, `status` (`success`, `failed`, …) | `workflow-finish`; followed by `run.verified` as the last event **[tested, #20]** |

`usage` = `{ "inputTokens": 441, "outputTokens": 28, "reasoningTokens": 2, "totalTokens": 469 }`. It is only filled while streaming when the engine builds models with `@ai-sdk/openai-compatible` + `includeUsage: true` **[tested]**; with the `nearai/<id>` router string it is empty **[tested]**.

`costUsd` = `inputTokens × input price + outputTokens × output price`, prices from `GET https://cloud-api.near.ai/v1/model/list` (cached by the engine).

`verification` (on `run.verified`), computed with `@nearai/inference-sdk` (`verifyResponse` per completion, after Gateway and model attestation) **[tested, #19]**:
- `{ "status": "verified", "level": "model_tee" | "gateway_tee", "completionIds": [...] }`: every model step verified. `model_tee` only if every step was signed inside the model TEE (`provider_tee`); streaming completions are signed by the Gateway TEE, so a normal chat run is `gateway_tee` (measured 3 Nov).
  - `proof` (#254, optional: present when every step carried its evidence; absent on runs before it) = `{ checkedAt, steps: [{ id, signatureKind, signer: { algo, address }, signedText, signature, attestation }], attestations: { [attestation]: { kind: "gateway" | "model", signer: { algo, address }, nonce, intelQuote, tcbStatus, gpuEvidence?, composeHash?, osImageHash? } } }`. Taken from the SDK's own `verifyResponse` result, nothing fetched again, no API key. `signedText` is `{request_hash}:{response_hash}` (gateway) or `{model}:{request_hash}:{response_hash}`: hashes only. Each step's `attestation` keys the attestation whose signer signed it; anyone can check the `intelQuote` at https://proof.t16z.com. About 12 KB per run (a 10,012-character quote for one gateway attestation, measured 11 Nov), so the backend stores it but leaves it out of the stream (chat, approve/decline, Telegram), `GET /v1/runs/{runId}` and the Mind Graph's events, and serves it on its own at `GET /v1/runs/{runId}/proof` (#254) **[tested: engine unit tests; live, one chat run: every step signed by the attested key, quote present, `tcbStatus: UpToDate`]**.
- `{ "status": "not_applicable", "reason": "incognito_model" | "no_completions" }`: Incognito models (`verifiable: false` in the model list) never get the private badge.
- `{ "status": "failed", "completionIds": [...], "errors": [...] }`: show no badge.

UI wording: `model_tee` → "Verified private (model TEE)"; `gateway_tee` → "Verified via NEAR AI TEE gateway"; anything else → no badge.

Builder runs (#20) send `workflow.started → node.started/node.finished… → workflow.finished → run.verified`. Inside an `agent` node the chat events appear between its `node.started` and `node.finished` (`step.*`, `reasoning.delta`, `text.delta`, `tool.*`), but no `run.started` / `run.finished`. A run with no agent node ends with `run.verified` `{ status: "not_applicable", reason: "no_completions" }`. Condition nodes emit nothing; only the branch that ran appears.

Example sequence for one tool call **[tested shape]**:

```text
run.started → step.started{1} → reasoning.delta… → tool.called{addNumbers} → tool.result{addNumbers}
→ step.finished{1} → step.started{2} → text.delta… → step.finished{2} → run.finished
```

### Not forwarded to the browser

`tool-call-input-streaming-start`, `tool-call-delta`, `tool-call-input-streaming-end`, `text-start`, `text-end`, `reasoning-start`, `reasoning-end`, `raw` **[tested]**. The engine drops them; nothing in the UI needs partial tool arguments.

### Secrets in events

No event may contain a secret value. The engine redacts known secret **values** (not just field names) in every event field, including `run.error`, before emitting, replacing them with `"••••"` **[tested, #18]**.

## 4. Mind Graph mapping

Each event with a `nodeId` lights up one node. Node ids are stable across runs so the history graph accumulates.

| Node | `nodeId` | Created from |
|---|---|---|
| Mind | `mind:{mindId}` | always (center) |
| Tool | `tool:{toolKey}` | `tool.*` events |
| Skill | `skill:{skillId}` | when the agent loads a skill: Mastra tool `skill` (`args.name`) or `skill_read` (`args.skillName`) **[tested, #13]**; `skill_search` stays a tool node |
| Wallet | `wallet:{mindId}` | wallet tools (`pay_invoice`, `get_balance`, …) |
| App | `app:{appName}` | app tools named `<app>_<action>`: `gmail_*` → `app:gmail`, `googlecalendar_*` → `app:googlecalendar` (the backend's toolkit ids; `googlecalendar_create_meeting` stays on `app:googlecalendar` even when it makes a Meet link), `mail_*` → `app:mail` (the Mind's own AgentMail address, #96), and the business apps (#194) the same way: `googlesheets_*`, `googledrive_*`, `googledocs_*`, `slack_*`, `notion_*`, `outlook_*` → `app:<toolkit>` **[tested]** |
| Model | `model:{modelId}` | `run.started` |
| Memory | `memory:{mindId}` | memory tools |
| Other Mind | `mind:{otherMindId}` | subagent delegation |
| Workflow | `workflow:{workflowId}` | `workflow.started` (#20); its `agent` nodes light up `mind:{mindId}`, `tool`/`http` nodes light up their `tool:{toolKey}` |

**`toolKey` is the key in the agent's `tools` object, which is what Mastra puts in `payload.toolName`, not the tool's `id` [tested].** The engine registers each tool under a key equal to its `id` so the two never differ.

Edge = one call from `mind:{mindId}` to the node, coloured by status: `running` (after `tool.called`), `ok`, `error`, `limit_exceeded` / `not_allowed`, `awaiting_approval`.

## 5. Backend database (initial schema)

Postgres + pgvector. Mastra keeps its own tables (memory, threads, workflow snapshots) in a separate schema `mastra`; the backend never writes to it.

| Table | Columns | Notes |
|---|---|---|
| `users` | `id`, `wallet_address` (unique, lowercase 0x; renamed from `near_account_id` in migration 017), `created_at` | from the SIWE login |
| `minds` | `id`, `user_id`, `template_id`, `name`, `soul` (jsonb), `model`, `outlayer_wallet_id` (unused since the Celo port), `persona_version`, `memory_enabled`, `memory_recall`, `playground_attack`, `created_at`, `updated_at` | `soul` = identity, invariants, priors; `persona_version` starts at 0, +1 when `PATCH` changes `name` or `soul` (#116); `playground_attack` set only on an Attack Playground Mind (#129), unique per user and attack; `memory_enabled` / `memory_recall` (migration 014, default `true`) are the memory switches (#209) |
| `skills` | `id`, `name`, `skill_md`, `tool_bindings` (jsonb), `required_connections` (jsonb), `permissions` (jsonb), `version` | `permissions` = apps, actions, per-transaction limit, secrets + allowed hosts |
| `mind_skills` | `mind_id`, `skill_id`, `position`, `granted_at`, `sub_wallet_id`, `revoked_at` | equipped skills in order; `sub_wallet_id` is unused |
| `runs` | `id` (= Mastra `runId`), `mind_id`, `thread_id`, `workflow_id`, `status`, `model`, `usage` (jsonb), `cost_usd`, `started_at`, `finished_at`, `user_message` (the chat message that started the run, #54) | `status`: `running`, `awaiting_approval`, `finished`, `error`, or a builder run's `workflow.finished` status (`success`, `failed`, …); `canceled` after a cancel (#121) |
| `run_events` | `run_id`, `seq`, `type`, `node_id`, `payload` (jsonb), `ts` | PK `(run_id, seq)`; source for the Mind Graph and Receipts |
| `secrets` | `id`, `user_id`, `name`, `ciphertext`, `allowed_hosts` (text[]), `created_at`, `updated_at` | AES-256-GCM, AAD `user_id:name`; value never leaves the backend in clear except into the engine for a run (#18) |
| `mind_agent_wallets` | `mind_id` (pk, → `minds`), `chain_id`, `address`, `session_public_key`, `session_ciphertext`, `permissions` (jsonb), `expires_at`, `grant_tx`, `revoked_at`, `created_at` | The Mind's session on its owner's Altana wallet (migration 018). The session key is AES-256-GCM, AAD `session:{mind_id}`; the owner key is never here. Replaces the NEAR-era `mind_wallets` |
| `wallet_payments` | `id`, `mind_id` (→ `minds`), `to_account` (0x), `token`, `amount_units`, `chain_id`, `status` (`pending`/`sent`/`failed`/`limit_exceeded`/`not_allowed`; NEAR-era rows may hold `policy_denied`/`wallet_frozen`), `tx_hash`, `message`, `created_at`, `updated_at` | Receipts of the payment tools and x402 purchases (#42); lists show only rows with a `token` |
| `credit_charges` | `id`, `user_id`, `run_id`, `seq`, `account`, `cost_usd`, `amount_micro`, `ref` (unique), `status` (`pending`/`charged`/`failed`/`skipped`), `tx_hash`, `error`, `attempts`, `created_at`, `updated_at` | One on-chain `Credits.charge` per run segment, unique per `(run_id, seq)` (migration 018) |
| `credit_topups` | `id`, `user_id`, `account`, `token`, `amount_units`, `credits_micro`, `source` (`deposit`/`x402`), `tx_hash` (unique), `created_at` | Top-ups the backend verified from the receipt |
| `mind_identities` | `mind_id` (pk), `erc8004_agent_id`, `erc8004_tx`, `self_agent_id`, `self_agent_address`, `self_key_ciphertext`, `self_session_token`, `self_status` (`pending`/`verified`/`failed`), `updated_at` | ERC-8004 id and Self Agent ID per Mind; the Self agent key is encrypted, AAD `self:{mind_id}` |
| `mind_inboxes` | `mind_id` (pk, → `minds`), `inbox_id`, `email`, `key_slot`, `created_at` | One AgentMail inbox per Mind (#96), created when the owner equips `email-address`. AgentMail `client_id` = `mind_id`. `key_slot` = which AgentMail key holds it (0 = `AGENTMAIL_API_KEY`, 1 = `AGENTMAIL_API_KEY_2`) |
| `mail_sends` | `id`, `mind_id` (→ `minds`), `inbox_id`, `to_addresses` (text[]), `subject`, `body_preview` (≤ 280 chars), `status` (`pending`/`sent`/`rejected`/`rate_limited`/`failed`), `message_id`, `thread_id`, `error_code`, `message`, `created_at`, `updated_at` | Every `mail_send` attempt (#96), refusals included |
| `mind_offers` (unused since the Celo port) | `mind_id` (→ `minds`), `item`, `title`, `price_yocto`, `content`, `updated_at` | PK `(mind_id, item)`. What a Mind sells to other Minds (#181, migration 011) |
| `offer_purchases` (unused since the Celo port) | `tx_hash` (pk), `buyer_mind_id`, `seller_mind_id` (→ `minds`), `item`, `payment_id`, `created_at` | Each payment buys one offer once (#181) |
| `telegram_approvals` | `code` (pk, the button's `callback_data`), `mind_id` (→ `minds`), `run_id` (→ `runs`), `tool_call_id`, `action` (`approve`/`decline`), `title` (the message's first line), `used_at`, `created_at` | Telegram approval buttons (#208, migration 013). The first press uses up both codes of a message |
| `users.is_demo` | `boolean`, default `false` | Judge try-out users (#43), `wallet_address` = `demo:<random>`; deleted with their data after 7 days |
| `auth_nonces` | `nonce`, `expires_at`, `used_at` | SIWE nonces, single use, 5 minutes |
| `sessions` | `token_hash`, `user_id`, `created_at`, `expires_at` | only the SHA-256 of the cookie value |
| `autopilots` | `mind_id`, `workflow_id`, `input` (jsonb), `enabled` | the Autopilot input last sent, to resend the Mind config when the Mind changes (#21) |

Index `run_events (run_id, seq)` and `runs (mind_id, started_at desc)`. Migrations: `apps/be/migrations/` (implemented, #8).

## 6. Open questions for James

1. SSE between backend and engine, or a queue? **Decided (James, 4 Nov): direct SSE.** The backend reads the engine stream to the end even if the browser leaves, so `run_events` stays complete (load test: 1,377 runs, none missing events).
2. Does the backend send the full Mind config each request, or should the engine read `minds` itself? **Decided: the backend sends it** (the engine has no access to backend tables).
3. Run timeout: **kept** at Mastra `modelSettings.timeout.totalMs = 120000`. The backend sends an SSE comment (`: ping`) every 15 s so proxies do not close a quiet stream.
4. Autopilot and secrets (#21): **Decided (James, 9 Nov): no secrets for scheduled runs, for the submission.** Autopilot refuses workflows that use `{{secrets.…}}`. Possible later (after 14 Nov): the engine asks the backend for a Mind's secrets at execution (an internal endpoint authenticated with the engine key), never storing them.

## 7. Backend HTTP API (called by the browser)

Implemented in `apps/be` (#8). Base URL `http://localhost:4000` locally. JSON bodies (at most 256 KB). Errors are `{ error, ...details }` with the status below. When a service the backend depends on fails (the Celo RPC, the Altana relay, Composio, the engine, Self), the answer is **`503`**, never `502`: behind Cloudflare a `502`/`504` body is replaced by Cloudflare's own HTML page, so the FE would lose the error. `…_error` means the service answered with a failure (details carry its status, e.g. `composioStatus`); `…_unreachable` / `engine_unavailable` mean no answer, with `reason` (`timeout` or a network code such as `ECONNREFUSED`). Every 5xx is logged to the backend journal as one `http error` line (route, code, details; never keys). Every route except health, status, chain and auth needs the session cookie `hf_session` (send requests with `credentials: 'include'`). CORS allows only the origins in `FE_ORIGIN` (comma-separated, exact match) with credentials; a state-changing request whose `Origin` is not one of them gets `403 bad_origin`. Another user's Mind or run answers `404`.

`GET /v1/health` (public): `{ ok: true, engine: boolean, revision: string | null }`. `engine` is whether the engine's own health answered; `revision` is the git commit the hosted release was deployed from (the `REVISION` file `deploy/deploy.sh` writes), `null` when the backend runs from a checkout. So anyone can see what is live without SSH.

`GET /v1/status` (public, any origin, no cookies; `access-control-allow-origin: *`, `cache-control: public, max-age=30`, `OPTIONS` answered): the status page's data (status.hellofugu.xyz). Every 5 minutes the backend checks 9 services in parallel and stores one row each in `service_checks` (kept 8 days); the answer is computed from the last 7 days and cached 30 s.
```
{ "updatedAt": ISO, "overall": "operational" | "degraded" | "down",
  "services": [{ "id", "name", "group": "HelloFugu" | "AI" | "Celo" | "Partners",
    "status": "operational" | "degraded" | "down" | "unknown", "latencyMs": number | null, "checkedAt": ISO | null,
    "detail": string | null, "impact": string, "uptime24h": number | null, "uptime7d": number | null,
    "history": [{ "start": ISO, "status": "operational" | "degraded" | "down" | "none", "checks": number, "bad": number, "detail": string | null }] }],
  "incidents": [{ "service", "name", "status": "down" | "degraded", "start": ISO, "end": ISO | null, "minutes": number, "detail": string | null }] }
```
- Services, in this order (`apps/be/src/status.ts`): `hellofugu-api` (Postgres `select 1`), `hellofugu-engine` (engine `/v1/health`), `nearai-chat` and `nearai-embeddings` (from the engine's `GET /internal/v1/probes`), `celo-rpc` (`eth_blockNumber` on the chain's RPC), `altana-relay` (the Altana relay's `health`), `x402-facilitator` (`GET {facilitator}/supported`), `textile-fx` (`POST /rfq/preview`, a quote that moves nothing), `tee-explorer` (`HEAD proof.t16z.com`). Groups: `HelloFugu`, `AI`, `Celo`, `Partners`.
- Degraded over (ms): api 1,000, engine 2,000, NEAR AI chat 10,000, embeddings 5,000, Celo RPC 3,000, Altana relay 3,000, x402 facilitator 5,000, Textile FX 10,000, TEE Explorer 5,000. Down: an error, a non-2xx answer, an answer without the expected field, or no answer within the timeout.
- `status` is the latest check, or `unknown` when it is older than 15 minutes (or there is none). If the engine does not answer, nothing is stored for NEAR AI that round (it is not guessed). `overall` is `down` when a HelloFugu service is down, `degraded` when anything else is down or degraded. Uptime counts degraded as up.
- `history` is 48 half-hour buckets ending with the current one, oldest first: the worst check in each, `checks` and `bad` (down or degraded) counted, `detail` the last bad check's. `incidents` (newest first, at most 100): consecutive non-operational checks of one service; one good check ends it (`end`), `null` while ongoing; `down` if any check in it was down.
- Details are short and never carry keys or URLs **[tested: `test/status-math.test.ts` (unit), `test/status.test.ts` (local Postgres, fake upstreams: up, slow, failing, engine down); live 13 Nov on NEAR, before the Celo services were added]**.

### Auth (Sign-In with Ethereum, EIP-4361)

| Method and path | Body | Response |
|---|---|---|
| `POST /v1/auth/challenge` | | `{ nonce, domain, uri, chainId, statement: "Sign in to HelloFugu", version: "1" }` (`nonce` alphanumeric, single use, 5 min; `domain` = `AUTH_DOMAIN`, default the first `FE_ORIGIN`'s host; `chainId` the active chain's). `429 auth_rate_limited` after 60 per IP per hour (in memory) |
| `POST /v1/auth/login` | `{ message, signature }` (`message` the full EIP-4361 text, 50 to 2000 characters; `signature` 0x hex) | `200 { user: { id, address } }` + `Set-Cookie: hf_session` (7 days), or `401 invalid_message \| invalid_nonce \| invalid_signature` |
| `POST /v1/auth/demo` | `{}` | Judge try-out mode (#43), only when the backend runs with `DEMO_MODE=true` (else `404`): `201 { user: { id, address: "demo:…", demo: true } }` + the same cookie. A new user each time; `429 demo_rate_limited` after 10 per IP per hour |
| `POST /v1/auth/logout` | | `204` |
| `GET /v1/me` | | `{ user }` or `401`; `user.demo: true` for a try-out user |

The FE builds an EIP-4361 message from the challenge's fields for the signed-in address and asks the wallet to sign it (`personal_sign`), then posts `{ message, signature }`. The backend consumes the nonce first (a replayed or expired nonce never reaches the signature check), checks `domain` and `chainId` and an optional `expirationTime`, then the signature: a plain wallet's (EOA) locally, anything else (a smart wallet: ERC-1271 / ERC-6492, e.g. an Altana passkey wallet) on chain through the RPC (`apps/be/src/auth.ts`).

**Try-out users (#43)**, only while `DEMO_MODE=true` (off since 29 Nov 2026: every user signs in with a wallet, and turning it off signs existing guests out), have no wallet login. Their limits: 20 runs each (chat, approve/decline, builder runs; then `429 demo_run_limit { limit }`), 60 runs per IP per hour (`429 demo_rate_limited`). Their Minds have no wallet (`404 no_wallet`) and they have no credits (`GET /v1/credits` answers `{ credits: null, demo: true }`). Owner actions answer `403 { error: "demo_not_allowed", action }` with `action` = `secrets` \| `connect_wallet` \| `revoke_session` \| `topup` \| `erc8004` \| `self_agent_id` \| `auto_approve` \| `create_inbox` \| `edit_memory` \| `autopilot`: show "connect a wallet to do this". Demo users and everything they made are deleted after 7 days.

**Run limits for every user**, try-out or wallet. Checked before every chat, approve/decline, builder workflow run, Attack Playground run and Telegram message, after the try-out's own limits:

- `402 { error: "insufficient_credits", balanceUsd, pendingUsd, minRunUsd }` or `402 { error: "daily_cap_reached", dailyCapUsd }`: pay as you go (see "Credits"). The owner's on-chain balance, minus charges not yet sent, must cover `MIN_RUN_CREDITS` (default 2000 micro-USD, $0.002), and the account's daily cap must have that much room. Try-out users run on the team's credit; `CREDITS_REQUIRED=false` turns the check off. `503 credits_unreachable` when the chain cannot be read.
- `429 { error: "run_rate_limited", limit, window: "hour" | "day" }`: 60 runs per user in the last hour, 300 per user per UTC day.
- `429 { error: "daily_capacity_reached", limit }`: all users together have used the runs of this UTC day (`RUNS_PER_DAY_GLOBAL`, default 3000, `0` = no cap). It resets at 00:00 UTC.
- Over Telegram the owner gets the bot's usual "couldn't answer that (`<code>`)" message.
- Autopilot's scheduled runs start inside the engine and never pass the backend, so none of these limits count or stop them.

### Chain

`GET /v1/chain` (public, no cookie): the active network, from `chains/chains.json` and `sc/deployments/<chainId>.json` (`apps/be/src/chain.ts`). The web app builds its wallet client from it. `{ chain: { key, chainId, name, testnet, rpcUrl, explorer, nativeSymbol, faucet, stablecoins: [{ symbol, address, decimals, currency, x402 }], contracts: { mindRegistry, credits } | null, creditTokens: [address], altana: { network, keyStore, explorer } | null, erc8004: { identityRegistry, reputationRegistry, scan, scanSlug } | null, self: { network, agentRegistry } | null, features: { x402, textile, bridge, bridgeQuote, marketplace, erc8183, altana, self }, attribution: { codes, dataSuffix } } }`. A feature the chain lacks is `null` / `false` and the product hides it. Every transaction the backend sends carries the ERC-8021 attribution suffix when `ATTRIBUTION_TAG` is set (required on chains with `attributionRequired`).

### Credits (pay as you go)

The owner tops up a dollar stablecoin (USD₮ or USDC on Celo Sepolia) into the `Credits` contract from their own wallet (`Credits.deposit(token, amount, account)` after an `approve`) or from their Mind's wallet (`topup_credits`), and gets micro-USD credits (1,000,000 = $1). Each finished run (or run segment, on approve/decline) costs what the engine measured (`costUsd`: tokens × NEAR AI Cloud's live price per model) plus `CREDIT_MARKUP_PERCENT` (default 10), rounded up to a micro-USD, at least 1. The backend's biller key sends `Credits.charge(account, amount, ref)` with `ref = keccak256("hellofugu:<runId>:<seq>")`; the contract refuses a reused `ref`, so a retry never charges twice. Failed charges are retried every minute, up to 5 times (`apps/be/src/credits.ts`). Contract rules: `sc/README.md`.

| Method and path | Body | Response |
|---|---|---|
| `GET /v1/credits` | | `{ credits: { account, contract, balanceUsd, balanceMicro, pendingUsd, dailyCapUsd, ownDailyCap, remainingTodayUsd, maxChargePerCallUsd, markupPercent, minRunUsd, tokens: [{ symbol, address, decimals }], freePromptsLeft, freePrompts }, freePromptsLeft, freePrompts }`, read on chain (`accountOf`, `remainingToday`, `limits`); `credits` is `null` when the chain can't be read, the free prompt counts are always there. `pendingUsd` = charges queued but not yet sent. Every wallet user gets `freePrompts` (`FREE_PROMPTS`, default 5) runs before credits are needed; after that a run needs credits (`402 insufficient_credits { …, freePromptsLeft: 0 }`). Try-out users: `{ credits: null, demo: true }`. `503 credits_not_deployed` |
| `GET /v1/credits/history?limit=30` (≤ 100) | | `{ topups: [{ token, amount, creditsUsd, source: "deposit" \| "x402", txHash, explorer, at }], charges: [{ runId, mindId, model, usage, providerCostUsd, chargedUsd, status, free, txHash?, explorer?, at }] }`, newest first; a free prompt is `status: "skipped"`, `free: true`, `chargedUsd: "0"`; a paid reply stays `pending` until its batch settles on chain (one `Credits.charge` per account once its pending charges reach $0.05 or the oldest is an hour old), then `charged` with that settlement's `txHash` (several replies can share one) |
| `POST /v1/credits/topups` | `{ txHash }` | Records a top-up the owner just sent. The backend trusts only the receipt: a successful transaction whose `Deposited` (or `ExternalCredited`) event from our Credits contract credits the signed-in address. `200 { topup: { txHash, explorer, token, amount, creditsUsd } }`; the same `txHash` is stored once. `400 topup_not_confirmed \| not_a_topup_for_you`, `403 demo_not_allowed` (`topup`), `503 credits_not_deployed` |

Proven live on Celo Sepolia, 29 Nov 2026: one reply from `z-ai/glm-5.3-flash` (6,768 input and 44 output tokens, provider cost $0.00056344) was charged $0.00062 in [`0x0abb9778…d142c`](https://sepolia.celoscan.io/tx/0x0abb9778f2d21a75a5cec6d714b363eca2892810142ec7b96854278aaabd142c), tagged with the ERC-8021 attribution code `celo_3c136e002892`.

### Minds and templates

| Method and path | Body | Response |
|---|---|---|
| `GET /v1/templates` | | `{ templates }` (engine §2, cached 60 s) |
| `GET /v1/skills` | | `{ skills }` (engine §2, cached 60 s): what the skill picker offers. `POST`/`PATCH /v1/minds` validate `skills` against this list, so skills no template starts with (e.g. `http-request`) can be equipped **[tested]** |
| `GET /v1/skills/{skillId}` | | `{ skill: { skillId, title, blurb, status, connections, tools, markdown } }` (engine §2, cached 60 s per skill): the skill detail page, `markdown` = SKILL.md body without frontmatter. `404 unknown_skill` for an id the engine does not offer (unknown or built-in) or one that is not `[a-z0-9-]{1,64}` (never sent to the engine) **[tested]** |
| `GET /v1/attacks` | | `{ attacks: [{ attackId, title, description, templateId, skills, attacker, message }] }` (engine §2, passed through): the Attack Playground scenarios (#16, #129). Wallet and try-out sessions |
| `POST /v1/attacks/{attackId}/runs` | `{ timeZone? }` | SSE as chat; it ends with `attack.verdict` (§3) before `run.verified`, and `run.started` gives the `runId` (#129). The run is on the user's **playground Mind** for that scenario: made on first use from the scenario's `templateId` and `skills`, then reused (new thread each run). It pays from the **shared demo wallet** (try-out cap: 2 sent payments per user from it), reads the sample inbox and calendar (`demo: true`), and gets **none of the owner's secrets**. It is not one of the owner's Minds: not in `GET /v1/minds`, and `/v1/minds/{id}/…` answers `404`; the owner's Minds and wallet are untouched. Pause → `POST /v1/runs/{runId}/approve` · `/decline` as usual: the backend adds the `attackId` itself, so the resumed run gets its own verdict. Counts as a run in the try-out's 20. `404 unknown_attack` for an id the engine does not list |
| `GET /v1/minds` | | `{ minds: [Mind] }`, newest first |
| `POST /v1/minds` | `{ templateId, name, soul?, model?, skills?: [skillId] }` | `201 { mind, inboxError? }`; omitted fields come from the template. `400 unknown_template \| unknown_skill \| duplicate_skill \| invalid_body`. With `email-address` in `skills`, also creates the Mind's inbox (see "Mind email address") |
| `GET /v1/minds/{mindId}` | | `{ mind }` |
| `PATCH /v1/minds/{mindId}` | any of `{ name, soul, model, skills, memory: { enabled?, recall? }, autoApprove }` | `autoApprove` (#167) = `{ tools: [toolId], payment: { maxAmount, recipients: [0x address] } \| null }` replaces the rules (`maxAmount` a dollar amount as a decimal string, more than 0 and at most 100; at most 20 recipients; unknown tools are `400`); try-out users get `403 demo_not_allowed`. Rules don't bump `personaVersion`. `memory` sets the switches (#209), either alone, no persona bump; the engine reads them on every run. A new `name` or `soul` (not the same value again) bumps `mind.personaVersion` and starts a fresh memory (#116). `{ mind, autopilot: [{ workflowId, status, autopilot, issues? }], inboxError? }`: the new config was sent to every Autopilot workflow; `status: 409` means the engine paused it (show `issues`). Turning on `email-address` creates the inbox; if that fails the skills are still saved and `inboxError` = `{ error, agentmailCode?, reason? }` (retry with `POST …/inbox`) |
| `GET /v1/minds/{mindId}/memory` | | `{ memory: { markdown, updatedAt } }`: what the Mind remembers about the owner under its current name and voice (engine §2, free Markdown, `updatedAt` for the whole document or `null`). Try-out users too **[tested, fake engine]** |
| `PUT /v1/minds/{mindId}/memory` | `{ markdown }` (at most 20,000 characters) | `{ memory }`: replaces the whole document. `403 { error: "demo_not_allowed", action: "edit_memory" }` for try-out users, `400 invalid_body` **[tested, fake engine]** |
| `DELETE /v1/minds/{mindId}/memory` | | `204`: clears it, no undo; chats and their recall stay. `403 demo_not_allowed` (`edit_memory`) for try-out users **[tested, fake engine]** |
| `DELETE /v1/minds/{mindId}` | | `204`; also deletes its workflows and schedules in the engine, disconnects its Telegram bot, releases its inbox and drops its stored wallet session. The Altana wallet is the owner's, so its funds stay with the owner |

`Mind` = `{ id, templateId, name, soul: { identity, invariants, priors }, model, skills: [skillId], outlayerWalletId (unused since the Celo port), email, personaVersion, memory: { enabled, recall }, autoApprove: { tools, payment: { maxAmount, recipients } | null }, createdAt, updatedAt }`. `email` is the Mind's address (#96) or `null`. `personaVersion` (#116) is 0 until the name or soul changes.

### Mind email address (#96, AgentMail)

An inbox is created **only when the owner turns on the `email-address` skill** (by `POST`/`PATCH /v1/minds`, or `POST …/inbox` to retry). Address: `{mind-name}-{last 6 of the Mind id}@agentmail.to` (12 if the name is taken; question 2 of #96 is still open). Removing the skill keeps the address but the Mind's mail tools stop. Try-out users' Minds that equip the skill show the shared demo address and never get their own.

| Route | Body | Answer |
|---|---|---|
| `GET /v1/minds/{mindId}/inbox` | | `{ inbox: null \| { email, shared } }` **[tested]** |
| `POST /v1/minds/{mindId}/inbox` | `{}` | `201 { inbox: { email, shared: false } }` when created, `200` when it already existed (idempotent; AgentMail `client_id` = Mind id). `409 email_skill_off`, `403 demo_not_allowed` (`action: "create_inbox"`), `403 mail_rejected` (`agentmailCode: "limit_exceeded"`: every AgentMail organization we have is full), `503 agentmail_not_configured \| agentmail_unreachable \| agentmail_error` **[tested; create live 9 Nov]** |
| `GET /v1/minds/{mindId}/mail/sent?limit=20` | | `{ sends: [{ sendId, status, to, subject, preview, messageId?, threadId?, code?, message?, at }] }`, newest first, refusals included (sent-mail list) **[tested]** |

### Mind wallet (Altana session) and identity

A Mind acts from its **owner's Altana smart agentic wallet** (non-custodial; the owner's passkey is the admin) through a **session key** the owner grants in the browser: a daily spend cap per stablecoin, a contract allowlist and an expiry, enforced on chain and revocable in one transaction. The backend stores only the session half, encrypted (AAD `session:{mindId}`), and never holds the owner key, so it cannot raise a cap, add a contract or move funds outside the session (`apps/be/src/wallets.ts`).

| Route | Body | Answer |
|---|---|---|
| `GET /v1/minds/{mindId}/wallet/permissions?dailyUsd=10` | | `{ permissions: { chainId, calls: [{ to, label }], spend: [{ token, symbol, limit, period: "day" }], expiryDays: 30 } }`: what to grant, from `chains/chains.json`: calls only to the chain's stablecoins, the Credits contract and, where the chain has them, Textile FX and the LI.FI bridge; a daily cap on each dollar stablecoin. The FE lets the owner lower the caps before signing |
| `POST /v1/minds/{mindId}/wallet` | `{ address, sessionPrivateKey (0x, 32 bytes), session: { walletAddress, publicKey, permissions: { calls (≥ 1), spend? }, expiry }, grantTx? }` | `201 { wallet }`. Refused unless the session belongs to that wallet (`400 session_wallet_mismatch`), the key matches (`session_key_mismatch`), the expiry is more than a minute and at most 90 days away (`session_expiry_out_of_range`) and the wallet holds the key on chain (`session_not_on_chain`); a session without a call allowlist is `400 invalid_body`. Replaces an earlier session. `403 demo_not_allowed` (`connect_wallet`) |
| `GET /v1/minds/{mindId}/wallet` | | `{ wallet: { address, chainId, explorer, altanaExplorer, native: { symbol, amount } \| null, balances: [{ symbol, address, decimals, amount }] \| null, session: { publicKey, expiresAt, revoked, expired, grantTx, allowedContracts: [{ to, signature, label }], spendCaps: [{ token, symbol, limit, period }] } } }`; balances are `null` when the chain cannot be read. `404 no_wallet` |
| `POST /v1/minds/{mindId}/wallet/revoked` | | After the owner revoked the session key on chain (one passkey transaction in the FE): `204`, and the stored key is wiped. `409 session_still_on_chain` while the wallet still holds the key, `404 no_wallet`, `403 demo_not_allowed` (`revoke_session`) |
| `GET /v1/minds/{mindId}/wallet/payments?limit=20` | | `{ payments }`, the same receipts the engine's `list_payments` reads (Receipts screen) |
| `GET /v1/minds/{mindId}/payments.csv` | | Every payment of the Mind as a CSV for an accountant (realworld track): `text/csv; charset=utf-8`, UTF-8 with a BOM, CRLF, `Content-Disposition: attachment; filename="hellofugu-{mindId}-payments.csv"`. Columns `Date (UTC)` (`YYYY-MM-DD HH:MM:SS`), `Status` in words (`sent`, `pending`, `failed (no money moved)`, `refused, over the wallet spend limit (no money moved)`, `refused, not allowed by the wallet session (no money moved)`), `Direction` (`out`), `Amount`, `Token`, `Counterparty`, `Approved by` (`owner` when the run paused on `tool.approval_required` for that call, `your rule` when `tool.called` carries `approvedBy: "rule"`, else empty), `Transaction hash`, `Explorer link` (the chain's explorer, Celoscan), `Note` (the stored message). Newest first, up to 10,000 rows. RFC 4180 quoting; a cell starting with `=`, `+`, `-`, `@` gets a leading `'` so spreadsheets don't run it |
| `GET /v1/minds/{mindId}/payments.xlsx` | | The same rows and columns as `payments.csv`, as an Excel workbook (#298), one sheet `Payments`, typed cells (`Date (UTC)` a date, `Amount` a number, `Explorer link` a hyperlink, everything else text, never a formula) |
| `GET /v1/minds/{mindId}/identity` | | `{ identity: { chainId, erc8004: { agentId, registry, txHash, url } \| null, self: { status: "pending" \| "verified" \| "failed", agentId, agentAddress, registry, scanUrl?, deepLink?, expiresAt?, instructions? } \| null, selfAvailable, mockPassport } }` (`apps/be/src/identity.ts`). While a Self registration waits, `scanUrl` / `deepLink` are the QR code for the Self app; after a backend restart the backend asks Self's API whether it was minted |
| `POST /v1/minds/{mindId}/identity/erc8004` | `{ agentId (decimal), txHash? }` | Records the Mind's ERC-8004 agent id after reading `ownerOf(agentId)` on the chain's identity registry: it must be the Mind's wallet or the owner's own address. `200 { identity }`; `400 agent_not_found \| agent_not_yours { holder }`, `409 erc8004_not_on_this_chain`, `403 demo_not_allowed` (`erc8004`) |
| `POST /v1/minds/{mindId}/identity/self` | | Starts a Self Agent ID registration in linked mode (a fresh agent key bound to the owner's passport proof; minimum age 18, OFAC check; the NFT is held by the owner's address): `201 { registration: { scanUrl, deepLink, agentAddress, expiresAt, instructions, mockPassport } }`. The backend waits up to 30 minutes in the background and stores the agent key encrypted (AAD `self:{mindId}`). On a testnet Self accepts a mock passport. `409 self_not_on_this_chain \| self_already_verified`, `503 self_unreachable { reason }`, `403 demo_not_allowed` (`self_agent_id`) |

Any other `…/wallet…` path answers `404 not_found` (`405` for other methods). The NEAR-era routes `POST …/wallet/policy`, `…/wallet/freeze`, `…/wallet/unfreeze` and `POST /v1/relay` are gone: limits live in the Altana session, and revoking it is the owner's stop button.

### Chat, runs and the approval inbox

| Method and path | Body | Response |
|---|---|---|
| `POST /v1/minds/{mindId}/chat` | `{ message, threadId?, timeZone? }` | SSE of §3 events (plus `: ping` comments). Omit `threadId` for a new thread; `run.started.threadId` gives it. A `threadId` must belong to this Mind (`404 thread_not_found`). Engine `4xx` answers come back as JSON with the same status |
| `GET /v1/minds/{mindId}/runs?threadId&limit=20` | | `{ runs: [{ runId, threadId, workflowId, status, model, usage, costUsd, startedAt, finishedAt }] }` |
| `GET /v1/runs/{runId}` | | `{ run, events }` (all stored events, in `seq` order; `run.verified` without `verification.proof`, #254) |
| `GET /v1/runs/{runId}/proof` | | `{ runId, proofs: [{ seq, model, level, proof }] }`: the proof behind the verified badge (#254), as the engine put it on each `run.verified` (§3), oldest first; a run paused for approval has one per part, and the last is the reply's. Owner only (`404 run_not_found` otherwise). `404 no_proof` when no part carries one: Incognito, failed verification, a step without evidence, a run still paused, or one from before 11 Nov (#256) **[tested: fake engine sending a 10,012-character quote]** |
| `POST /v1/runs/{runId}/proof/tee-explorer` | `{}` | `{ runId, reports: [{ attestation, kind, url, verified }] }` (#277): each Intel quote in the run's proofs, uploaded by the backend to Phala's TEE Attestation Explorer (its own `POST /api/upload`), so the FE opens `url` (`https://proof.t16z.com/reports/<checksum>`), a report already checked, instead of asking the owner to paste the quote (the Explorer has no prefill URL and no CORS). One upload per quote. Owner only (`404 run_not_found` otherwise), `404 no_proof`, `503 tee_explorer_unreachable` \| `tee_explorer_error` **[tested: fake Explorer; one real upload from a local run came back `verified: true`, 12 Nov]** |
| `GET /v1/minds/{mindId}/events?since=ISO&limit=2000` | | `{ events }` across runs since `since` (default 7 days), deltas left out: Mind Graph history mode (#17) |
| `GET /v1/minds/{mindId}/approvals` | | `{ approvals: [{ runId, threadId, toolCallId, tool, args, requestedAt }] }`: runs paused on `tool.approval_required` (#14) |
| `POST /v1/runs/{runId}/approve` · `/decline` | `{ toolCallId, reason?, timeZone? }` | SSE continuing the run's `seq`. `409 not_awaiting_approval` unless the run waits for that `toolCallId` in its current pause (an approval from an earlier pause of the same run, e.g. a split bill's first payment, no longer counts), or when it was just answered elsewhere: the backend moves the run from `awaiting_approval` to `running` in one update before resuming, so the app and Telegram (#208) can never resume it twice |
| `POST /v1/runs/{runId}/cancel` | `{}` | Stop a run that is still streaming (#121; chat, approve/decline and builder runs). The backend aborts its engine request; the open SSE stream ends with `run.finished` `{ status: "canceled" }` (builder: `workflow.finished`); then `200 { run }` with `status: "canceled"` (or `finished` if it ended first). `409 { error: "not_running", status }` for a run that is not streaming: finished, errored, canceled, or `awaiting_approval` (a paused run has no stream: **decline** it instead). Only runs this backend process is relaying can be canceled; after a backend restart none are. Payments: a payment the engine already sent stays sent; whether the engine stops its model call on the abort is the engine's side (#121) **[tested: backend tests with the fake engine]** |
| `GET /v1/minds/{mindId}/threads?limit=20` | | Chat threads (#54), newest first: `{ threads: [{ threadId, title, lastMessageAt, messageCount }] }`. `title` is the newest `thread.titled` title of the thread (§3, #86), else the first user message; either is cut to ~60 characters (ending with `…`). `null` for a thread from before the backend kept user messages and without a `thread.titled` event; Mastra keeps no titles. Builder runs have no thread **[tested]** |
| `GET /v1/minds/{mindId}/threads/{threadId}/messages?limit=50&before=ISO` | | `{ messages: [{ id, role: "user" \| "assistant", text, createdAt, runId }], nextBefore }`, oldest first. One user message per chat run and one assistant message per run that wrote text (a run resumed after approval adds to its reply). Pages hold whole runs, newest first: pass `nextBefore` (an opaque cursor, `<ISO time>~<runId>`) as `before` for older ones (`null` = no more); a plain ISO time also works as `before`. `404 thread_not_found` for another Mind's or an unknown thread, `400 invalid_before` **[tested]** |
| `PATCH /v1/minds/{mindId}/threads/{threadId}` | `{ title }` (1–60 characters after trimming; runs of whitespace become one space) | `200 { thread }` (the `GET …/threads` item). The owner's title wins over the first message and over any `thread.titled` title, now and later (#207). `400 invalid_title`, `404 thread_not_found` **[tested]** |
| `DELETE /v1/minds/{mindId}/threads/{threadId}` | | `204`, no undo (#207, Ancung's call, like ChatGPT, Claude and Gemini). The chat is gone for the owner at once: `GET …/threads`, `…/messages`, `GET …/runs`, `GET /v1/runs/{runId}`, rename, and chatting on with that `threadId` all act as if it never existed (`404 thread_not_found`). The engine is asked to forget it (§2) and asked again every hour until it does. Its runs and events are purged for good 30 days after the delete. Payments stay in `GET …/wallet/payments` (they have no link to runs). A Telegram chat on that thread starts a new thread with its next message. The Mind Graph's history (`GET …/events`) keeps the runs' graph events until the purge. `409 thread_busy` while a run of the thread is `running` or `awaiting_approval` (stop the reply or answer the approval first). `404 thread_not_found` **[tested, fake engine]** |

The backend stores every event before forwarding it and reads the engine stream to the end even if the browser disconnects: reload and fetch `GET /v1/runs/{runId}` to recover.

### Secrets (#18)

| Method and path | Body | Response |
|---|---|---|
| `GET /v1/secrets` | | `{ secrets: [{ name, allowedHosts, createdAt, updatedAt }] }` (never values) |
| `PUT /v1/secrets/{NAME}` | `{ value, allowedHosts: ["api.example.com"] }` | `{ secret }` (summary). `NAME` is `UPPER_SNAKE_CASE`; hosts are lowercase host names without scheme, port or path; value ≥ 4 characters |
| `DELETE /v1/secrets/{NAME}` | | `204` or `404` |

All of the user's secrets are sent to the engine for every chat, approval and builder run (account level, v1). Autopilot runs get none (§6 q4).

### App connections through Composio (#13)

The owner connects an app (`gmail`, `googlecalendar` (#57) or `googlemeet` (#97, needed for Meet links)) once per account; Composio stores and refreshes the OAuth tokens. The Composio user id is the backend user id, the same `userId` the engine already gets on every run, so the engine opens a Composio session for that user and its Gmail tools act on that user's account only. Tokens never reach the backend, the browser or the model.

| Route | Body | Answer |
|---|---|---|
| `GET /v1/connections` | | `{ connections: [{ toolkit: "gmail" \| "googlecalendar" \| "googlemeet" \| "googlesheets" \| "googledrive" \| "googledocs" \| "slack" \| "discord" \| "notion" \| "outlook" \| "hubspot" \| "zoom", status: "connected" \| "pending" \| "expired" \| "not_connected", since? }] }` (no Composio ids) **[tested]** |
| `POST /v1/connections/{toolkit}` | `{}` | `{ redirectUrl }`: a Composio Connect Link (`https://connect.composio.dev/…`). Open it in the browser; after sign-in Composio sends the owner to `{FE_ORIGIN}/connections?toolkit={toolkit}&status=success\|failed`, then the FE reads `GET /v1/connections` (the query string proves nothing). An unfinished attempt is replaced. `409 already_connected` **[tested; live against Composio, 5 Nov]** |
| `DELETE /v1/connections/{toolkit}` | | `204` (Composio deletes the connection and its tokens) or `404` **[tested]** |

Unknown toolkit → `404 unknown_toolkit`; Composio down → `503 composio_unreachable` (`reason`); refusing → `503 composio_error` (`composioStatus`); no `COMPOSIO_API_KEY` → `503 composio_not_configured`.

### Visual Builder and Autopilot (#20, #21)

Same paths and bodies as the engine (§2), under `/v1/minds/{mindId}/workflows…`, after the ownership check. The backend adds `userId`, the Mind config and secrets, so the browser sends only:

- `POST …/workflows/{workflowId}/runs`: `{ input?, timeZone? }` → SSE (stored like chat runs, `run.workflowId` set).
- `PUT …/workflows/{workflowId}/autopilot`: `{ input?, enabled? }` → engine answer as is (`200` or `409 cannot_autopilot`).

## 8. Contracts on Celo

Solidity, Foundry, OpenZeppelin 5.7 upgradeable (UUPS proxies), in `sc/` (see `sc/README.md`). The FE reads the addresses from `GET /v1/chain`.

| Contract | Celo Sepolia proxy (verified on Celoscan) | What the app calls |
|---|---|---|
| `MindRegistry` | [`0x56979C925faA2b84637f2991c31fD6B1b33624b0`](https://sepolia.celoscan.io/address/0x56979C925faA2b84637f2991c31fD6B1b33624b0#code) | Mind ↔ owner ↔ wallet ↔ skills, plus the Mind's ERC-8004 agent id and Self Agent ID; a priced skill is paid in an allowlisted stablecoin from the owner to the publisher on equip. No custody |
| `Credits` | [`0xf93eDd26E4F8065F3B1D99785b1DFcc82faa0810`](https://sepolia.celoscan.io/address/0xf93eDd26E4F8065F3B1D99785b1DFcc82faa0810#code) | Owner: `deposit(token, amount, account)`, `setDailyCap`, `withdraw(token, credits, to)` (works while paused). Biller: `charge(account, credits, ref)` / `chargeBatch`, `creditExternal` for x402 top-ups. A charge fails over the balance, over the account's daily cap ($20 default), over `maxChargePerCall` ($2), or on a reused `ref` |

Celo mainnet: not deployed.
