# CLAUDE.md — HelloFugu (repo root)

Guidance for AI coding agents (Claude Code, Codex, Cursor, …) working in this repo. Each folder has its own `CLAUDE.md` with folder-specific rules; read the one for the folder you are changing before you start.

## Keep these files current

**When you change how a folder works (setup, commands, structure, env vars, conventions, a decision), update that folder's `CLAUDE.md` in the same PR.** Update this root file when the change affects the whole repo. A PR that changes behaviour but leaves the relevant `CLAUDE.md` stale is not done.

## Required skills (check first, every session)

Before writing code or answering NEAR/Mastra questions, check that these skills are available to you:

- the 8 NEAR skills from `near/agent-skills`: `near-ai-cloud`, `near-api-js`, `near-kit`, `near-dapp`, `near-intents`, `near-smart-contracts`, `near-contract-audit`, `near-cli-rs`;
- `near-intents-agent-api` (Claude Code plugin from `NEAR-Intents-Agent-API/skills`);
- `mastra` (from `mastra-ai/skills`).

If any are missing, **stop and tell the user to install them before continuing**, pointing to issue #23 with these commands:

```sh
npx skills add near/agent-skills -g -a claude-code -s '*' -y
npx skills add mastra-ai/skills -g -a claude-code -s mastra -y
```
```text
/plugin marketplace add NEAR-Intents-Agent-API/skills
/plugin install near-intents-agent-api@near-intents-agent-api
```

`.claude/settings.json` already registers the NEAR Intents marketplace and enables the plugin for anyone who trusts this folder, so in Claude Code the plugin may only need `/reload-plugins`. The `npx skills` commands are still required.

When they are installed, use the relevant skill for every NEAR or Mastra task instead of relying on memory.

## What this is

HelloFugu is an AI agent persona platform on NEAR, built for NEAR HACKATHON (1–14 Nov 2026, deadline 14 Nov 23:59 UTC). Users pick a "Mind" template (General Assistant, Payments Mind, Email Manager), and each Mind has a persona, memory, equippable skills, and a NEAR wallet whose spending limits are enforced outside the AI's reach.

- Research and decisions: issues #3 (plan) and #4 (decisions). `research.md` is the team's internal draft (Indonesian): gitignored, kept locally, never committed.
- Language: everything written to GitHub and to the repo (code, comments, docs, issues, PRs, commits) is in **English**. `research.md` (local only) stays in Indonesian.

## Layout

| Folder | What | Owner |
|---|---|---|
| `apps/fe` | Web app (Next.js App Router, NEAR Connect) | Ancung |
| `apps/landing` | Landing page | Nabil |
| `apps/status` | Status page, status.hellofugu.xyz (Vercel): whether HelloFugu and the services it runs on answer, read from the backend's `GET /v1/status` | Axel |
| `apps/be` | Backend API, Postgres + pgvector, NEP-413 login, OutLayer + Composio | James |
| `engine` | AI engine (Mastra + NEAR AI Cloud) | Axel |
| `sc` | Mind registry contract (Rust `near-sdk`) | Axel |
| `apps/docs` | Docs site, docs.hellofugu.xyz: a Mintlify project deployed from `main` (Endpoints tab from `docs/openapi.json`; llms.txt, Markdown, skill.md and MCP from Mintlify) | Axel |
| `apps/trust` | Trust Center, trust.hellofugu.xyz (Vercel): what protects users' data and funds, each claim linked to its proof | Axel |
| `docs` | Shared technical docs, incl. `api-contract.md`, and `security/` (threat model, Sigma rules, Nuclei templates and the 14 Nov attack test; see its README before running anything against the hosted demo) | James + Axel |
| `design` | Design tokens, screens, Mind characters (`hellofugu.pen`, pen.dev) | Nabil |
| `deploy` | Hosted demo: systemd units + `deploy.sh` for one Proxmox LXC, and the automatic deploy after a merge (`deploy/autodeploy/`) (#22) | James |

## Decided stack (see #4)

- Network: **testnet only**. NEAR Intents / 1Click has no testnet and was down on 2 Nov; do not build core features on it.
- Wallet: **OutLayer** on testnet (per-skill sub-wallets, per-transaction policy, multisig, freeze). Policy is **stored on-chain and enforced in a TEE before signing**; never claim "rejected on-chain" or show a tx link for a rejected transfer.
- User/owner wallet: **Meteor Wallet** (testnet) is the team's primary wallet. Every flow is tested with it and it is shown first in NEAR Connect; other NEAR Connect wallets stay available. Meteor signs login (NEP-413), policy changes, approvals and freeze; OutLayer is the Mind's own wallet.
- LLM: NEAR AI Cloud through Mastra; tool calling is proven (#5). Build chat models with `@ai-sdk/openai-compatible` + `includeUsage: true` so streaming reports token usage (details in `engine/CLAUDE.md`). Only verifiable (Confidential / 3P TEE) models get a badge, at the level the NEAR AI SDK proves: `model_tee` or `gateway_tee` (streaming); Incognito models never (#19).

## Package manager

**Bun** for every JS/TS folder (`bun install`, `bun run <script>`, `bun.lock` committed, no `package-lock.json`). Runtimes are chosen per folder: the engine runs on Node (see `engine/CLAUDE.md`). Global setup commands such as `npx skills add …` stay as written.

## CI (GitHub Actions)

Each folder has its own workflow in `.github/workflows/`. It runs on pull requests that touch that folder and on pushes to `main`. None of them need secrets.

| Workflow | Folder | Runs |
|---|---|---|
| `be` | `apps/be` | typecheck, unit + integration tests against Postgres + pgvector (fake engine) |
| `engine` | `engine` | typecheck, `test:unit` (the NEAR AI integration tests stay local) |
| `fe` | `apps/fe` | lint, typecheck, `next build` |
| `sc` | `sc` | unit tests, sandbox tests (incl. upgrades from the fixtures), clippy |
| `landing` | `apps/landing` | typecheck, `next build` |
| `docs` | `apps/docs` (and `docs/openapi.json`) | Mintlify `validate`, `broken-links --check-anchors` |
| `trust` | `apps/trust` | typecheck, unit tests, `next build` |
| `status` | `apps/status` | typecheck, unit tests, `next build` |

CI does not replace the local integration and load tests required by the rules below. Nothing deploys from CI itself. A merged `main` is deployed to the hosted demo after its CI passes, by a poller on James's always-on LAN machine that comments the result on the merged PR (rule 3, `deploy/README.md`).

## Local machines

The team uses macOS with **OrbStack** as the Docker runtime. Keep local services light: `docker-compose.yml` caps Postgres at 1 CPU / 512 MB, run tests sequentially, keep load tests short, and `docker compose stop` when you are done.

## Deployed on testnet

| What | Account | Env |
|---|---|---|
| Mind registry contract (`sc/`), v0.3.0 | `hellofugu-registry.testnet` | `REGISTRY_CONTRACT_ID`, `NEAR_NETWORK=testnet` |
| Swarm auction contract (`sc/swarm`), v0.1.0, source verified | `auction.hellofugu-swarm.testnet`; agents are sub-accounts of `hellofugu-swarm.testnet` (`coordinator`, `buyer-1..3`, `seller-1..2`), keys in Axel's keychain | none (no app reads it yet) |
| Demo Mind wallet (OutLayer, policy v2), owner `lin1er.testnet` | `83e05486fc84f7150a70fe44bdfc0692c19182cdd72af7721c9a8a2a511e98bd`; sub-wallet `skill-payments` `bcd8cdbd8b4038c12ab9076188d01f9e5238ff397c3c6097cec1488c6b16588b`. Replaced `0fdc9294…` on 8 Nov (its key was exposed; #70) | `OUTLAYER_API_KEY`, `OUTLAYER_SUB_SKILL_PAYMENTS` (James's `apps/be/.env`, never committed); hosted demo: `DEMO_OUTLAYER_API_KEY` |
| Try-out email inbox (AgentMail, Free plan, lexirieru's organization; not on chain) (#96) | `hellofugu-demo@agentmail.to` (AgentMail `client_id` `hellofugu-demo`), created 9 Nov | `AGENTMAIL_API_KEY` (Axel's local `apps/be/.env`, never committed), `DEMO_AGENTMAIL_INBOX`; not on the hosted demo yet |

Keep this table and each folder's `.env.example` in sync when something is (re)deployed.

## Rules (non-negotiable)

1. **Use data, not assumptions.** Claims like "safe", "done", or "X causes Y" must be backed by something seen in this session (test output, logs, responses, diffs). Otherwise write "not proven yet". Do not act on an unproven cause.
2. **Integration + load tests locally before every push/merge**, reported in the PR. Tests that cannot run are reported as not run, with the reason.
3. **No push to `main`, merge, PR, or submission without Axel's approval — every time.** Approval for one action does not cover the next. **Approving a merge to `main` also approves deploying that `main` to the hosted testnet demo** (decided 9 Nov, #22): it deploys after the merge without asking again (see `deploy/README.md`). Still a separate approval each time: deploying anything other than `main`, changing `be.env` or other secrets on the box, a manual rollback, redeploying a contract, and anything on mainnet.
4. **Secrets only in `.env`** (gitignored). Each folder has a `.env.example` with names only. Never paste secrets into code, issues, PRs, logs, or prompts.
5. **Verify NEAR facts before relying on them.** Use the official NEAR agent skills (`npx skills add near/agent-skills`) and live docs (docs.near.org, docs.near.ai, docs.near-intents.org). If a skill and the live docs disagree, follow the docs. Pin package versions; do not upgrade during the hackathon.
6. **Read websites properly.** Do not conclude a site is empty from a plain fetch (many are JS-rendered); use `curl -s "https://r.jina.ai/<url>"`, the site's `llms.txt`/`.md` pages, or a browser.

## Commits

- **Small commits, one logical step each** (e.g. refactor, then feature, then tests, then docs), so humans and AI agents can follow the history and review or revert one step at a time. Each commit must build and pass its tests.
- Conventional prefixes: `feat`, `fix`, `refactor`, `test`, `docs`, `chore`, with a scope (`feat(engine): …`, `test(sc): …`).
- The body says why, and which tests ran with their results.

## Hackathon submission rules (summary; re-read https://nearhackathon.com/HACKATHON.md before submitting)

- Repo must be public before 14 Nov 23:59 UTC. One submission per project, not editable.
- X post tags **@NEARProtocol** and **#NEARHackathon**; a video is required if the demo only runs locally.
- The root `README.md` must be machine-readable for AI judges: what it is, the problem, and "do X, see Y" steps. No marketing.
- A human builds and approves the submission payload; agents never invent names, accounts, or emails.
