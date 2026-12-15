#!/usr/bin/env bash
# Nextcloud for Megahed's Home, in one go. Run it with sudo from anywhere:
#   sudo bash /opt/megaheds-home/deploy/nextcloud/setup.sh
# Safe to run again: it keeps the port and the secrets it already made, and it only mints a new
# app password when the app has none for this address.
set -euo pipefail
SRC=$(cd "$(dirname "$0")" && pwd)
APP=$(cd "$SRC/../.." && pwd)
DEST=/opt/megaheds-nextcloud

# 1. the stack files, from the repo he already pulls
mkdir -p "$DEST"
cp "$SRC/docker-compose.yml" "$DEST/docker-compose.yml"
cp "$SRC/backup.sh" "$DEST/backup.sh"; chmod +x "$DEST/backup.sh"

# 2. a free port (8080 is Megahed's Home, 443 the portfolio) and secrets, the first time only
if [ -f "$DEST/.env" ]; then
  . "$DEST/.env"
else
  PORT=8081
  while ss -ltn | awk '{print $4}' | grep -qE "[:.]${PORT}$"; do PORT=$((PORT+1)); done
  umask 077
  {
    echo "NC_PORT=$PORT"
    echo "NC_BIND=0.0.0.0"
    echo "MYSQL_ROOT_PASSWORD=$(openssl rand -hex 24)"
    echo "MYSQL_PASSWORD=$(openssl rand -hex 24)"
    echo "NEXTCLOUD_ADMIN_USER=admin"
    echo "NEXTCLOUD_ADMIN_PASSWORD=$(openssl rand -base64 24 | tr -dc 'A-Za-z0-9' | cut -c1-20)"
    echo "NEXTCLOUD_TRUSTED_DOMAINS=localhost 127.0.0.1 host.docker.internal megahed.tail6c6fc1.ts.net"
  } > "$DEST/.env"
  chmod 600 "$DEST/.env"
  echo "new install: port $PORT, secrets in $DEST/.env"
fi

# 3. start it, then wait for the first install to answer
docker compose --project-directory "$DEST" up -d
. "$DEST/.env"
for i in $(seq 1 60); do curl -fsS "http://127.0.0.1:$NC_PORT/status.php" >/dev/null 2>&1 && break; sleep 5; done

# 4. an app password for the app (not the admin password)
OLD_PASS=$(grep -E '^NEXTCLOUD_APP_PASSWORD=' "$APP/.env" 2>/dev/null | cut -d= -f2- || true)
OLD_URL=$(grep -E '^NEXTCLOUD_URL=' "$APP/.env" 2>/dev/null | cut -d= -f2- || true)
if [ -n "$OLD_PASS" ] && [ "$OLD_URL" = "http://host.docker.internal:$NC_PORT" ]; then
  APP_PASS=$OLD_PASS
else
  APP_PASS=""
  for try in 1 2 3 4 5; do
    APP_PASS=$(docker compose --project-directory "$DEST" exec -T -u www-data app \
      env NC_PASS="$NEXTCLOUD_ADMIN_PASSWORD" php occ user:auth-tokens:add \
      --name="Megahed's Home" --password-from-env "$NEXTCLOUD_ADMIN_USER" 2>/dev/null \
      | grep -o 'app password: .*' | sed 's/app password: //' | tr -d '\r' | tail -1 || true)
    [ -n "$APP_PASS" ] && break
    sleep 20
  done
fi
if [ -z "$APP_PASS" ]; then echo "could not create the app password; wait a minute and run this again"; exit 1; fi

# 5. point the app at it and rebuild
cd "$APP"
[ -f .env ] || { echo "no .env in $APP: run the app's setup first"; exit 1; }
sed -i '/^NEXTCLOUD_/d' .env
{
  echo "NEXTCLOUD_URL=http://host.docker.internal:$NC_PORT"
  echo "NEXTCLOUD_USER=$NEXTCLOUD_ADMIN_USER"
  echo "NEXTCLOUD_APP_PASSWORD=$APP_PASS"
  echo "NEXTCLOUD_DIR=MegahedsHome"
} >> .env
docker compose up -d --build

echo
echo "Nextcloud: http://$(hostname -I | awk '{print $1}'):$NC_PORT"
echo "over tailscale: http://$(tailscale ip -4 2>/dev/null | head -1):$NC_PORT"
echo "admin: $NEXTCLOUD_ADMIN_USER, password in $DEST/.env"
