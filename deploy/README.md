# deploy

> **Celo build:** everything below describes the box and the `hellofugu.xyz` names of the BNB entry (another repo), kept as the reference procedure. The Celo build gets its own server and names (James and Axel); never deploy it to that box or point it at those names. What differs on a plain VPS is in "Plain VPS (Celo build)" below.

Hosted demo (#22): the engine, the backend, the web app and the landing page run natively (no Docker) in one Debian 13 LXC on a Proxmox node, with Postgres 17 + pgvector in the same container. Public HTTPS comes from a Cloudflare Tunnel that runs elsewhere and points at the container's LAN address; nothing in the container listens publicly.

| Service | Port (container only) | Unit |
|---|---|---|
| engine | 4100 | `hellofugu-engine.service` |
| backend | 4000 | `hellofugu-be.service` (applies migrations at start) |
| web app (`apps/fe`, `next start`) | 3000 | `hellofugu-fe.service` (#125); public at `https://app.hellofugu.xyz` |
| landing page (`apps/landing`, `next start`) | 3100 | `hellofugu-landing.service` (#266); public at `https://hellofugu.xyz` once the apex points at it (step 8) |
| Postgres 17 + pgvector 0.8 | 5432 (loopback) | `postgresql` |

## One-time container setup (done 5 Nov for the team's container)

1. Debian 13 LXC, unprivileged, 2 cores, 2 GB RAM, 16 GB disk, no nesting (no Docker needed).
2. `apt-get install curl ca-certificates git unzip xz-utils postgresql postgresql-17-pgvector`.
3. Node **24.22.1** in `/opt/node` (symlinks in `/usr/local/bin`) and Bun **1.3.9** in `/usr/local/bin`, the versions the repo pins.
4. User `hellofugu`; role and database `hellofugu` with `create extension vector`.
5. Proxmox firewall on the container (`firewall=1` on `net0`, `policy_in: DROP`): in only the backend port 4000, the web app port 3000 and the landing port 3100 (#266) from the tunnel host, SSH from the LAN, and ICMP. The engine (4100) listens on all interfaces, so the firewall is what keeps it private; Postgres listens on loopback only. Checked 5 Nov: 4100 blocked from the LAN, reachable inside the container.
   **Keep `cloudflared` off this container.** The backend's `/internal/*` routes answer only on loopback (#52); that is safe only while the tunnel connects from another host. Run inside the container, tunnel requests would come from 127.0.0.1 and pass that check (the engine key would be the only one left).
6. IPv6 off in the container (`/etc/sysctl.d/90-hellofugu-no-ipv6.conf`: `net.ipv6.conf.all.disable_ipv6 = 1`, same for `default`). The LAN hands out an IPv6 route that does not reach the internet, and `bun install` waits on IPv6 without falling back (the first deploy hung on it, 5 Nov).
7. `/etc/hellofugu/` (root, `700`) holds `db.env`, `engine.env`, `be.env` (`600`), with the names from `engine/.env.example` and `apps/be/.env.example`. Keys are generated in the container and never leave it; `ENGINE_API_KEY` is the same in both files. `be.env` sets `COOKIE_SECURE=true` (HTTPS through the tunnel), `AUTH_RECIPIENT` explicitly (the FE must sign for the same value) and `FE_ORIGIN` to the FE's public origin first; more origins can follow, comma-separated (e.g. `http://localhost:3000` for local FE work against this API).
8. Public names (#125): `app.hellofugu.xyz` (web app, port 3000) and `api.hellofugu.xyz` (backend, port 4000), each an ingress rule on the tunnel host plus a proxied CNAME to the tunnel in the `hellofugu.xyz` Cloudflare zone. The apex `hellofugu.xyz` serves the landing page (`apps/landing`, port 3100) since 12 Nov: its ingress rule points at 3100 and the firewall lets the tunnel host in on 3100 (#266). The web app no longer redirects the apex (#272). Rollback: point the apex rule back at 3000 and restart `cloudflared`; the web app then answers it directly, without a redirect. No `www`. The first names (`hellofugu.jameshub.fun`, `api-hellofugu.jameshub.fun`) still route to the same ports; the web app redirects `hellofugu.jameshub.fun` to `https://app.hellofugu.xyz` (`apps/fe/next.config.js`), because its build calls `api.hellofugu.xyz` and the session cookie only reaches the API from the same site. `be.env` lists `https://app.hellofugu.xyz` first in `FE_ORIGIN` (sign-in and the Composio return go there). Nothing in `/etc/hellofugu/` is needed for it: its only setting, `NEXT_PUBLIC_API_URL`, is public and is built in.

## Plain VPS (Celo build)

Prepared on 1 Dec, live since 4 Dec (API only, `d994f12`): Ubuntu 24.04 (KVM, 2 vCPU, 4 GB RAM, 60 GB disk, no swap), behind the provider's NAT. Only an SSH port is forwarded to it, so HTTPS goes through a Cloudflare Tunnel, not Caddy; the tunnel's port (TCP 7844) is open outbound. James has the address. Installed: Postgres 17 + pgvector 0.8 from the PostgreSQL apt repository (Ubuntu ships 16), loopback only; Node 24.22.1 and Bun 1.3.9, checksums verified; user, role and database `hellofugu`; `ufw` lets in SSH only (IPv4 and IPv6). After a reboot the firewall and Postgres came back by themselves.

The API is public at `https://api-fugu.jameshub.fun` (a named tunnel, below). The web app and landing page are not on this server (Vercel, below).

Steps 3, 4 and 7 above apply, except `AUTH_RECIPIENT`, which this build does not read. Other differences:

- **Firewall before the first start.** The backend, engine, web app and landing page listen on every interface (4000, 4100, 3000, 3100). Drop all incoming traffic except SSH and, with Caddy, 80/443, on IPv4 **and** IPv6. Check from another machine that 3000, 3100, 4000, 4100 and 5432 are closed.
- **SSH keys only** (`PasswordAuthentication no`, `PermitRootLogin prohibit-password`) and automatic security updates. Both are on since 4 Dec. The provider's image turns passwords on in `/etc/ssh/sshd_config.d/00-vpsmurah.conf`; sshd keeps the first value it reads, so `00-hellofugu-keys-only.conf` turns them off by sorting first. Check with `sshd -T | grep -i passwordauthentication`, and from another machine that a password login gets `Permission denied (publickey)`.
- **Write only the env values you set.** An empty `AUTH_DOMAIN=` or `COMPOSIO_URL=` copied from `.env.example` replaces the default with an empty string and breaks sign-in or Composio.
- **Keys from people** are typed on the box with `fugu-set-key NAME` (`/usr/local/sbin`, hidden input): it saves the value to the env files that use it. Restart the engine and the backend afterwards if they are running.
- **If the web app calls the API directly** (`NEXT_PUBLIC_API_URL` set, not the Vercel setup above), **both names must be on the same site** (e.g. `app.example.com` and `api.example.com`): the session cookie is `SameSite=Lax`.
- **`cloudflared` on the same server:** requests proxied to `127.0.0.1` pass the backend's `/internal/*` loopback check (step 5). Start from `deploy/cloudflared.example.yml` and keep both of its layers: it refuses every API path that contains "internal", and it points at the server's own address, never loopback. A rule on `^/internal` alone is not enough: the backend normalises paths, so `/x/../internal/…` and `//x/internal/…` pass that rule and still reach `/internal/…`. Checked 1 Dec without a live tunnel: `cloudflared tunnel ingress rule` sends every variant tried to 404, and the real backend answers these two and the plain path with `404` on the server's address (`401` from the engine-key check on loopback). Checked again 4 Dec with the tunnel and the backend live: `404` from the internet for the plain path, `/x/../internal/…`, `//x/internal/…`, `/x/%2e%2e/internal/…` and `/Internal/…`, and `404` on the server's address. After any change to the tunnel or the proxy, check all three: `curl -s -o /dev/null --path-as-is -w '%{http_code}' https://<api>/internal/v1/wallet/balance`, and the same with `/x/../internal/…` and `//x/internal/…`. Each must print `404`. These checks cover the two layers together, so also check the second one on the server: `curl` the same paths on `http://<server-ip>:4000`. On any `401`, take the API offline until it is fixed. Any other proxy needs both layers too.
- **Web app and landing on Vercel for now** (Axel, 1 Dec). The server runs only the engine, the backend and Postgres: deploy with `DEPLOY_API_ONLY=1`. On Vercel:
  - `apps/fe`: set `HELLOFUGU_API_URL=https://<api>` and leave `NEXT_PUBLIC_API_URL` unset, so the browser calls `/api/v1` on the app's own origin and Vercel forwards it. The session cookie is then first-party, so the app and the API do not need to share a site. It is read at build time: redeploy when it changes.
  - `apps/landing`: set `NEXT_PUBLIC_APP_URL=<web app URL>`.
  - `be.env`: `FE_ORIGIN=<web app URL>` first, `COOKIE_SECURE=true`, `TELEGRAM_WEBHOOK_BASE=https://<api>`.
  - `FE_PROXY_SECRET`: one random value (`openssl rand -hex 32`) in both `be.env` and Vercel's `apps/fe` env (server-only, no `NEXT_PUBLIC_`). The web app's `proxy.ts` then sends each visitor's IP, so per-IP limits (60 sign-in challenges per hour, runs) count each visitor instead of Vercel's address.
  - In `cloudflared.example.yml`, leave out the `<app-host>` and `<landing-host>` rules.
  - Not tested yet: a long chat stream through Vercel's proxy (through the tunnel alone it streams, below). Without `FE_PROXY_SECRET`, per-IP limits count every visitor as one (the proxy's address). `be.env` has it since 5 Dec; Vercel needs the same value, passed one to one.
- **Use a named tunnel, not a quick tunnel (`trycloudflare.com`).** Cloudflare's docs say quick tunnels do not support Server-Sent Events, which the chat uses. A named tunnel also keeps its address, which the Vercel build and the Telegram webhooks depend on.
- **The tunnel on this server** (4 Dec): tunnel `hellofugu-celo`, name `api-fugu.jameshub.fun` (a CNAME in James's `jameshub.fun` zone). It runs as `cloudflared-hellofugu.service` under its own user `cloudflared`, with `NoNewPrivileges`, `ProtectSystem=strict`, `ProtectHome` and `PrivateTmp`. Its config and credentials are in `/etc/cloudflared-hellofugu/` (credentials `640 root:cloudflared`); the config is `cloudflared.example.yml` without the app and landing rules. The credentials exist only on this server. Logs: `journalctl -u cloudflared-hellofugu`.
- **`be.env` must set `CHAIN=celo-sepolia` or `CHAIN=celo`** (unquoted): `deploy.sh` refuses any other box.
- **Keys are new for this server.** Never copy an env file or a key from another entry's box.
- **Credits are charged on chain in batches.** One reply costs well under a cent, so the backend sends `Credits.charge` once an account's pending charges reach $0.05 or the oldest is 60 minutes old (`SETTLE_MIN_CREDITS`, `SETTLE_MAX_AGE_MINUTES`). After a test reply, wait up to an hour for the transaction. Pending: `sudo -u postgres psql hellofugu -c "select status, count(*) from credit_charges group by 1"`; sent: `select status, tx_hash from credit_settlements order by created_at desc limit 5`.

### Checked on this server (4–5 Dec, Celo Sepolia, a throwaway test wallet)

| What | Result |
|---|---|
| `/v1/health` through the tunnel | `ok`, engine up, revision `d994f12` |
| Sign-in with Ethereum (script, not the web app) | 200 |
| Chat; a long reply through the tunnel | streams; 988 words in 446 chunks, first byte after 2 s, 29 s in all |
| Free prompts, then no credits | 5 free replies, the 6th gets `402 insufficient_credits` |
| Top-up 1 USDC (`approve` + `Credits.deposit` from a script, so no attribution tag) | recorded, balance $1 |
| One paid reply charged on chain | `charge` of 635 micro-USD from the new biller after 60 min, carries the attribution tag |
| Mind email (AgentMail) | the Mind got an inbox; it sent mail after the owner approved and found it in its inbox |
| Telegram | a bot linked to the owner's chat, replied, and its Approve button sent an email |
| Composio (Gmail) | connected a test Google account, the Mind listed the inbox, disconnect left no account at Composio |

Not tested yet: everything through the web app (sign-in, the Top up button and its attribution tag, chat through Vercel's proxy). Approval links in Telegram point at `localhost:3000` until `FE_ORIGIN` is set.

## Deploy

```sh
# Engine and backend only (web app and landing hosted elsewhere, e.g. Vercel)
DEPLOY_API_ONLY=1 DEPLOY_HOST=root@<server> deploy/deploy.sh
# Plain VPS, everything
DEPLOY_HOST=root@<server> DEPLOY_FE_API_URL=https://<api> DEPLOY_APP_URL=https://<app> deploy/deploy.sh
# Proxmox LXC
DEPLOY_HOST=root@<proxmox-node> DEPLOY_CT=<vmid> DEPLOY_FE_API_URL=https://<api> DEPLOY_APP_URL=https://<app> deploy/deploy.sh
```

With `DEPLOY_API_ONLY=1` nothing is built, the two URLs are not needed, only `engine/`, `apps/be/`, `deploy/`, `chains/` and `sc/deployments/` are shipped, and the web app and landing units are stopped and disabled if they were on. The other checks and the rollback are the same; if a rollback restores a release that has the web app and landing, it starts them again but does not enable them at boot.

For another SSH port use `DEPLOY_HOST=ssh://root@<server>:<port>`. `DEPLOY_APP_URL` becomes the landing page's `NEXT_PUBLIC_APP_URL` (its default is the BNB entry's app). Any `hellofugu.xyz` name in either URL is refused.

Without `DEPLOY_CT` every command runs over SSH on `DEPLOY_HOST` itself; with it, through `pct exec` in that LXC.

Run it from an up-to-date `main`: it refuses any other `HEAD` unless `DEPLOY_ALLOW_BRANCH=1`. It builds the web app on the machine that runs it (`next build` from `git archive HEAD` of `apps/fe/`, with `NEXT_PUBLIC_API_URL` = `DEPLOY_FE_API_URL`, required, and refused if it is a `hellofugu.xyz` name, which belong to the BNB entry; it needs ~1.5 GB, more than the box can spare, so the box never builds; a failed build changes nothing), and the landing page the same way (`apps/landing/`, with `NEXT_PUBLIC_APP_URL` = `DEPLOY_APP_URL`, required, and `NEXT_PUBLIC_DEMO_VIDEO_URL` = `DEPLOY_LANDING_VIDEO_URL`, optional: without it the demo section shows its placeholder, since the video is not in git). Then it ships `git archive HEAD` of `engine/`, `apps/be/`, `apps/fe/`, `apps/landing/` and `deploy/` plus the built `.next` of both (without the cache) (never the working tree, so no local `.env`), runs `bun install --frozen-lockfile` (`--production` for `apps/fe` and `apps/landing`), swaps `/opt/hellofugu/app` (the previous release stays in `/opt/hellofugu/release-old`), restarts the four units and waits for both `/v1/health` (the backend's must report the new `revision`), the web app's home page and the landing's. Refuses to run with uncommitted changes in those folders.

Before it changes anything it checks the box, and it stops with exit `3` (nothing changed) when:
- `DEPLOY_CT` is empty and `DEPLOY_HOST` is a Proxmox node or cannot be reached;
- `/etc/hellofugu/be.env` on the box does not set `CHAIN=celo` or `CHAIN=celo-sepolia` (other entries use the same paths and ports);
- `/opt/hellofugu/app` differs from git at the `REVISION` it runs (sha256 of every file in `engine/`, `apps/be/`, `apps/fe/`, `apps/landing/`, `deploy/`, except `node_modules` and the two `.next`; a folder the box does not have yet is skipped): hand edits, or extra files;
- a new migration in `apps/be/migrations/` contains `drop`, `delete`, `truncate` or `alter … type` (comments ignored), or a migration that already ran was changed or removed (it would never run again).

If the services are not healthy within 2 minutes after the swap, it puts `release-old` back with its own units and exits `4` (the bad release stays in `release-bad`); exit `5` means the rollback is not healthy either.

`DEPLOY_CHECK_ONLY=1` runs only these checks. One-off overrides, each needing Axel's approval for that deploy: `DEPLOY_ALLOW_HAND_EDITS=1`, `DEPLOY_ALLOW_DESTRUCTIVE=1`.

`GET /v1/health` on the backend answers `revision`, so `curl https://api.hellofugu.xyz/v1/health` shows what is live.

Manual rollback (needs Axel's approval): `mv /opt/hellofugu/app /opt/hellofugu/release-bad && mv /opt/hellofugu/release-old /opt/hellofugu/app && systemctl restart hellofugu-engine hellofugu-be`.

Logs: `journalctl -u hellofugu-engine -u hellofugu-be -f`.

## When to deploy (decided 9 Nov, #22)

Axel approves every merge to `main`, and that approval covers deploying that `main` here (root `CLAUDE.md`, rule 3). So after a merge, `main` is deployed without asking again, once the GitHub CI for that commit has passed. Still a separate approval each time: a branch (`DEPLOY_ALLOW_BRANCH=1`), a change to `be.env` or other secrets, a manual rollback.

The deploy must stop by itself, and ask, instead of overwriting or breaking things:
- **Hand edits on the box:** if `/opt/hellofugu/app` differs from git at the revision it was deployed from, do not deploy; report it.
- **Destructive migrations:** if a new file in `apps/be/migrations/` contains `drop`, `delete`, `truncate` or `alter … type`, do not deploy; ask Axel. Foreign-key actions (`on delete cascade`, `on update set null`, …) do not count: they delete nothing when the migration runs. The check is `deploy/destructive-sql.sh` (it prints the statements it stopped on); `deploy/test-destructive-sql.sh` runs it on every migration and on known destructive statements.
- **Failed health check:** if either `/v1/health` fails after the swap, roll back to `release-old` automatically and report it.

After each deploy, post one comment on the merged PR: the revision, `/v1/health`, and any rollback. That comment also tells the team the merge is live.

`deploy.sh` makes the three stops above; `deploy/autodeploy/` does the rest.

## Automatic deploy (`deploy/autodeploy/`)

`autodeploy.sh` runs every 2 minutes from a systemd **user** timer on an always-on machine on the LAN (the box has no public SSH). Today that is James's `ct-dev-env`. Each run:
1. fetches `origin/main` into its own clone (`~/.local/share/hellofugu-autodeploy/repo`) and reads the box's `REVISION`; if they match, it stops;
2. waits while a GitHub check on that commit is still running; if one failed, it does not deploy and says so on the PR. A merge that changes no CI folder has no checks: it waits 5 minutes after the merge, then goes ahead;
3. runs that commit's `deploy/deploy.sh` and posts one comment on the merged PR (a commit comment for a direct push): the revision, `/v1/health`, and any stop or rollback, mentioning `AUTODEPLOY_NOTIFY` when a person is needed. Only `deploy.sh`'s result lines are posted, never service logs.

One attempt per commit: a stop, a rollback or failed CI is not retried; the next merge is tried as usual. An error before the swap (network, SSH) is retried 3 times. To retry a commit by hand after fixing the cause, delete `~/.local/share/hellofugu-autodeploy/state/<sha>`. Run log: `journalctl --user -u hellofugu-autodeploy`.

Setup (once, on the LAN machine, as a user with `gh auth login` done and an SSH key for the Proxmox node). Since #125 the machine also builds the web app: it needs Node 24 and Bun 1.3.9 (on `PATH`, or in `/opt/node/bin` and `~/.bun/bin`) and ~1.5 GB of free memory while it builds:

```sh
install -Dm755 deploy/autodeploy/autodeploy.sh ~/.local/bin/hellofugu-autodeploy
install -Dm600 deploy/autodeploy/autodeploy.env.example ~/.config/hellofugu-autodeploy.env   # then edit
install -Dm644 -t ~/.config/systemd/user deploy/autodeploy/hellofugu-autodeploy.{service,timer}
loginctl enable-linger "$USER"
systemctl --user daemon-reload && systemctl --user enable --now hellofugu-autodeploy.timer
```

Reinstall `~/.local/bin/hellofugu-autodeploy` when `autodeploy.sh` changes (it is a copy, so a checkout never changes a running script). `deploy.sh` itself always comes from the commit being deployed. Stop it: `systemctl --user disable --now hellofugu-autodeploy.timer`; then deploy by hand as above.

## Watching the NEAR AI credit and the demo wallet (#43)

- Each finished run logs one line: `journalctl -u hellofugu-be | grep 'run usage'` (tokens and cost, no content).
- Totals: `sudo -u postgres psql hellofugu -c "select count(*), sum(cost_usd) from runs where started_at > now() - interval '1 day'"`.
- Demo wallet payments: `sudo -u postgres psql hellofugu -c "select status, count(*) from wallet_payments group by 1"`.
