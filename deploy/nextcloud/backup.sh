#!/bin/sh
# One backup of everything Nextcloud knows: the database and the file volume.
# Safe to run while it is serving: the database is dumped in one transaction, the files are read only.
set -eu
cd "$(dirname "$0")"
set -a; . ./.env; set +a
STAMP=$(date +%Y%m%d-%H%M)
OUT=${1:-/var/backups/megaheds-nextcloud}
sudo mkdir -p "$OUT"
# the database
sudo docker compose exec -T db mariadb-dump -u root -p"$MYSQL_ROOT_PASSWORD" --single-transaction nextcloud | gzip | sudo tee "$OUT/nextcloud-db-$STAMP.sql.gz" >/dev/null
# the files (the volume is named after the folder it lives in)
VOL=$(sudo docker volume ls --format '{{.Name}}' | grep -E 'nextcloud_nextcloud$' | head -1)
sudo docker run --rm -v "$VOL":/data:ro -v "$OUT":/backup alpine tar czf "/backup/nextcloud-files-$STAMP.tar.gz" -C /data .
echo "done: $OUT/nextcloud-db-$STAMP.sql.gz and nextcloud-files-$STAMP.tar.gz"
