# نكلاود للبيت

الملفات (أوراق المدرسة، الفواتير، الضمانات) بتتخزن هنا، والبرنامج بيبقى الواجهة اللي تفتحها منها.
نكلاود ليه قاعدة بيانات لوحده وفوليوم لوحده، ومش بيتشارك مع برنامج البيت في أي حاجة غير الشبكة بتاعة السيرفر.

## أمر واحد يعمله كله

شغّله على السيرفر بعد `git pull` (الملفات جوه الريبو في `deploy/nextcloud`). آمن إنك تشغّله تاني: بيسيب البورت والباسوردات اللي اتعملت، ومش بيعمل توكن جديد لو الموجود شغال.

```bash
sudo bash -s <<'BLOCK'
set -euo pipefail
SRC=/opt/megaheds-home/deploy/nextcloud
DEST=/opt/megaheds-nextcloud
APP=/opt/megaheds-home

# 1. ملفات الستاك من الريبو
mkdir -p "$DEST"
cp "$SRC/docker-compose.yml" "$DEST/docker-compose.yml"
cp "$SRC/backup.sh" "$DEST/backup.sh"; chmod +x "$DEST/backup.sh"

# 2. بورت فاضي (8080 برنامج البيت، 443 البورتفوليو) وأسرار جديدة أول مرة بس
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
  echo "تثبيت جديد: البورت $PORT، والأسرار في $DEST/.env"
fi

# 3. شغّله
docker compose --project-directory "$DEST" up -d
. "$DEST/.env"
for i in $(seq 1 60); do curl -fsS "http://127.0.0.1:$NC_PORT/status.php" >/dev/null 2>&1 && break; sleep 5; done

# 4. توكن للبرنامج (باسورد تطبيق، مش باسورد الأدمن)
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
if [ -z "$APP_PASS" ]; then echo "معرفتش أعمل توكن للبرنامج. استنى دقيقة وشغّل الأمر تاني."; exit 1; fi

# 5. البرنامج يشوفه، وبعدها rebuild
cd "$APP"
sed -i '/^NEXTCLOUD_/d' .env
{
  echo "NEXTCLOUD_URL=http://host.docker.internal:$NC_PORT"
  echo "NEXTCLOUD_USER=$NEXTCLOUD_ADMIN_USER"
  echo "NEXTCLOUD_APP_PASSWORD=$APP_PASS"
  echo "NEXTCLOUD_DIR=MegahedsHome"
} >> .env
docker compose up -d --build

echo
echo "نكلاود: http://$(hostname -I | awk '{print $1}'):$NC_PORT"
echo "على تيلسكيل: http://$(tailscale ip -4 2>/dev/null | head -1):$NC_PORT"
echo "الأدمن: $NEXTCLOUD_ADMIN_USER والباسورد في $DEST/.env"
BLOCK
```

بعدها افتح البرنامج → العادات → الملفات، والشاشة هتشتغل.

## الأرقام اللي بتفرق

| السؤال | الجواب |
| --- | --- |
| البورت | أول بورت فاضي من 8081 وطالع (8080 محجوز لبرنامج البيت، 443 للبورتفوليو، وتيلسكيل فانل بيستخدم 443/8443). الرقم النهائي في `NC_PORT` جوه `/opt/megaheds-nextcloud/.env`. |
| البيانات فين | فوليومين: `megaheds-nextcloud_nextcloud` (الملفات + التثبيت) و`megaheds-nextcloud_db` (قاعدة البيانات)، تحت `/var/lib/docker/volumes/`. مفيش حاجة جوه الكونتينر نفسه. |
| المساحة | حوالي ٢ جيجا قبل أي ملف (الصور + التثبيت)، وبعد كده كل ملف بحجمه. خلي فاضي ٢٠ جيجا على الأقل. |
| بعد إعادة تشغيل السيرفر | `restart: unless-stopped` على الكونتينرين، فبيرجعوا لوحدهم مع Docker. البيانات في الفوليومز، مش بتضيع. |
| النسخ الاحتياطي | `sudo /opt/megaheds-nextcloud/backup.sh` بيعمل دامب للداتابيز وtar للفوليوم في `/var/backups/megaheds-nextcloud`. النسخة بتاعة البرنامج (`/api/export`) فيها فهرس الملفات بس، مش الملفات نفسها، فخد الاتنين مع بعض. |

## ملاحظات

- `NC_BIND=0.0.0.0` يعني نكلاود مفتوح على شبكة البيت وعلى تيلسكيل. لو عايزه للسيرفر والبرنامج بس: خليه `127.0.0.1` في `.env` و`docker compose up -d` تاني.
- نكلاود مش منشور على الإنترنت، ولا على تيلسكيل فانل. الوصول من بره البيت محتاج تيلسكيل.
- `docker compose pull` بيجيب نسخة نكلاود أحدث، وده بيعمل ترقية لوحدها لما الكونتينر يقوم. خد نسخة احتياطية الأول.
