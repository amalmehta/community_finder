#!/usr/bin/env bash
# Deploy to Fly.io, then ask the public address whether it is up.
# One machine only: the database is one SQLite file on one disk.
set -euo pipefail
cd "$(dirname "$0")/.."

if [ -n "$(git status --porcelain -- server src assets tools index.html privacy.html terms.html sw.js Dockerfile package.json)" ]; then
  echo "note: deploying changes that are not committed"
fi

fly deploy --ha=false \
  --build-arg BUILD_COMMIT="$(git rev-parse --short HEAD)" \
  --build-arg BUILD_BRANCH="$(git rev-parse --abbrev-ref HEAD)" \
  --build-arg BUILD_DATE="$(git log -1 --format=%cs)" "$@"

url=$(sed -n 's/^ *PUBLIC_URL *= *"\(.*\)"/\1/p' fly.toml)
if curl -fsS -m 15 --retry 5 --retry-all-errors --retry-delay 3 "$url/api/health"; then
  echo; echo "Live at $url"
else
  echo "Deployed, but $url did not answer. Check the DNS record and: fly certs check ${url#https://}"
  exit 1
fi
