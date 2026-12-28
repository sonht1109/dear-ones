#!/bin/sh
# Replaces the database and the local attachments with the data in a backup.
#
# Usage: ./docker/restore.sh <backup_file.tar.gz>
# Set COMPOSE_FILE to use another Compose file.

set -eu
umask 077

if [ ! -f "${1:-}" ]; then
  echo "Usage: $0 <backup_file.tar.gz>"
  exit 1
fi

TEMP_DIR="$(mktemp -d)"
trap 'rm -rf "${TEMP_DIR}"' EXIT

# Check the archive before any data changes.
tar -xzf "$1" -C "${TEMP_DIR}" database.sql files.tar
tar -tf "${TEMP_DIR}/files.tar" > /dev/null

cd "$(dirname "$0")/.."

SERVICES="$(docker compose config --services)"
if ! echo "${SERVICES}" | grep -qx db; then
  echo "[restore] This setup uses an external database, so this script cannot work. See docs/backup.md." >&2
  exit 1
fi

printf "[restore] This replaces ALL current data. Continue? [y/N] "
read -r CONFIRM
case "${CONFIRM}" in
  [yY]|[yY][eE][sS]) ;;
  *) echo "[restore] Stopped. Nothing changed."; exit 0 ;;
esac

docker compose up -d --wait db
docker compose stop web api

# One transaction: if a step fails, the old database stays as it was.
echo "[restore] Database..."
{ echo 'DROP SCHEMA public CASCADE; CREATE SCHEMA public;'; cat "${TEMP_DIR}/database.sql"; } |
  docker compose exec -T db sh -c \
    'psql -X -q -v ON_ERROR_STOP=1 --single-transaction -U "$POSTGRES_USER" -d "$POSTGRES_DB"' > /dev/null

echo "[restore] Attachments..."
docker compose run --rm --no-deps -T --entrypoint sh api -c \
  'find /data/files -mindepth 1 -delete && tar -C /data/files -xf -' < "${TEMP_DIR}/files.tar"

docker compose up -d
echo "[restore] Done."
