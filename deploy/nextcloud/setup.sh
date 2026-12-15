#!/usr/bin/env bash
# Nextcloud for Megahed's Home, in one go. Run it with sudo from anywhere:
#   sudo bash /opt/megaheds-home/deploy/nextcloud/setup.sh
# It puts Nextcloud on port 80 at http://192.168.100.8, gives the app a token of its own for the
# account, points the app's .env at it, rebuilds the app, and then checks the whole path.
# Safe to run again, including after a run that died halfway: it keeps the secrets and the files
# it already made, and it repairs the .env it wrote.
set -euo pipefail
SRC=$(cd "$(dirname "$0")" && pwd)
APP=$(cd "$SRC/../.." && pwd)
DEST=/opt/megaheds-nextcloud
# the account he signs in with; the app gets its own app password for this same account
NC_USER=mohamed
NC_NAME="Mohamed Megahed"
NC_EMAIL="muhamed.mojahed@gmail.com"
# port 80 and the address his desktop client already knows
NC_PORT_DEFAULT=80
NC_HOST=192.168.100.8
NC_TS=megahed.tail6c6fc1.ts.net
say() { printf '\n== %s\n' "$*"; }

# Read one value out of an .env without running the file. Values are written quoted; the quotes
# come off here. Nothing in .env is ever sourced, so a name with a space can't run as a command.
envval() {
  [ -f "$DEST/.env" ] || return 0
  sed -n "s/^$1=//p" "$DEST/.env" | tail -1 | sed -e 's/^"//' -e 's/"$//'
}
# one place that writes the file, so every value is quoted the same way
write_env() {
  umask 077
  {
    printf 'NC_PORT="%s"\n' "$NC_PORT"
    printf 'NC_BIND="%s"\n' "$NC_BIND"
    printf 'MYSQL_ROOT_PASSWORD="%s"\n' "$MYSQL_ROOT_PASSWORD"
    printf 'MYSQL_PASSWORD="%s"\n' "$MYSQL_PASSWORD"
    printf 'NEXTCLOUD_ADMIN_USER="%s"\n' "$NC_USER"
    printf 'NEXTCLOUD_ADMIN_PASSWORD="%s"\n' "$NEXTCLOUD_ADMIN_PASSWORD"
    printf 'NEXTCLOUD_ADMIN_NAME="%s"\n' "$NC_NAME"
    printf 'NEXTCLOUD_ADMIN_EMAIL="%s"\n' "$NC_EMAIL"
    printf 'NEXTCLOUD_TRUSTED_DOMAINS="%s"\n' "$TRUSTED"
  } > "$DEST/.env"
  chmod 600 "$DEST/.env"
}

# 1. port 80 has to be free, unless it is our own Nextcloud from an earlier run
NC_PORT=$(envval NC_PORT); NC_PORT=${NC_PORT:-$NC_PORT_DEFAULT}
if ss -ltn | awk '{print $4}' | grep -qE "[:.]${NC_PORT}\$"; then
  if ! sudo docker ps --format '{{.Names}}' | grep -q '^megaheds-nextcloud-app'; then
    echo "البورت $NC_PORT واخده حاجة تانية:"
    ss -ltnp | grep -E "[:.]${NC_PORT}\b" || true
    echo "وقّف اللي واخده (مش من ستاك البيت) وشغّل السكربت تاني."
    exit 1
  fi
fi

# 2. the stack files, from the repo he already pulls
mkdir -p "$DEST"
cp "$SRC/docker-compose.yml" "$DEST/docker-compose.yml"
cp "$SRC/backup.sh" "$DEST/backup.sh"; chmod +x "$DEST/backup.sh"

# 3. secrets and settings. First run makes them; a later run keeps exactly what is there, so the
# database and the account stay the same. A file left half-written by a failed run is rewritten
# whole, quoted.
NC_BIND=$(envval NC_BIND); NC_BIND=${NC_BIND:-0.0.0.0}
MYSQL_ROOT_PASSWORD=$(envval MYSQL_ROOT_PASSWORD)
MYSQL_PASSWORD=$(envval MYSQL_PASSWORD)
NEXTCLOUD_ADMIN_PASSWORD=$(envval NEXTCLOUD_ADMIN_PASSWORD)
TRUSTED=$(envval NEXTCLOUD_TRUSTED_DOMAINS)
TRUSTED=${TRUSTED:-localhost 127.0.0.1 host.docker.internal $NC_HOST $NC_TS megahed}
missing=""
for k in MYSQL_ROOT_PASSWORD MYSQL_PASSWORD NEXTCLOUD_ADMIN_PASSWORD; do
  eval "v=\$$k"
  [ -n "$v" ] || missing="$missing $k"
done
if [ -n "$missing" ]; then
  # a missing secret is only safe to invent on a machine with no Nextcloud data yet: on a machine
  # that already has the database, a new password would lock the app out of its own data
  if [ -f "$DEST/.env" ] && sudo docker volume ls --format '{{.Names}}' | grep -q 'megaheds-nextcloud_db'; then
    echo "في $DEST/.env قيم ناقصة:$missing — والستاك فيه بيانات بالفعل."
    echo "مش هعمل قيم جديدة عشان مش أقطع الداتابيز. هات القيم الناقصة من نسخة .env القديمة أو من نسخة احتياطية."
    exit 1
  fi
  [ -n "$MYSQL_ROOT_PASSWORD" ] || MYSQL_ROOT_PASSWORD=$(openssl rand -hex 24)
  [ -n "$MYSQL_PASSWORD" ] || MYSQL_PASSWORD=$(openssl rand -hex 24)
  [ -n "$NEXTCLOUD_ADMIN_PASSWORD" ] || NEXTCLOUD_ADMIN_PASSWORD=$(openssl rand -base64 24 | tr -dc 'A-Za-z0-9' | cut -c1-20)
fi
if [ -f "$DEST/.env" ]; then say "في ستاك على البورت $NC_PORT، كمّلنا عليه"; else say "تثبيت جديد على http://$NC_HOST"; fi
write_env

# 4. start it and wait for the first install to answer (the first run takes a few minutes)
say "بنشغّل نكلاود وبنستنى التثبيت"
sudo docker compose --project-directory "$DEST" up -d
up=0
for _ in $(seq 1 90); do
  if curl -fsS "http://127.0.0.1:$NC_PORT/status.php" >/dev/null 2>&1; then up=1; break; fi
  sleep 5
done
[ "$up" = 1 ] || { echo "نكلاود مفتحش في ٧ دقايق. شوف: sudo docker compose --project-directory $DEST logs --tail 40 app"; exit 1; }

# 5. his account: the install makes it, this covers an earlier run that made "admin" instead
occ() { sudo docker compose --project-directory "$DEST" exec -T -u www-data app php occ "$@"; }
NC_PASS="$NEXTCLOUD_ADMIN_PASSWORD"
for _ in 1 2 3 4 5; do
  occ user:info "$NC_USER" >/dev/null 2>&1 && break
  if occ user:info admin >/dev/null 2>&1; then
    sudo docker compose --project-directory "$DEST" exec -T -e NC_PASS="$NC_PASS" -u www-data app \
      php occ user:add --password-from-env --display-name="$NC_NAME" --email="$NC_EMAIL" -g admin "$NC_USER" </dev/null >/dev/null && break
  fi
  sleep 15
done
occ user:info "$NC_USER" >/dev/null 2>&1 || { echo "الحساب $NC_USER مش موجود. شوف الـ logs."; exit 1; }
occ user:setting "$NC_USER" settings email "$NC_EMAIL" >/dev/null 2>&1 || true
# the display name is what he sees in the browser and in the desktop client; the install names the
# account after the login id, so it is set through the provisioning API (admin credentials)
curl -fsS -u "$NC_USER:$NC_PASS" -H 'OCS-APIRequest: true' -X PUT \
  "http://127.0.0.1:$NC_PORT/ocs/v2.php/cloud/users/$NC_USER" \
  --data-urlencode key=displayname --data-urlencode value="$NC_NAME" >/dev/null 2>&1 || true
if [ "$NC_USER" != admin ] && occ user:info admin >/dev/null 2>&1; then
  occ files:transfer-ownership admin "$NC_USER" >/dev/null 2>&1 || true
fi

# 6. an app password for the app alone, so the account password is never in the app's .env.
# occ prints it as two lines ("app password:" then the token); it is never echoed here.
say "بنعمل توكن للبرنامج"
APP_PASS=""
for _ in 1 2 3 4 5; do
  OUT=$(sudo docker compose --project-directory "$DEST" exec -T -e NC_PASS="$NC_PASS" -u www-data app \
    php occ user:auth-tokens:add --name="Megahed's Home" --password-from-env "$NC_USER" 2>&1 || true)
  APP_PASS=$(printf '%s\n' "$OUT" | tr -d '\r' | awk '/^app password:$/{getline; print; exit}')
  [ -n "$APP_PASS" ] && break
  sleep 15
done
if [ -z "$APP_PASS" ]; then
  echo "مقدرتش أعمل التوكن. جرّب تاني بعد دقيقة؛ لو فضل، ابعتلي اللي بيطلع من:"
  echo "sudo docker compose --project-directory $DEST exec -T -u www-data app php occ user:auth-tokens:list $NC_USER"
  exit 1
fi

# 7. point the app at it, rebuild, and check the path the files screen actually uses
say "بنوصّل البرنامج بنكلاود"
cd "$APP"
[ -f .env ] || { echo "مفيش .env في $APP: ظبط البرنامج الأول."; exit 1; }
sed -i '/^NEXTCLOUD_/d' .env
{
  printf 'NEXTCLOUD_URL="http://%s"\n' "$NC_HOST"
  printf 'NEXTCLOUD_USER="%s"\n' "$NC_USER"
  printf 'NEXTCLOUD_APP_PASSWORD="%s"\n' "$APP_PASS"
  printf 'NEXTCLOUD_DIR="%s"\n' "MegahedsHome"
} >> .env
chmod 600 .env
sudo docker compose up -d --build
say "بنفحص الاتصال من جوه البرنامج"
sudo docker compose exec -T app node scripts/nc-check.mjs || true

echo
echo "نكلاود: http://$NC_HOST"
echo "من تيلسكيل: http://$NC_TS"
echo "تدخل بـ: $NC_USER — الباسورد: sudo grep NEXTCLOUD_ADMIN_PASSWORD $DEST/.env"
echo "بيانات نكلاود في فوليومز دوكر (nextcloud + db)، والنسخة الاحتياطية: sudo $DEST/backup.sh"
