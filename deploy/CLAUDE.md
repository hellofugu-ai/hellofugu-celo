# CLAUDE.md — deploy/

Hosted demo: engine, backend, web app and landing page run natively in one Debian LXC with Postgres + pgvector, behind a Cloudflare Tunnel on another host. Full procedure in `README.md`. Root rules in `/CLAUDE.md` apply; **every deploy needs Axel's approval**.

**Update this file and `README.md` whenever what is shipped, a unit, a port, an env file or a check changes.**

## What a release ships

`git archive HEAD` of `engine/`, `apps/be/`, `apps/fe/`, `apps/landing/`, `deploy/`, **`chains/` and `sc/deployments/`** (the backend and engine read the chain config and our contract addresses at start), plus the locally built `.next` of the web app and landing. Never the working tree, so no `.env`.

## Checks before anything changes

- The box's files must match git at its revision (no hand edits).
- No destructive migration: `destructive-sql.sh` flags `drop`, `delete`, `truncate`, `alter … type`. Write migrations that only add (new tables, new columns with defaults). `bash test-destructive-sql.sh` must pass for every migration in the repo.
- Health after the swap, else automatic rollback (exit 4).

## Env on the box

`/etc/hellofugu/{db,engine,be}.env` with the names from each folder's `.env.example`. For Celo add to `be.env` and `engine.env`: `CHAIN`, `ATTRIBUTION_TAG`, optional `RPC_URL`; `be.env` also `BILLER_PRIVATE_KEY` (holds `BILLER_ROLE` on Credits), `X402_API_KEY`/`X402_PAY_TO` if the x402 seller is on. Mainnet needs `ATTRIBUTION_TAG` or the backend refuses to start.

## Status

Not deployed for the Celo version yet.
