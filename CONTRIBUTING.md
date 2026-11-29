# Contributing to HelloFugu

Team: Axel (product, contracts, backend), Ancung (web app), Nabil (brand, landing, characters, demo video), James (devops, backend, server). Deadline: **Mon 7 Dec 2026, 09:00 GMT** (Loops House "Agents Open for Business", scored on Celo mainnet).

Read the root `CLAUDE.md` first, then the `CLAUDE.md` of every folder you change. They apply to people and agents alike.

## How we work

1. **One issue, one branch, one pull request.** Branch from an up-to-date `main`: `feat/fe-chat-polish`, `fix/be-settlement`, `chore/deploy-vps`.
2. **Never push to `main`.** GitHub cannot enforce this on our plan, so it is on all of us. Open a PR; Axel reviews and merges. Deploys, mainnet transactions and the Loops submission also wait for Axel, every time.
3. **Small commits**, one step each, conventional prefix with a scope: `feat(fe): …`, `fix(be): …`, `chore(deploy): …`, `docs(design): …`. The body says why and which tests ran.
4. **Commit with explicit paths** (`git commit -m "…" -- <paths>`) if an agent shares your checkout.
5. **English** in code, comments, docs, commits and PRs.
6. **Update the folder's `CLAUDE.md`** in the same PR when you change how that folder works.

## Before you open a PR

Run what applies to the folders you touched (Bun everywhere; backend and engine run on Node ≥ 24.22.1):

| Folder | Checks |
|---|---|
| `apps/fe` | `bun run typecheck && bun run lint && bun run test` |
| `apps/be` | `bun run typecheck && bun run test` (needs Postgres: `docker compose -p hellofugu up -d postgres`), plus `bun run load` when you change a hot path |
| `engine` | `bun run typecheck && bun run test` |
| `apps/landing` | `bun run typecheck && bun run build` |
| `sc` | `forge build --sizes && forge test` |
| `deploy` | `bash deploy/test-destructive-sql.sh` |

Then check, from the repo root:

```sh
git diff --cached --name-only | grep -E '(^|/)\.env($|\.)' | grep -v example   # must print nothing
git grep -il "hello""near"                                                      # must print nothing
```

Write in the PR what ran and what you could not run, with the reason.

## Secrets

- Secrets live only in `.env` files (gitignored). Each folder has a `.env.example` with names only.
- Never paste a key into an issue, a PR, a commit, Discord or a screenshot. Axel shares keys one to one; keys for the server are generated on the server and stay there.
- The attribution tag `celo_3c136e002892` is public and may appear anywhere.

## Things that are easy to break

- **Domains.** `hellofugu.xyz` and its `app.`, `api.` and `agents.` names belong to the BNB hackathon entry (another repo) until its results are out. The Celo build must not deploy there or point at them.
- **The earlier codebase's name** (the word "hello" joined to "near") must not appear anywhere, including file names, images and video.
- **Mainnet**: every transaction the product sends carries the ERC-8021 tag. Untagged ones can never be credited.
- **Migrations only add** (new tables, new columns with defaults). The deploy refuses `drop`, `delete`, `truncate` and `alter … type`.
- **Design rules** in `design/CLAUDE.md`: no gradients on UI elements, one accent (lime), mono font only for wallet addresses, light and dark mode.
