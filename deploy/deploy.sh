#!/usr/bin/env bash
# Deploy the committed HEAD to a server prepared as in deploy/README.md, from an up-to-date main.
# Plain VPS:    DEPLOY_HOST=root@<server> DEPLOY_FE_API_URL=https://<api> DEPLOY_APP_URL=https://<app> deploy/deploy.sh
# API only:     DEPLOY_API_ONLY=1 DEPLOY_HOST=root@<server> deploy/deploy.sh   (engine and backend; the web app and
#               landing page are hosted elsewhere, so nothing is built and the two URLs are not needed)
#               (another SSH port: DEPLOY_HOST=ssh://root@<server>:<port>)
# Proxmox LXC:  the same plus DEPLOY_CT=<vmid>, with DEPLOY_HOST=root@<proxmox-node>
# Ships `git archive HEAD` (never the working tree, so no local .env), installs dependencies with the
# lockfiles, swaps the release in, restarts the services and checks their health. The web app (apps/fe) is
# built here, on the deploying machine (`next build` needs ~1.5 GB, more than the box can spare), and only
# its `.next` output is shipped; the box runs `next start` (#125). The landing page (apps/landing) is built and shipped
# the same way and runs on port 3100 (#266).
#
# It stops by itself instead of overwriting or breaking things (deploy/README.md, "When to deploy"):
#   - the box differs from git at the revision it runs (hand edits)      -> exit 3, nothing changed
#   - a new or changed migration could destroy data                     -> exit 3, nothing changed
#   - the box is a Proxmox node (DEPLOY_CT forgotten), or its be.env does not set a Celo CHAIN -> exit 3
#   - the services are not healthy after the swap                       -> rolls back to release-old, exit 4
# DEPLOY_CHECK_ONLY=1 runs the checks and exits (0 if a deploy would go ahead).
# Overrides, only with Axel's approval for that deploy: DEPLOY_ALLOW_HAND_EDITS=1, DEPLOY_ALLOW_DESTRUCTIVE=1.
# FE build: DEPLOY_FE_API_URL (required: the Celo API's public origin; hellofugu.xyz names belong to the BNB entry) becomes NEXT_PUBLIC_API_URL; bun and node are taken from
# PATH, then /opt/node/bin and ~/.bun/bin. Landing build: DEPLOY_APP_URL (required: the web app's public origin) becomes
# NEXT_PUBLIC_APP_URL; DEPLOY_LANDING_VIDEO_URL (optional) becomes
# NEXT_PUBLIC_DEMO_VIDEO_URL; without it the demo section shows its placeholder (the video is not in git).
set -euo pipefail
: "${DEPLOY_HOST:?set DEPLOY_HOST, e.g. root@server}"
# Runs each remote command inside the LXC when DEPLOY_CT is set, else on DEPLOY_HOST itself.
in_ct=${DEPLOY_CT:+pct exec $DEPLOY_CT -- }
cd "$(git rev-parse --show-toplevel)"
[ -z "$(git status --porcelain -- engine apps/be apps/fe apps/landing deploy chains sc/deployments)" ] || { echo "commit engine/, apps/be/, apps/fe/, apps/landing/, deploy/, chains/ and sc/deployments/ first" >&2; exit 1; }
# Only what is merged: HEAD must be origin/main (DEPLOY_ALLOW_BRANCH=1 to deploy a branch, e.g. to try a fix; ask first).
git fetch -q origin main
if [ "$(git rev-parse HEAD)" != "$(git rev-parse origin/main)" ] && [ "${DEPLOY_ALLOW_BRANCH:-}" != 1 ]; then
  echo "HEAD is not origin/main; check out an up-to-date main, or set DEPLOY_ALLOW_BRANCH=1" >&2; exit 1
fi
rev=$(git rev-parse --short HEAD)
ct() { ssh -o BatchMode=yes "$DEPLOY_HOST" "$in_ct$*"; }
stop() { echo "STOP: $*" >&2; exit 3; }
PATHS=(engine apps/be apps/fe apps/landing deploy chains sc/deployments)
units="hellofugu-engine hellofugu-be hellofugu-fe hellofugu-landing"
web_install='(cd apps/fe && /usr/local/bin/bun install --frozen-lockfile --production)
  (cd apps/landing && /usr/local/bin/bun install --frozen-lockfile --production)'
stop_web=
if [ "${DEPLOY_API_ONLY:-}" = 1 ]; then
  units="hellofugu-engine hellofugu-be"
  web_install=
  stop_web='systemctl disable --now hellofugu-fe hellofugu-landing 2>/dev/null || true'
else
  : "${DEPLOY_FE_API_URL:?set DEPLOY_FE_API_URL, the public origin of the API this deploy serves}"
  FE_API_URL=$DEPLOY_FE_API_URL
  # The landing page's links to the web app; without it they would point at the BNB entry's app.
  : "${DEPLOY_APP_URL:?set DEPLOY_APP_URL, the public origin of the web app this deploy serves}"
  for url in "$FE_API_URL" "$DEPLOY_APP_URL"; do
    case "$url" in *hellofugu.xyz*) stop "$url belongs to the BNB entry; use a name of the Celo deploy";; esac
  done
fi
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT

# 0. The right box. Other entries use the same paths and ports, so the box must say it is a Celo one. An SSH error
# is not an answer: each check prints a word, and anything else stops.
if [ -z "$in_ct" ]; then
  case "$(ct "command -v pct >/dev/null && echo proxmox || echo plain")" in
    plain) ;;
    proxmox) stop "$DEPLOY_HOST is a Proxmox node; set DEPLOY_CT to the LXC's vmid";;
    *) stop "cannot reach $DEPLOY_HOST";;
  esac
fi
[ "$(ct bash -c "'grep -qE \"^CHAIN=celo(-sepolia)?\$\" /etc/hellofugu/be.env && echo celo || echo other'")" = celo ] \
  || stop "/etc/hellofugu/be.env on the box does not set CHAIN=celo or CHAIN=celo-sepolia (wrong box, or not prepared)"

# 1. Hand edits: the live release must be exactly git at the revision it was deployed from. Only the folders
# the box has are compared (a release from before #125 has no apps/fe, one from before #266 no apps/landing); build
# output and dependencies are not.
live=$(ct bash -c "'cat /opt/hellofugu/app/REVISION 2>/dev/null || true'")
if [ -n "$live" ]; then
  git cat-file -e "$live^{commit}" 2>/dev/null || stop "the box runs $live, which is not in this clone (git fetch?)"
  read -r -a present <<<"$(ct bash -c "'cd /opt/hellofugu/app && ls -d ${PATHS[*]} 2>/dev/null'" | tr '\n' ' ')"
  mkdir "$tmp/live"
  git archive "$live" "${present[@]}" | tar -x -C "$tmp/live"
  (cd "$tmp/live" && find "${present[@]}" -type f -print0 | xargs -0 sha256sum) | LC_ALL=C sort -k2 > "$tmp.git"
  ct bash -c "'cd /opt/hellofugu/app && find ${present[*]} -type f -not -path \"*/node_modules/*\" -not -path \"apps/fe/.next/*\" -not -path \"apps/landing/.next/*\" -print0 | xargs -0 sha256sum'" | LC_ALL=C sort -k2 > "$tmp.box"
  if ! diff -q "$tmp.git" "$tmp.box" >/dev/null; then
    changed=$({ diff "$tmp.git" "$tmp.box" || true; } | sed -n 's/^[<>] [0-9a-f]* *//p' | LC_ALL=C sort -u | head -20)
    rm -f "$tmp.git" "$tmp.box"
    if [ "${DEPLOY_ALLOW_HAND_EDITS:-}" = 1 ]; then echo "warning: hand edits on the box are overwritten:"$'\n'"$changed" >&2
    else stop "/opt/hellofugu/app differs from git $live (hand edits?); files:"$'\n'"$changed"; fi
  else
    echo "box matches git $live"
  fi
  rm -f "$tmp.git" "$tmp.box"
else
  echo "no REVISION on the box: first deploy, nothing to compare"
fi

# 2. Destructive migrations: a new migration that drops, deletes, truncates or retypes data needs Axel.
# A changed migration is also stopped: one that already ran never runs again, so the change would be lost.
if [ -n "$live" ]; then
  added=$(git diff --name-only --diff-filter=A "$live" HEAD -- apps/be/migrations/)
  changed=$(git diff --name-only --diff-filter=MDR "$live" HEAD -- apps/be/migrations/)
  [ -z "$changed" ] || [ "${DEPLOY_ALLOW_DESTRUCTIVE:-}" = 1 ] || stop "migrations changed after they ran (add a new one instead): $changed"
  for f in $added; do
    # Foreign-key actions such as `on delete cascade` are not deletes (deploy/destructive-sql.sh).
    if git show "HEAD:$f" | deploy/destructive-sql.sh >&2; then
      [ "${DEPLOY_ALLOW_DESTRUCTIVE:-}" = 1 ] || stop "$f may destroy data (drop/delete/truncate/alter … type): ask Axel"
      echo "warning: $f may destroy data; going ahead (DEPLOY_ALLOW_DESTRUCTIVE=1)" >&2
    fi
  done
  echo "migrations: ${added:-none new}" | tr '\n' ' '; echo
fi

if [ "${DEPLOY_CHECK_ONLY:-}" = 1 ]; then echo "checks passed; would deploy $rev over ${live:-nothing}"; exit 0; fi

# 3. Build the web app and the landing page here from the same `git archive HEAD`; a failed build changes nothing
# on the box.
if [ "${DEPLOY_API_ONLY:-}" != 1 ]; then
echo "building apps/fe (NEXT_PUBLIC_API_URL=$FE_API_URL)"
mkdir "$tmp/fe"
git archive HEAD apps/fe | tar -x -C "$tmp/fe"
(cd "$tmp/fe/apps/fe" && export PATH="$PATH:/opt/node/bin:$HOME/.bun/bin" \
  && bun install --frozen-lockfile >/dev/null \
  && NEXT_PUBLIC_API_URL="$FE_API_URL" NEXT_TELEMETRY_DISABLED=1 bun run build >/dev/null) \
  || { echo "apps/fe build failed; nothing changed on the box" >&2; exit 1; }
echo "building apps/landing (NEXT_PUBLIC_APP_URL=$DEPLOY_APP_URL)"
mkdir "$tmp/landing"
git archive HEAD apps/landing | tar -x -C "$tmp/landing"
(cd "$tmp/landing/apps/landing" && export PATH="$PATH:/opt/node/bin:$HOME/.bun/bin" \
  && bun install --frozen-lockfile >/dev/null \
  && NEXT_PUBLIC_APP_URL="$DEPLOY_APP_URL" NEXT_PUBLIC_DEMO_VIDEO_URL="${DEPLOY_LANDING_VIDEO_URL:-}" NEXT_TELEMETRY_DISABLED=1 bun run build >/dev/null) \
  || { echo "apps/landing build failed; nothing changed on the box" >&2; exit 1; }
fi

echo "deploying $rev"
ship=("${PATHS[@]}")
[ "${DEPLOY_API_ONLY:-}" != 1 ] || ship=(engine apps/be deploy chains sc/deployments)
git archive --format=tar HEAD "${ship[@]}" | ssh -o BatchMode=yes "$DEPLOY_HOST" \
  "${in_ct}bash -c 'rm -rf /opt/hellofugu/release-new && mkdir -p /opt/hellofugu/release-new && tar -x -C /opt/hellofugu/release-new'"
if [ "${DEPLOY_API_ONLY:-}" != 1 ]; then
tar -C "$tmp/fe/apps/fe" --exclude=.next/cache -cf - .next | ssh -o BatchMode=yes "$DEPLOY_HOST" \
  "${in_ct}tar -x -C /opt/hellofugu/release-new/apps/fe"
tar -C "$tmp/landing/apps/landing" --exclude=.next/cache -cf - .next | ssh -o BatchMode=yes "$DEPLOY_HOST" \
  "${in_ct}tar -x -C /opt/hellofugu/release-new/apps/landing"
fi
ct bash -c "'set -e; cd /opt/hellofugu/release-new
  (cd engine && /usr/local/bin/bun install --frozen-lockfile)
  (cd apps/be && /usr/local/bin/bun install --frozen-lockfile)
  $web_install
  echo $rev > REVISION
  install -m644 deploy/systemd/hellofugu-*.service /etc/systemd/system/
  chown -R hellofugu:hellofugu /opt/hellofugu/release-new
  rm -rf /opt/hellofugu/release-old; [ -d /opt/hellofugu/app ] && mv /opt/hellofugu/app /opt/hellofugu/release-old
  mv /opt/hellofugu/release-new /opt/hellofugu/app
  systemctl daemon-reload
  $stop_web
  systemctl enable --now $units >/dev/null
  systemctl restart $units'"

# The services answer health, and the backend's health contains $1 (the new revision after a deploy, so the old
# process is gone). The web app and the landing page must answer their home page when the release has them (not
# before #125 and #266).
healthy() {
  for i in $(seq 1 30); do
    if ct bash -c "'curl -fsS http://127.0.0.1:4100/v1/health >/dev/null && curl -fsS http://127.0.0.1:4000/v1/health | grep -q $1 \
      && { [ ! -d /opt/hellofugu/app/apps/fe/.next ] || curl -fsS -o /dev/null http://127.0.0.1:3000/; } \
      && { [ ! -d /opt/hellofugu/app/apps/landing/.next ] || curl -fsS -o /dev/null http://127.0.0.1:3100/; }'" 2>/dev/null; then return 0; fi
    sleep 4
  done
  return 1
}

echo "waiting for health"
if healthy "$rev"; then echo "up: $rev"; exit 0; fi

# 4. Not healthy: put the previous release back, with its own systemd units.
echo "not healthy after 2 minutes; rolling back to ${live:-release-old}" >&2
ct bash -c "'journalctl -u hellofugu-engine -u hellofugu-be -n 30 --no-pager'" >&2 || true
ct bash -c "'set -e; [ -d /opt/hellofugu/release-old ]
  rm -rf /opt/hellofugu/release-bad; mv /opt/hellofugu/app /opt/hellofugu/release-bad
  mv /opt/hellofugu/release-old /opt/hellofugu/app
  install -m644 /opt/hellofugu/app/deploy/systemd/hellofugu-*.service /etc/systemd/system/
  systemctl daemon-reload
  systemctl restart hellofugu-engine hellofugu-be
  if [ -d /opt/hellofugu/app/apps/fe/.next ]; then systemctl restart hellofugu-fe; else systemctl stop hellofugu-fe 2>/dev/null || true; fi
  if [ -d /opt/hellofugu/app/apps/landing/.next ]; then systemctl restart hellofugu-landing; else systemctl stop hellofugu-landing 2>/dev/null || true; fi'" || { echo "ROLLBACK FAILED: nothing in release-old; fix by hand" >&2; exit 5; }
if healthy ok; then echo "ROLLED BACK: $rev was unhealthy; live is ${live:-the previous release} again (bad release kept in release-bad)" >&2; exit 4; fi
echo "ROLLBACK UNHEALTHY: ${live:-the previous release} is back but not healthy; logs: journalctl -u hellofugu-engine -u hellofugu-be -n 100" >&2
exit 5
