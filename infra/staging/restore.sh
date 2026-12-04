#!/usr/bin/env bash
# Restores a database backup on the staging server:  ./restore.sh <backup file> --yes
# List the backups with:  ./restore.sh --list
#
# Steps: dump the current database first (prerestore-*, so this can be undone), stop the API and
# the website, drop and recreate the database (so tables a half-applied migration created don't
# survive), import the backup, start the API and the website again. Run it before rolling back
# the code when a migration went wrong (docs/deployment.md, "Restore a backup").
set -euo pipefail
cd "$(dirname "$0")"
[ -f .env ] && [ -f release.env ] || { echo "Missing .env or release.env (nothing deployed here yet)" >&2; exit 1; }

dc() { docker compose --env-file .env --env-file release.env "$@"; }

if [ "${1:-}" = "--list" ]; then
  dc exec -T backup sh -c 'ls -1t /backups'
  exit 0
fi

FILE="${1:?usage: restore.sh <backup file> --yes   (or --list)}"
# A file name from --list only: never a path, never shell syntax.
[[ "${FILE}" =~ ^(bovann|predeploy|prerestore)-[0-9]{8}-[0-9]{6}\.sql\.gz$ ]] \
  || { echo "Not a backup file name: ${FILE} (see ./restore.sh --list)" >&2; exit 1; }
[ "${2:-}" = "--yes" ] || { echo "This replaces the whole staging database with ${FILE}. Add --yes to go ahead." >&2; exit 1; }

dc exec -T backup test -s "/backups/${FILE}" || { echo "No backup named ${FILE}" >&2; exit 1; }
dc exec -T backup gzip -t "/backups/${FILE}" || { echo "${FILE} is damaged: not restored" >&2; exit 1; }

echo "==> Saving the current database first"
dc exec -T backup /bin/bash /backup.sh prerestore

trap 'echo "Restore FAILED: the API and the website may be stopped. The database as it was before is the newest prerestore-* backup (./restore.sh --list)." >&2' ERR

echo "==> Stopping the API and the website"
dc stop api web

echo "==> Replacing the database with ${FILE}"
# As root: only root can drop and recreate the database. The bovann user keeps its grant.
# shellcheck disable=SC2016 # expanded inside the mysql container
dc exec -T mysql sh -c 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -uroot -e "
  DROP DATABASE IF EXISTS bovann;
  CREATE DATABASE bovann CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
  GRANT ALL PRIVILEGES ON bovann.* TO '"'"'bovann'"'"'@'"'"'%'"'"';"'
# shellcheck disable=SC2016
dc exec -T backup gzip -dc "/backups/${FILE}" \
  | dc exec -T mysql sh -c 'MYSQL_PWD="$MYSQL_PASSWORD" mysql -ubovann bovann'

echo "==> Starting the API and the website"
dc up -d --wait api web
echo "==> Restored ${FILE}. If the code must go back too: ./deploy.sh <previous tag>"
