#!/bin/sh
# Nightly: snapshot the database, then copy the snapshots off this machine.
#
#   deploy/backup.sh offsite:      # the rclone crypt remote DEPLOY.md sets up
#
# Cron, as the user that owns the checkout (crontab -e):
#   15 3 * * *  $HOME/community_finder/deploy/backup.sh offsite: >> $HOME/backup.log 2>&1
#
# The remote should be an rclone *crypt* remote wrapping a bucket (B2, R2, any
# S3), so the snapshot is encrypted before it leaves: it holds messages,
# email addresses and password hashes. DEPLOY.md sets one up.
#
# `copy`, never `sync`: if the local folder is ever emptied, by accident or
# by someone else, sync would empty the off-site copy to match. Old copies
# are expired by the bucket's own lifecycle rule instead.
set -eu
cd "$(dirname "$0")"
remote="${1:-${BACKUP_REMOTE:-}}"
if [ -z "$remote" ]; then
  echo "Usage: deploy/backup.sh <rclone-remote:path>" >&2
  exit 2
fi

echo "$(date -u +%FT%TZ) backup starting"
# Consistent while the app keeps running (VACUUM INTO), checked before it
# prunes, keeps the last 14 on this disk.
# (Its closing restore hint is for running without Docker; DEPLOY.md has
# the Docker one.)
docker compose exec -T app node tools/backup.js

# The photo key (data/data.key, if DATA_KEY is not set) deliberately stays
# behind: a backup and the key that opens its photos are never in one place.
rclone copy data/backups "$remote" --include 'community-*.db' --immutable
echo "$(date -u +%FT%TZ) backup copied to $remote"
