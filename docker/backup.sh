#!/bin/sh
# Backs up the database and the local attachments of a Docker Compose setup.
# The services must run. This script does not copy attachments in S3 storage.
#
# Usage: ./docker/backup.sh [output_dir]
# Set COMPOSE_FILE to use another Compose file.

set -eu
umask 077

mkdir -p "${1:-./backups}"
BACKUP_DIR="$(cd "${1:-./backups}" && pwd)"
cd "$(dirname "$0")/.."

SERVICES="$(docker compose config --services)"
if ! echo "${SERVICES}" | grep -qx db; then
  echo "[backup] This setup uses an external database, so this script cannot work. See docs/backup.md." >&2
  exit 1
fi

NAME="dearones_backup_$(date +%Y%m%d_%H%M%S)"
ARCHIVE="${BACKUP_DIR}/${NAME}.tar.gz"
TEMP_DIR="$(mktemp -d)"
trap 'rm -rf "${TEMP_DIR}" "${ARCHIVE}.part"' EXIT

# Without owner names, a restore also works with a different database user.
echo "[backup] Database..."
docker compose exec -T db sh -c 'pg_dump --no-owner -U "$POSTGRES_USER" -d "$POSTGRES_DB"' > "${TEMP_DIR}/database.sql"

echo "[backup] Attachments..."
docker compose exec -T api tar -C /data/files -cf - . > "${TEMP_DIR}/files.tar"

# Rename at the end, so that a failed run does not leave a bad archive.
tar -czf "${ARCHIVE}.part" -C "${TEMP_DIR}" database.sql files.tar
mv "${ARCHIVE}.part" "${ARCHIVE}"

find "${BACKUP_DIR}" -maxdepth 1 -name 'dearones_backup_*.tar.gz' -mtime +30 -exec rm -f {} +
echo "[backup] Done: ${ARCHIVE}"
echo "[backup] The .env file is not in the archive. Keep a safe copy of it."
