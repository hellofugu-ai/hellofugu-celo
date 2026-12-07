# CLAUDE.md — deploy/

Hosted demo: engine, backend, web app and landing page run natively in one Debian LXC with Postgres + pgvector, behind a Cloudflare Tunnel on another host. Full procedure in `README.md`. Root rules in `/CLAUDE.md` apply; **every deploy needs Axel's approval**.

**Update this file and `README.md` whenever what is shipped, a unit, a port, an env file or a check changes.**

## What a release ships

`git archive HEAD` of `engine/`, `apps/be/`, `apps/fe/`, `apps/landing/`, `deploy/`, **`chains/` and `sc/deployments/`** (the backend and engine read the chain config and our contract addresses at start), plus the locally built `.next` of the web app and landing. With `DEPLOY_API_ONLY=1` the web app and landing are left out (built, shipped and started nowhere). Never the working tree, so no `.env`.

## Checks before anything changes

- The right box: not a Proxmox node when `DEPLOY_CT` is empty, and `CHAIN=celo` or `CHAIN=celo-sepolia` in its `be.env`.
- The box's files must match git at its revision (no hand edits).
- No destructive migration: `destructive-sql.sh` flags `drop`, `delete`, `truncate`, `alter … type`. Write migrations that only add (new tables, new columns with defaults). `bash test-destructive-sql.sh` must pass for every migration in the repo.
- Health after the swap, else automatic rollback (exit 4).

## Env on the box

`/etc/hellofugu/{db,engine,be}.env` with the names from each folder's `.env.example`. For Celo add to `be.env` and `engine.env`: `CHAIN`, `ATTRIBUTION_TAG`, optional `RPC_URL`; `be.env` also `BILLER_PRIVATE_KEY` (holds `BILLER_ROLE` on Credits), `X402_API_KEY`/`X402_PAY_TO` if the x402 seller is on. Mainnet needs `ATTRIBUTION_TAG` or the backend refuses to start.

## Status

The Celo server runs the engine, backend and Postgres since 4 Dec (`DEPLOY_API_ONLY=1`; Ubuntu 24.04 VPS behind NAT, see `README.md`, "Plain VPS (Celo build)", including what was checked there). The API is `https://api-fugu.jameshub.fun`, through a named Cloudflare Tunnel on the same server (not a quick tunnel: no SSE). The web app, landing, status and trust pages are on Vercel since 7 Dec (`hellofugu-app`, `hellofugu-landing`, `hellofugu-status`, `hellofugu-trust` `.vercel.app`, deployed with the Vercel CLI from each app folder; the web app with `HELLOFUGU_API_URL=https://api-fugu.jameshub.fun`, status with `STATUS_API_URL=https://api-fugu.jameshub.fun/v1/status`, the full URL); `be.env` needs `FE_ORIGIN=https://hellofugu-app.vercel.app`. The Celo build gets **its own server and domain names**; the box and the `hellofugu.xyz` names in `README.md` belong to the BNB entry until its results are out. `deploy.sh` therefore has no default API origin: `DEPLOY_FE_API_URL` and `DEPLOY_APP_URL` (the landing page's link to the web app) are required unless `DEPLOY_API_ONLY=1`, and every `hellofugu.xyz` name is refused; `autodeploy.sh` needs `AUTODEPLOY_HEALTH_URL`. `deploy.sh` and `autodeploy.sh` run over SSH on `DEPLOY_HOST` itself, or through `pct exec` when `DEPLOY_CT` is set. `autodeploy.env.example` names no host on purpose. A VPS needs its own firewall, and any proxy on the same server must keep both layers of `cloudflared.example.yml` (no API path with "internal", and never a loopback origin): `README.md`, "Plain VPS (Celo build)".
