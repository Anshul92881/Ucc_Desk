#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# UCC Desk — MySQL restore script
# Restores a SQL dump into the application database.
#
#   ./restore-db.sh backups/mysql_YYYYMMDD_HHMMSS.sql
# ---------------------------------------------------------------------------
set -euo pipefail

cd "$(dirname "$0")/.."

if [[ $# -lt 1 ]]; then
  echo "Usage: $0 <backup.sql>" >&2
  exit 1
fi

BACKUP_FILE="$1"
if [[ ! -f "$BACKUP_FILE" ]]; then
  echo "ERROR: backup file not found: $BACKUP_FILE" >&2
  exit 1
fi

ENV_FILE=".env"
if [[ ! -f "$ENV_FILE" ]]; then
  echo "ERROR: $ENV_FILE not found." >&2
  exit 1
fi
set -a
. ./"$ENV_FILE"
set +a

echo "Restoring '${MYSQL_DATABASE}' from ${BACKUP_FILE} ..."
docker compose exec -T mysql \
  sh -c "mysql -u root -p\"${MYSQL_ROOT_PASSWORD}\" ${MYSQL_DATABASE}" < "$BACKUP_FILE"

echo "Restore complete."
