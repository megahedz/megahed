#!/usr/bin/env bash
# Nextcloud for Megahed's Home, in one go. Run it with sudo from anywhere:
#   sudo bash /opt/megaheds-home/deploy/nextcloud/setup.sh
# Safe to run again: it keeps the port and the secrets it already made, and it only mints a new
# app password when the app has none for this address.
set -euo pipefail
SRC=$(cd "$(dirname "$0")" && pwd)
APP=$(cd "$SRC/../.." && pwd)
DEST=/opt/megaheds-nextcloud
# the account he signs in with (the app uses its own token for this same user)
NC_USER=mohamed
NC_NAME="Mohamed Megahed"
NC_EMAIL="muhamed.mojahed@gmail.com"

# 1. the stack files, from the repo he already pulls
mkdir -p "$DEST"
cp "$SRC/docker-compose.yml" "$DEST/docker-compose.yml"
cp "$SRC/backup.sh" "$DEST/backup.sh"; chmod +x "$DEST/backup.sh"

# 2. a free port (8080 is Megahed's Home, 443 the portfolio) and secrets, the first time only
if [ -f "$DEST/.env" ]; then
  . "$DEST/.env"
  # an earlier run made an "admin" account; the install is already done, so the switch happens below
  sed -i "s/^NEXTCLOUD_ADMIN_USER=.*/NEXTCLOUD_ADMIN_USER=$NC_USER/" "$DEST/.env"
else
  PORT=8081
  while ss -ltn | awk '{print $4}' | grep -qE "[:.]${PORT}$"; do PORT=$((PORT+1)); done
  umask 077
  {
    echo "NC_PORT=$PORT"
    echo "NC_BIND=0.0.0.0"
    echo "MYSQL_ROOT_PASSWORD=$(openssl rand -hex 24)"
    echo "MYSQL_PASSWORD=$(openssl rand -hex 24)"
    echo "NEXTCLOUD_ADMIN_USER=$NC_USER"
    echo "NEXTCLOUD_ADMIN_PASSWORD=$(openssl rand -base64 24 | tr -dc 'A-Za-z0-9' | cut -c1-20)"
    echo "NEXTCLOUD_TRUSTED_DOMAINS=localhost 127.0.0.1 host.docker.internal megahed.tail6c6fc1.ts.net"
    echo "NEXTCLOUD_ADMIN_NAME=$NC_NAME"
    echo "NEXTCLOUD_ADMIN_EMAIL=$NC_EMAIL"
  } > "$DEST/.env"
  chmod 600 "$DEST/.env"
  echo "new install: port $PORT, secrets in $DEST/.env"
fi

# 3. start it, then wait for the first install to answer
docker compose --project-directory "$DEST" up -d
. "$DEST/.env"
for i in $(seq 1 60); do curl -fsS "http://127.0.0.1:$NC_PORT/status.php" >/dev/null 2>&1 && break; sleep 5; done

# 4. his account: created by the install, or made now if an earlier run used "admin"
occ() { docker compose --project-directory "$DEST" exec -T -u www-data app php occ "$@"; }
NC_PASS="$NEXTCLOUD_ADMIN_PASSWORD"
for try in 1 2 3 4 5; do
  occ user:info "$NC_USER" >/dev/null 2>&1 && break
  if occ user:info admin >/dev/null 2>&1; then
    docker compose --project-directory "$DEST" exec -T -e NC_PASS="$NC_PASS" -u www-data app \
      php occ user:add --password-from-env --display-name="$NC_NAME" --email="$NC_EMAIL" -g admin "$NC_USER" </dev/null >/dev/null && break
  fi
  sleep 20
done
# his name and email on the account, whether the install or this script made it
occ user:setting "$NC_USER" settings email "$NC_EMAIL" >/dev/null 2>&1 || true
curl -fsS -u "$NC_USER:$NC_PASS" -H 'OCS-APIRequest: true' -X PUT \
  "http://127.0.0.1:$NC_PORT/ocs/v2.php/cloud/users/$NC_USER" \
  --data-urlencode key=displayname --data-urlencode value="$NC_NAME" >/dev/null 2>&1 || true
# if an earlier run installed as "admin", anything uploaded under it moves to his account
if [ "$NC_USER" != admin ] && occ user:info admin >/dev/null 2>&1; then
  occ files:transfer-ownership admin "$NC_USER" >/dev/null 2>&1 || true
fi

# 5. an app password for the app, for his account (never the password he signs in with)
OLD_PASS=$(grep -E '^NEXTCLOUD_APP_PASSWORD=' "$APP/.env" 2>/dev/null | cut -d= -f2- || true)
OLD_URL=$(grep -E '^NEXTCLOUD_URL=' "$APP/.env" 2>/dev/null | cut -d= -f2- || true)
OLD_USER=$(grep -E '^NEXTCLOUD_USER=' "$APP/.env" 2>/dev/null | cut -d= -f2- || true)
if [ -n "$OLD_PASS" ] && [ "$OLD_URL" = "http://host.docker.internal:$NC_PORT" ] && [ "$OLD_USER" = "$NC_USER" ]; then
  APP_PASS=$OLD_PASS
else
  APP_PASS=""
  for try in 1 2 3 4 5; do
    APP_PASS=$(docker compose --project-directory "$DEST" exec -T -e NC_PASS="$NC_PASS" -u www-data app \
      php occ user:auth-tokens:add --name="Megahed's Home" --password-from-env "$NC_USER" 2>/dev/null \
      | grep -o 'app password: .*' | sed 's/app password: //' | tr -d '\r' | tail -1 || true)
    [ -n "$APP_PASS" ] && break
    sleep 20
  done
fi
if [ -z "$APP_PASS" ]; then echo "could not create the app password; wait a minute and run this again"; exit 1; fi

# 6. point the app at it and rebuild
cd "$APP"
[ -f .env ] || { echo "no .env in $APP: run the app's setup first"; exit 1; }
sed -i '/^NEXTCLOUD_/d' .env
{
  echo "NEXTCLOUD_URL=http://host.docker.internal:$NC_PORT"
  echo "NEXTCLOUD_USER=$NC_USER"
  echo "NEXTCLOUD_APP_PASSWORD=$APP_PASS"
  echo "NEXTCLOUD_DIR=MegahedsHome"
} >> .env
docker compose up -d --build

echo
echo "Nextcloud: http://$(hostname -I | awk '{print $1}'):$NC_PORT"
echo "over tailscale: http://$(tailscale ip -4 2>/dev/null | head -1):$NC_PORT"
echo "sign in as: $NC_USER  (password in $DEST/.env)"
