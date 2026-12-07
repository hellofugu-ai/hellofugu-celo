# CLAUDE.md — HelloFugu (repo root)

Guidance for AI coding agents (Claude Code, Codex, Cursor, …) working in this repo. People: start with `CONTRIBUTING.md` (team, branch and PR flow, checks before a PR). **Every folder has its own `CLAUDE.md`; read the one for the folder you are changing before you start.**

## Keep these files current (required)

**Every folder listed under Layout has a `CLAUDE.md`, and it must describe the folder as it is.** When you change how a folder works (setup, commands, structure, env vars, contracts, routes, conventions, a decision), update that folder's `CLAUDE.md` in the same commit or PR. Update this root file when the change affects the whole repo. A change that leaves a `CLAUDE.md` stale is not done. A new top-level folder gets its own `CLAUDE.md` when it is created.

## What this is

HelloFugu is an AI agent ("Mind") platform built for Loops House **Agents Open for Business** (Celo; submissions close **Mon 7 Dec 2026, 09:00 GMT**; scored on Celo mainnet). A Mind has a persona, memory and skills; its model runs on **NEAR AI Cloud private TEE** models (every reply verifiable). Money is on **Celo**:

- **Sign in** with an EVM wallet (SIWE).
- **Pay as you go** (the OpenRouter model): owners top up prepaid credits with USD₮/USDC in the `Credits` contract; each reply is charged on chain at NEAR AI's per-model token price plus a markup (`apps/be/src/credits.ts`).
- **Mind wallet** = the owner's **Altana** smart agentic wallet (non-custodial, the owner's passkey is the admin); the Mind acts through a session key with on-chain daily spend caps, a contract allowlist and an expiry, revocable in one transaction.
- **Identity per Mind**: ERC-8004 agent id (held by that wallet) and Self Agent ID (linked to the owner's passport proof, held by the owner).
- **Agent tools**: stablecoin payments, Textile FX (USD₮ ↔ cNGN/IDRX/wFIAT), LI.FI bridge, the buy agent marketplace (x402), credit top-ups. Every money move waits for the owner's approval.
- **Attribution**: every transaction the product sends carries the hackathon's ERC-8021 tag `celo_3c136e002892` (public; also in `.env` as `ATTRIBUTION_TAG` / `ATTRIBUTION_DATA_SUFFIX`).

Tracks targeted: Stablecoin Corridors (Textile FX), Altana Smart Agentic Wallets, Self Agent ID (a project can win in up to two). The hackathon skill is installed per developer with `npx loopshouse add agents-open-for-business`; the Loops CLI is `loops` (`loops project get --event agents-open-for-business`).

## Layout

| Folder | What |
|---|---|
| `chains/` | **One per-network config** (`chains.json`: RPC, explorer, stablecoins, Altana, ERC-8004, Self, x402, Textile, bridge, marketplace) and our ABIs. Multichain = add an entry. |
| `sc/` | Solidity contracts (Foundry, OpenZeppelin 5.7 upgradeable, UUPS): `MindRegistry`, `Credits`. Deploy records in `sc/deployments/`. |
| `engine/` | AI engine: Mastra + NEAR AI Cloud; Celo tools in `src/celo.ts`. |
| `apps/be` | Backend API: Postgres + pgvector, SIWE, runs/SSE, credits billing, Altana wallet sessions, x402/Textile/LI.FI routes, identities, Composio, AgentMail, Telegram. |
| `apps/fe` | Web app: Next.js, wagmi + viem, Altana passkey wallet, Credits and Wallet screens. |
| `apps/landing` | Landing page. |
| `apps/status` | Status page (reads `GET /v1/status`). |
| `apps/trust` | Trust Center: each safety claim linked to its proof. |
| `apps/docs` | Mintlify docs site. |
| `docs/` | Shared technical docs: `api-contract.md`, `openapi.json`, `security/`. |
| `design/` | Design tokens, screens, Mind characters. |
| `deploy/` | Hosted demo scripts and systemd units. |

## Deployed (Celo Sepolia, 11142220; source verified on Celoscan)

| Contract | Proxy | Notes |
|---|---|---|
| MindRegistry v0.1.0 | `0x56979C925faA2b84637f2991c31fD6B1b33624b0` | |
| Credits v0.1.0 | `0xf93eDd26E4F8065F3B1D99785b1DFcc82faa0810` | billers `0x5fe6Bac0232EC3307F0EE5876840e81334039bd2` (local dev) and `0x71Ba1dDae739e26655C667CAB034aaa71448fD25` (James's VPS, granted 4 Dec), tokens USD₮ + USDC, $20/day default cap, $2 max per charge |

Admin/deployer `0x56A2950ddE6B1040d1DCC4b4C4Fc314Bd56eFB0E` (key only in `sc/.env`).

## Deployed (Celo mainnet, 42220, 7 Dec 2026)

| Contract | Proxy | Notes |
|---|---|---|
| MindRegistry v0.1.0 | `0x76D244A28a99c835E36FAA578d2a07722E357D41` | impl `0xbe4dd1f7B26CD1c42cCE5D19E66250b662Aa5d29` |
| Credits v0.1.0 | `0x0Da7dBe928a9eb7b4d2D3652949FFD495B9A9c49` | impl `0xE9aFfC39B9FDc19aDA63C7D85Ed549500dA3568E` (source verified); biller `0x71Ba1dDae739e26655C667CAB034aaa71448fD25` (the hosted backend), tokens USD₮ + USDC, $20/day default cap, $2 max per charge |

Same admin. `CHAIN=celo` reads `sc/deployments/42220.json`. Both implementations show verified source on Celoscan (checked 7 Dec 2026). Details in `sc/README.md` and `sc/deployments/11142220.json`.

Proven live on Celo Sepolia (29 Nov 2026): a reply from `z-ai/glm-5.3-flash` (TEE verified) charged on chain (tx `0x0abb9778…142c`, tagged); an Altana session granted, a credits top-up sent by the agent through it (tx `0x62db89ce…b75b`, tagged `altana,hellofugu,celo_3c136e002892`), a transfer over its cap refused; an x402 purchase from the buy marketplace paid from the Altana wallet (settlement `0xd3cd6dc3…a7e6`). Scripts: `apps/be/scripts/e2e-credits.ts`, `apps/be/spikes/02-altana/`.

## Stack decisions

- Network: Celo Sepolia for testing, Celo mainnet for the hackathon score. All chain data comes from `chains/chains.json`; `CHAIN` selects it (`celo-sepolia` default).
- Contracts: always upgradeable (UUPS, ERC-7201 storage), deployed and upgraded only through the OpenZeppelin Upgrades scripts, always verified.
- LLM: NEAR AI Cloud through Mastra (`@ai-sdk/openai-compatible` + `includeUsage: true`); only verifiable models get the TEE badge (`engine/CLAUDE.md`).
- Wallets: owner signs in with any injected EVM wallet; the Mind's wallet is Altana (`@altananetwork/sdk` 1.2.0). Session relay fees are paid in a dollar stablecoin (`feeToken`). x402 payments are signed in the seller's protocol version (buy's gateway accepts v1 from Altana, not v2).
- Packages pinned; do not upgrade during the hackathon, except security fixes Axel approves (Next 16.4.4 -> 16.4.6, 3 Dec 2026).

## Package manager

**Bun** for every JS/TS folder (`bun install`, `bun run <script>`, `bun.lock` committed, no `package-lock.json`). The engine and backend run on Node ≥ 24.22.1 (`node --import tsx`).

## Local run

```sh
docker compose -p hellofugu up -d postgres     # pgvector on :55432
(cd engine && bun run dev)                      # :4100
(cd apps/be && bun run dev)                     # :4000, migrations at start
(cd apps/fe && bun run dev)                     # :3000
```
Keep services light (OrbStack on macOS): run tests sequentially, keep load tests short, `docker compose stop` when done.

## Rules (non-negotiable)

1. **Use data, not assumptions.** "Safe", "done", "X causes Y" need evidence seen in this session (tests, logs, receipts, diffs); otherwise write "not proven yet". Read websites properly (`curl -s "https://r.jina.ai/<url>"`, `llms.txt`, a browser), never conclude a page is empty from one fetch.
2. **Integration and load tests locally before every push/merge**, reported. Tests that cannot run are reported as not run, with the reason.
3. **No push to `main`, merge, PR, deploy, mainnet transaction or submission without Axel's approval, every time.** Approval for one action does not cover the next. Testnet deploys of contracts also need his go-ahead.
4. **Secrets only in `.env`** (gitignored; each folder has `.env.example` with names only). Never print, log, commit or paste keys. The attribution tag is public and may appear in code and docs.
5. **Every mainnet transaction the product sends carries the ERC-8021 tag** (`walletFor` in `apps/be/src/chain.ts`, `appCode` for Altana, `dataSuffix` in the FE). Untagged mainnet transactions can never be credited.
6. **Never write the earlier codebase's name** (the word "hello" joined to "near") anywhere: code, docs, commits. This project started from it; it is HelloFugu now. Checks that look for it build it from parts.
7. Everything written to GitHub and the repo (code, comments, docs, commits) is in **English**.

## Commits

- **Small commits, one logical step each**, so humans and agents can follow, review or revert one step at a time. Each commit should build and pass its tests.
- Conventional prefixes with a scope: `feat(be): …`, `fix(engine): …`, `test(fe): …`, `docs(sc): …`, `chore(chains): …`. The body says why, and which tests ran with their results.
- Several agents may share one checkout: commit with explicit paths (`git commit -m "…" -- <paths>`), never a bare `git commit` that sweeps someone else's staged files.

## Hackathon submission (re-read the skill before submitting)

- Required on the Loops entry: agent wallet, ERC-8004 agent id (registered from the agent wallet on mainnet `0x8004A169FB4a3325136EB29fA0ceB6D2e539a432`), attribution tag, payout wallet, named user, team contacts, X handles; Self Agent ID and x402 PayTo recommended.
- The root `README.md` must let a judge reproduce the core flow ("do X, see Y"), with no marketing.
- A human builds and approves the submission payload (`loops project create/update` without `--confirm` first); agents never invent names, accounts or emails.
