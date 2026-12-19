#!/bin/sh
# Deploy or update Community Finder on this host, the same way every time:
# check the settings, build, start, wait until it answers.
#
#   deploy/up.sh                # first deploy, and every update after `git pull`
#
# Safe to run again. Nothing is deleted; the database lives in deploy/data/.
set -eu
cd "$(dirname "$0")"

if [ ! -f .env ]; then
  echo "No deploy/.env. Copy deploy/.env.example to deploy/.env and fill it in." >&2
  exit 1
fi

# The app runs as uid 1000 (`node` in the image) and writes deploy/data/;
# the backup cron, as this user, reads it. One uid for both is what lets the
# folder stay private (700) and still be backed up.
if [ "$(id -u)" != "1000" ]; then
  echo "Run this as the uid-1000 user (yours is $(id -u)); see DEPLOY.md, The server, once." >&2
  exit 1
fi
# A folder Docker creates for a bind mount belongs to root, and the app could
# not write its own database there.
mkdir -p data
if [ "$(stat -c %u data 2>/dev/null || stat -f %u data)" != "1000" ]; then
  echo "Giving deploy/data back to uid 1000 (needs sudo once)."
  sudo chown -R 1000:1000 data
fi
chmod 700 data

echo "Building…"
# Which commit this is, for the build line on You (the image has no .git).
export BUILD_COMMIT="$(git rev-parse --short HEAD 2>/dev/null || true)"
export BUILD_BRANCH="$(git rev-parse --abbrev-ref HEAD 2>/dev/null || true)"
export BUILD_DATE="$(git log -1 --format=%cs 2>/dev/null || true)"
docker compose build --pull app
docker compose pull caddy

echo "Checking the production settings…"
# The same check the server runs at startup, run first so a mistake shows up
# here as a list rather than as a container that keeps restarting.
docker compose run --rm --no-deps app node tools/preflight.js

# An update replaces the running app with one that may change the database.
# A snapshot from just before it is what makes a rollback safe.
if [ -n "$(docker compose ps -q --status running app 2>/dev/null)" ]; then
  echo "Backing up before the update…"
  docker compose exec -T app node tools/backup.js
fi

echo "Starting…"
# Caddy waits for the app's health check (compose.yaml), so this returns once
# the app is healthy, or fails if it never gets there.
if ! docker compose up -d --remove-orphans; then
  echo "The app did not start healthy. Its log:" >&2
  docker compose logs --tail 40 app >&2
  exit 1
fi
echo "The app is healthy."

# Healthy inside is not the same as reachable: DNS, the firewall and the
# certificate all sit between. Ask from outside, the way a person would.
# The first start waits for Let's Encrypt, so give it two minutes.
url=$(grep -E '^PUBLIC_URL=' .env | head -1 | cut -d= -f2- | sed 's:/*$::')
printf "Checking %s/api/health" "$url"
i=0
while [ $i -lt 24 ]; do
  if curl -fsS --max-time 5 "$url/api/health" >/dev/null 2>&1; then
    echo " — answering."
    echo "Live at $url"
    exit 0
  fi
  printf "."
  sleep 5
  i=$((i + 1))
done
echo
echo "The app is up, but $url does not answer over HTTPS yet. Check the DNS record" >&2
echo "points at this server and ports 80 and 443 are open. Caddy's log:" >&2
docker compose logs --tail 40 caddy >&2
exit 1
