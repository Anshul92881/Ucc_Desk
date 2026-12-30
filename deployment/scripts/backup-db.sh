#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# UCC Desk — MySQL backup script
# Creates a SQL dump of the application database.
#
#   ./backup-db.sh
#   # produces backups/mysql_YYYYMMDD_HHMMSS.sql
# ---------------------------------------------------------------------------
set -euo pipefail

cd "$(dirname "$0")/.."

ENV_FILE=".env"
if [[ ! -f "$ENV_FILE" ]]; then
  echo "ERROR: $ENV_FILE not found." >&2
  exit 1
fi
set -a
. ./"$ENV_FILE"
set +a

BACKUP_DIR="./backups"
mkdir -p "$BACKUP_DIR"
OUTFILE="$BACKUP_DIR/mysql_$(date +%Y%m%d_%H%M%S).sql"

umask 077  # backup contains application data; keep it private
echo "Backing up database '${MYSQL_DATABASE}' to ${OUTFILE} ..."
docker compose exec -T mysql \
  mysqldump --single-transaction -u root -p"${MYSQL_ROOT_PASSWORD}" "${MYSQL_DATABASE}" > "$OUTFILE"

echo "Backup written to ${OUTFILE}"
