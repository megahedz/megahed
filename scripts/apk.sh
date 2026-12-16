#!/usr/bin/env bash
# One command for the whole cycle: pull, bring the stack up, build the Android image, build the APK,
# and print the link to download it. Stops at the first thing that fails and says what it was.
set -euo pipefail
cd "$(dirname "$0")/.."

step() { echo; echo "== $* =="; }
die() { echo "وقفت: $*"; exit 1; }

step "١/٤ سحب آخر كود"
git pull --ff-only || die "git pull فشل (فيه تغييرات محلية؟)"

step "٢/٤ تشغيل البرنامج (الويب + سيرفر ملفات الـ APK)"
docker compose up -d --build || die "docker compose فشل"

step "٣/٤ بناء صورة الأندرويد"
docker build -f deploy/android/Dockerfile -t mh-android . || die "بناء صورة الأندرويد فشل"

step "٤/٤ بناء الـ APK"
docker run --rm -v "$PWD":/src mh-android || die "بناء الـ APK فشل"

APK=$(ls -t android/build/megaheds-home-*.apk 2>/dev/null | head -1 || true)
[ -n "$APK" ] || die "مفيش APK اتطلع في android/build"

NAME=$(basename "$APK")
SIZE=$(stat -c %s "$APK")
BIND=${APK_BIND:-192.168.100.8}
PORT=${APK_PORT:-8091}

echo
echo "الملف:  $NAME"
echo "الحجم:  $SIZE بايت"
echo "نزّله:  http://$BIND:$PORT/$NAME"
echo
echo "بعد التثبيت اتأكد إن رقم البناء في التطبيق هو نفسه اللي في اسم الملف."
