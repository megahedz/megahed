#!/usr/bin/env bash
# Rotate the three secrets of the Nextcloud stack: the MariaDB root password, the database password
# the Nextcloud app uses, and the Nextcloud admin password. Run it with sudo:
#   sudo bash /opt/megaheds-home/deploy/nextcloud/rotate-secrets.sh
# Nothing here prints a secret. Both sides are changed together (the password in config.php, then
# the one inside MariaDB), so the database can never lock Nextcloud out of its own data. If a step
# fails it says how to put it back:
#   sudo bash /opt/megaheds-home/deploy/nextcloud/rotate-secrets.sh --rollback
set -euo pipefail
DEST=/opt/megaheds-nextcloud
ENVF="$DEST/.env"
BAKF="$DEST/.env.before-rotate"
NC_USER=mohamed
MODE=${1:-rotate}
say() { printf '\n== %s\n' "$*"; }
die() { printf '\n✗ %s\n' "$*"; exit 1; }

envval() { # $1 file, $2 key: read one value without running the file
  local f=$1 k=$2
  [ -f "$f" ] || return 0
  sed -n "s/^$k=//p" "$f" | tail -1 | sed -e 's/^"//' -e 's/"$//'
}
write_env() { # writes the .env from the variables the caller set, every value quoted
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
  } > "$ENVF.new"
  chmod 600 "$ENVF.new"
  mv "$ENVF.new" "$ENVF"          # atomic: the file is either the old one or the new one
}
load_env() { # $1 file to read from
  NC_PORT=$(envval "$1" NC_PORT); NC_PORT=${NC_PORT:-80}
  NC_BIND=$(envval "$1" NC_BIND); NC_BIND=${NC_BIND:-0.0.0.0}
  MYSQL_ROOT_PASSWORD=$(envval "$1" MYSQL_ROOT_PASSWORD)
  MYSQL_PASSWORD=$(envval "$1" MYSQL_PASSWORD)
  NEXTCLOUD_ADMIN_PASSWORD=$(envval "$1" NEXTCLOUD_ADMIN_PASSWORD)
  NC_NAME=$(envval "$1" NEXTCLOUD_ADMIN_NAME); NC_NAME=${NC_NAME:-Mohamed Megahed}
  NC_EMAIL=$(envval "$1" NEXTCLOUD_ADMIN_EMAIL)
  TRUSTED=$(envval "$1" NEXTCLOUD_TRUSTED_DOMAINS)
  TRUSTED=${TRUSTED:-localhost 127.0.0.1 host.docker.internal 192.168.100.8 megahed.tail6c6fc1.ts.net megahed}
}
occ() { sudo docker compose --project-directory "$DEST" exec -T -u www-data app php occ "$@"; }
# SQL inside the database container; the password goes through the environment, never the command line
sql() { sudo docker compose --project-directory "$DEST" exec -T -e MYSQL_PWD="$1" db mariadb -u root -e "$2"; }
set_db_passwords() { # $1 password in use now, $2 new root, $3 new nextcloud
  sql "$1" "ALTER USER IF EXISTS 'root'@'localhost' IDENTIFIED BY '$2';
            ALTER USER IF EXISTS 'root'@'%' IDENTIFIED BY '$2';
            ALTER USER IF EXISTS 'nextcloud'@'localhost' IDENTIFIED BY '$3';
            ALTER USER IF EXISTS 'nextcloud'@'%' IDENTIFIED BY '$3';" >/dev/null
}
# Nextcloud keeps the database password in its own config.php, written at install time; changing it
# only inside MariaDB would lock Nextcloud out. occ does it, and if occ cannot start because the two
# sides already disagree, the file is edited directly. Both paths are idempotent.
set_cfg_dbpass() {
  local v=$1
  if occ config:system:set dbpassword --value="$v" >/dev/null 2>&1; then return 0; fi
  printf "s|'dbpassword' => '[^']*'|'dbpassword' => '%s'|\n" "$v" \
    | sudo docker compose --project-directory "$DEST" exec -T -u www-data app \
        sh -c 'cat > /tmp/dbp.sed && sed -i -f /tmp/dbp.sed /var/www/html/config/config.php && rm -f /tmp/dbp.sed'
}
set_admin_password() { # $1 the password to put on the account
  sudo docker compose --project-directory "$DEST" exec -T -e NC_PASS="$1" -u www-data app \
    php occ user:resetpassword --password-from-env "$NC_USER" >/dev/null 2>&1
}
wait_for_nextcloud() {
  local up=0
  for _ in $(seq 1 90); do
    if curl -fsS "http://127.0.0.1:$NC_PORT/status.php" >/dev/null 2>&1; then up=1; break; fi
    sleep 5
  done
  [ "$up" = 1 ]
}
check_app() {
  sudo docker compose --project-directory /opt/megaheds-home exec -T app node scripts/nc-check.mjs
}

[ -f "$ENVF" ] || die "مفيش $ENVF. ده مش سيرفر فيه ستاك نكلاود."
sudo docker compose --project-directory "$DEST" ps --status running --format '{{.Service}}' | grep -qx db \
  || die "قاعدة بيانات نكلاود مش شغالة. شغّل الستاك الأول: sudo docker compose --project-directory $DEST up -d"

if [ "$MODE" = "--rollback" ]; then
  # ---------------- put the previous secrets back ----------------
  [ -f "$BAKF" ] || die "مفيش نسخة قديمة ($BAKF)، مفيش حاجة أرجعها."
  say "بنرجّع الأسرار اللي كانت قبل آخر تدوير"
  CUR_ROOT=$(envval "$ENVF" MYSQL_ROOT_PASSWORD)
  load_env "$BAKF"                       # the target values are the ones in the backup
  AUTH_ROOT=""
  if sql "$CUR_ROOT" 'SELECT 1' >/dev/null 2>&1; then AUTH_ROOT=$CUR_ROOT; fi
  if [ -z "$AUTH_ROOT" ] && sql "$MYSQL_ROOT_PASSWORD" 'SELECT 1' >/dev/null 2>&1; then AUTH_ROOT=$MYSQL_ROOT_PASSWORD; fi
  [ -n "$AUTH_ROOT" ] || die "مش قادر أدخل على الداتابيز لا بالباسورد الحالي ولا بالقديم. ادخل بإيدك: sudo docker compose --project-directory $DEST exec db mariadb -u root -p"
  set_cfg_dbpass "$MYSQL_PASSWORD" || die "فشل تعديل config.php أثناء الرجوع."
  set_db_passwords "$AUTH_ROOT" "$MYSQL_ROOT_PASSWORD" "$MYSQL_PASSWORD" || die "فشل تغيير باسورد الداتابيز أثناء الرجوع."
  set_admin_password "$NEXTCLOUD_ADMIN_PASSWORD" || echo "  ! مقدرتش أرجّع باسورد الحساب (occ مش راد). الباقي رجع."
  write_env
  sudo docker compose --project-directory "$DEST" up -d >/dev/null
  wait_for_nextcloud || die "نكلاود مفتحش بعد الرجوع. شوف: sudo docker compose --project-directory $DEST logs --tail 40 app"
  say "رجع"
  echo "  ✓ config.php وقاعدة البيانات و .env رجعوا للقيم اللي كانت قبل التدوير"
  echo "  ✓ الستاك شغال على البورت $NC_PORT"
  exit 0
fi

# ---------------- preflight: the .env we have must be the one the database accepts ----------------
OLD_ROOT=$(envval "$ENVF" MYSQL_ROOT_PASSWORD)
OLD_DB=$(envval "$ENVF" MYSQL_PASSWORD)
[ -n "$OLD_ROOT" ] || die "MYSQL_ROOT_PASSWORD فاضي في $ENVF"
sql "$OLD_ROOT" 'SELECT 1' >/dev/null 2>&1 \
  || die "الباسورد اللي في .env مش مقبول من الداتابيز، يعني تدوير سابق وقف في النص. شغّل: sudo bash $0 --rollback"

# ---------------- new values ----------------
NEW_ROOT=$(openssl rand -hex 24)
NEW_DB=$(openssl rand -hex 24)
NEW_ADMIN=$(openssl rand -base64 24 | tr -dc 'A-Za-z0-9' | cut -c1-20)
[ -n "$NEW_ROOT" ] && [ -n "$NEW_DB" ] && [ -n "$NEW_ADMIN" ] || die "مقدرتش أولّد قيم جديدة (openssl)."

# the current file is the rollback point; exactly one is kept, the most recent
umask 077
cp "$ENVF" "$BAKF"; chmod 600 "$BAKF"
say "اتحفظت نسخة من الإعدادات القديمة في $BAKF (مفيش أي قيمة مطبوعة في أي مكان)"

load_env "$ENVF"
MYSQL_ROOT_PASSWORD=$NEW_ROOT
MYSQL_PASSWORD=$NEW_DB
NEXTCLOUD_ADMIN_PASSWORD=$NEW_ADMIN
write_env
echo "  ✓ .env اتكتب بالقيم الجديدة (كلها بين علامات تنصيص، والملف 600)"

# ---------------- change both sides, in the order that can't lock anything out ----------------
# config.php first: Nextcloud still reaches the database with the old password at that moment, and
# occ can run. Then the password inside MariaDB, and the two agree again within a second.
say "بنحدّث باسورد الداتابيز في إعدادات نكلاود"
if ! set_cfg_dbpass "$NEW_DB"; then
  load_env "$BAKF"; write_env
  die "فشل تعديل config.php، ورجّعت .env زي ما كان. مفيش حاجة اتغيرت في الداتابيز."
fi
echo "  ✓ config.php بقى على الباسورد الجديد"

say "بنغيّر باسورد قاعدة البيانات جوه السيرفر (ALTER USER)"
if ! set_db_passwords "$OLD_ROOT" "$NEW_ROOT" "$NEW_DB"; then
  set_cfg_dbpass "$OLD_DB" || true
  load_env "$BAKF"; write_env
  die "فشل تغيير باسورد الداتابيز، ورجّعت config.php و.env زي ما كانوا. الداتابيز لسه على القديم، فمفيش حاجة اتكسرت."
fi
sql "$NEW_ROOT" 'SELECT 1' >/dev/null 2>&1 \
  || die "الداتابيز مش بتقبل الباسورد الجديد للروت. الرجوع: sudo bash $0 --rollback"
if sudo docker compose --project-directory "$DEST" exec -T -e MYSQL_PWD="$NEW_DB" db mariadb -u nextcloud nextcloud -e 'SELECT 1' >/dev/null 2>&1; then
  echo "  ✓ باسورد root وباسورد مستخدم nextcloud اتغيروا في الداتابيز، والاتنين متأكدين"
else
  echo "  ! باسورد root اتغير، بس مستخدم nextcloud مش بيرد على الجديد. كمّل وشوف الفحص في الآخر"
fi

say "بنغيّر باسورد حساب $NC_USER في نكلاود"
set_admin_password "$NEW_ADMIN" \
  || die "فشل تغيير باسورد الحساب. الداتابيز وconfig.php و.env كلهم على الجديد، يعني الستاك متسق. جرّب تاني: sudo bash $0، أو ارجع: sudo bash $0 --rollback"
echo "  ✓ باسورد $NC_USER اتغير (تقراه من .env، مش من الشاشة)"

say "بنعيد تشغيل الستاك بالأسرار الجديدة"
sudo docker compose --project-directory "$DEST" up -d >/dev/null
wait_for_nextcloud || die "نكلاود مفتحش بعد إعادة التشغيل. شوف: sudo docker compose --project-directory $DEST logs --tail 40 app. الرجوع: sudo bash $0 --rollback"
echo "  ✓ نكلاود شغال على البورت $NC_PORT بالقيم الجديدة"

say "بنفحص الاتصال من جوه البرنامج بنفس المسار اللي شاشة الملفات بتستخدمه"
if check_app; then
  echo "  ✓ البرنامج بيوصل نكلاود ويكتب ويقرا ويمسح"
else
  die "البرنامج مش قادر يوصل نكلاود بالتوكن الحالي. شوف السطور اللي فوق. الرجوع: sudo bash $0 --rollback"
fi

cat <<TXT

تم. الأسرار التلاتة اتغيرت، ومفيش أي واحدة منهم اتطبعت على الشاشة ولا في أي شات.
- باسورد حساب نكلاود الجديد: sudo grep NEXTCLOUD_ADMIN_PASSWORD $ENVF
- باسورد التطبيق اللي البرنامج بيستخدمه ما اتغيرش، فشاشة الملفات زي ما هي.
- برنامج نكلاود على الديسكتوب هيسأل على الباسورد الجديد أول مزامنة، هاته من الأمر اللي فوق.
- لو أي حاجة باظت بعد كده: sudo bash $0 --rollback
TXT
