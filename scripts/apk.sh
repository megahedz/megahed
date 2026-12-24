#!/usr/bin/env bash
# One command for the whole cycle: pull, bring the stack up, build the Android image, build the APK,
# and print the link to download it. Stops at the first thing that fails and says what it was.
set -euo pipefail
cd "$(dirname "$0")/.."

step() { echo; echo "== $* =="; }
die() { echo "وقفت: $*"; exit 1; }

# نفس القفل اللي النشر الاتوماتيكي بياخده: البناء والنشر ما يشتغلوش في نفس اللحظة
exec 9>/tmp/megaheds-home-deploy.lock
flock -w 900 9 || die "فيه نشر شغال دلوقتي، استنى دقيقة وجرب تاني"

step "١/٤ سحب آخر كود"
git pull --ff-only || die "git pull فشل (فيه تغييرات محلية؟)"

step "٢/٤ تشغيل البرنامج (الويب + سيرفر ملفات الـ APK)"
docker compose up -d --build || die "docker compose فشل"

step "٣/٤ بناء صورة الأندرويد"
docker build -f deploy/android/Dockerfile -t mh-android . || die "بناء صورة الأندرويد فشل"

step "٤/٤ بناء الـ APK"
# الحاوية مفيهاش git، فبنمرّر رقم الكوميت من هنا عشان رقم البناء جوه التطبيق يبقى له معنى
SHA=$(git rev-parse --short HEAD 2>/dev/null || echo nogit)
# الباسورد والبصمة ورقم البناء من deploy/apk-key.sh: المفتاح مش بيتعمل هنا
if ! keyout=$(MH_APP_DIR="$PWD" bash deploy/apk-key.sh); then die "البناء وقف عند مفتاح التوقيع (السبب فوق)"; fi
eval "$keyout"
# بنبني بنفس المستخدم اللي شغّل السكربت (مش root) عشان ملفات android/build تفضل ملكه
# والبناء الجاي (والـ autodeploy) يقدر يكتب فيها من غير Permission denied.
docker run --rm --user "$(id -u):$(id -g)" -e HOME=/tmp \
  -v "$PWD":/src -v "$PWD/android/keys":/src/android/keys:ro \
  -e BUILD_SHA="$SHA" -e BUILD_CODE="$BUILD_CODE" \
  -e MH_KEY_PASS="$MH_KEY_PASS" -e MH_CERT_SHA256="$MH_CERT_SHA256" \
  mh-android || die "بناء الـ APK فشل"

# الـ mount بيتأكد إن السيرفر شايف الملف الجديد
docker compose restart apk >/dev/null 2>&1 || true

APK=$(ls -t android/build/megaheds-home-*.apk 2>/dev/null | head -1 || true)
[ -n "$APK" ] || die "مفيش APK اتطلع في android/build"

NAME=$(basename "$APK")
SIZE=$(stat -c %s "$APK")
# نفس اللي deploy/apk-autobuild.sh بيكتبه: البرنامج بيقرا منه رقم البناء وبصمة المفتاح
printf '{"file":"%s","sha":"%s","code":%s,"size":%s,"cert":"%s","built_at":"%s"}\n' \
  "$NAME" "$SHA" "$BUILD_CODE" "$SIZE" "$MH_CERT_SHA256" "$(date -Iseconds)" > android/build/latest.json
BIND=${APK_BIND:-192.168.100.8}
PORT=${APK_PORT:-8091}

echo
echo "الملف:  $NAME"
echo "الحجم:  $SIZE بايت"
echo "نزّله:  http://$BIND:$PORT/$NAME"
# نتأكد إن اللينك بيرجّع الملف فعلاً، مش قايمة فاضية
if python3 - "$BIND" "$PORT" "$NAME" <<'PYCHK'
import sys, urllib.request
bind, port, name = sys.argv[1], sys.argv[2], sys.argv[3]
try:
    with urllib.request.urlopen(f"http://{bind}:{port}/{name}", timeout=5) as r:
        size = len(r.read())
    print(f"السيرفر بيرجّع الملف ({size} بايت)")
    sys.exit(0 if size > 10000 else 1)
except Exception as e:
    print(f"السيرفر مش بيرجّع الملف: {e}")
    sys.exit(1)
PYCHK
then :; else echo "تنبيه: اللينك مش شغال — شغّل: docker compose up -d apk"; fi

echo
echo "بعد التثبيت اتأكد إن رقم البناء في التطبيق هو نفسه اللي في اسم الملف."
