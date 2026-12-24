#!/usr/bin/env bash
# Megahed's Home - one command to see if the deploy and the APK build are OK after a push to main.
#
#   bash deploy/check.sh
#
# It changes nothing, it only reads the same files that autodeploy.sh and apk-autobuild.sh write.
# Exit 0: everything is fine. Exit 1: something is stuck or failed, and the reason and the fix
# command are printed below it.
set -euo pipefail

APP_DIR=${MH_APP_DIR:-/opt/megaheds-home}
BRANCH=${MH_BRANCH:-main}
STATE=${XDG_STATE_HOME:-$HOME/.local/state}/megaheds-home
OUT_DIR=$APP_DIR/android/build
KEYS=$APP_DIR/android/keys

PROBLEMS=0
ok()   { echo "  ✓ $*"; }
bad()  { echo "  ✗ $*"; PROBLEMS=$((PROBLEMS + 1)); }
info() { echo "  - $*"; }

[ -d "$APP_DIR/.git" ] || { echo "✗ مش لاقي مستودع git في $APP_DIR — عدّل MH_APP_DIR أو شغّل الأمر من مكان المشروع"; exit 1; }
cd "$APP_DIR"
short() { git rev-parse --short "$1" 2>/dev/null || echo "${1:0:7}"; }

echo "== النشر (البرنامج على السيرفر) =="

fetch_ok=1
git fetch --quiet origin "$BRANCH" 2>/dev/null || fetch_ok=0
head=$(git rev-parse HEAD 2>/dev/null || echo '')
remote=$(git rev-parse "origin/$BRANCH" 2>/dev/null || echo '')
deployed=$(cat "$STATE/last-deploy" 2>/dev/null || echo '')
failed=$(cat "$STATE/failed-commit" 2>/dev/null || echo '')
prev=$(cat "$STATE/previous-commit" 2>/dev/null || echo '')
pause_file=$STATE/paused

# اللي الحاوية شغالة عليه فعلًا (نفس الطريقة اللي autodeploy.sh بيستخدمها)
running=''
if command -v docker >/dev/null 2>&1; then
  cid=$(docker compose ps -q app 2>/dev/null || true)
  if [ -n "$cid" ]; then
    running=$(docker exec "$cid" node -e 'process.stdout.write(process.env.MH_BUILD_SHA||"")' 2>/dev/null | tr -d '[:space:]' | cut -c1-40 || true)
  fi
fi

deploy_before=$PROBLEMS

info "المجلد:            $APP_DIR"
info "الفرع:             $BRANCH"
info "الكود على السيرفر: $( [ -n "$head" ] && echo "$(short "$head") - $(git log -1 --pretty=%s "$head")" || echo '?' )"
info "على GitHub:        $( [ -n "$remote" ] && echo "$(short "$remote") - $(git log -1 --pretty=%s "$remote" 2>/dev/null)" || echo '?' )"
deployed_s='لسه مفيش'; [ -n "$deployed" ] && deployed_s=$(short "$deployed")
info "آخر نشر ناجح:      $deployed_s"
info "الحاوية شغالة على: ${running:-مش بتقول (نسخة قديمة أو docker مش شغال)}"
[ -n "$prev" ] && info "اللي قبله للرجوع:  $(short "$prev")"

[ "$fetch_ok" = 1 ] || bad "مش عارف أجيب origin/$BRANCH من GitHub (الشبكة؟) — مش هعرف أتأكد إن main وصل"
if [ -f "$pause_file" ]; then
  bad "النشر متوقف مؤقتًا من $(cat "$pause_file") — رجّعه: bash $APP_DIR/deploy/autodeploy.sh resume"
fi
if [ -n "$failed" ]; then
  bad "الكوميت $(short "$failed") فشل قبل كده والتايمر مش هيعيده لوحده — شوف اللوج: bash $APP_DIR/deploy/autodeploy.sh log 40"
fi
dirty=$(git status --porcelain --untracked-files=no 2>/dev/null | head -n 5 || true)
if [ -n "$dirty" ]; then
  bad "فيه تعديلات محلية في ملفات متتبعة، فالنشر واقف: $(printf '%s' "$dirty" | tr '\n' ' ')"
fi
if [ -n "$remote" ] && [ -n "$deployed" ] && [ "$remote" != "$deployed" ]; then
  bad "لسه ماتنشرش: على GitHub $(short "$remote") وآخر نشر ناجح $(short "$deployed") — شغّل: bash $APP_DIR/deploy/autodeploy.sh"
fi
if [ -n "$remote" ] && [ "$head" != "$remote" ]; then
  bad "الكود على السيرفر $(short "$head") متأخر عن origin/$BRANCH $(short "$remote") — التايمر هيسحبه، أو: bash $APP_DIR/deploy/autodeploy.sh"
fi
if [ -n "$running" ] && [ -n "$head" ] && [ "$running" != "$(short "$head")" ]; then
  bad "الحاوية شغالة على $running مش $(short "$head") — يعيد البناء: bash $APP_DIR/deploy/autodeploy.sh"
fi
[ "$PROBLEMS" -eq "$deploy_before" ] && ok "النشر تمام"

echo
echo "== بناء الـ APK =="

apk_commit=$(cat "$STATE/apk-commit" 2>/dev/null || echo '')
apk_tree=$(cat "$STATE/apk-tree" 2>/dev/null || echo '')
android_tree=$(git rev-parse "$head:android" 2>/dev/null || echo '')
apk_error=$(cat "$STATE/apk-error" 2>/dev/null || echo '')
build_error=$(cat "$OUT_DIR/build-error.txt" 2>/dev/null || echo '')
apk_paused=$STATE/apk-paused
newest=$(ls -t "$OUT_DIR"/megaheds-home-*.apk 2>/dev/null | head -1 || true)

apk_info='لسه مفيش'
[ -n "$newest" ] && apk_info="$(basename "$newest") ($(stat -c %s "$newest") بايت)"
apk_commit_s='لسه مفيش'; [ -n "$apk_commit" ] && apk_commit_s=$(short "$apk_commit")
info "آخر APK اتبني من:  $apk_commit_s"
info "أحدث ملف APK:      $apk_info"

if [ -f "$pause_file" ]; then
  :   # already reported above; it stops the APK too
elif [ -f "$apk_paused" ]; then
  bad "بناء الـ APK متوقف مؤقتًا من $(cat "$apk_paused") — رجّعه: bash $APP_DIR/deploy/apk-autobuild.sh resume"
fi
if [ -n "$apk_error" ]; then
  bad "آخر بناء APK فشل: $apk_error"
fi
if [ -n "$build_error" ] && [ "$build_error" != "$apk_error" ]; then
  bad "بناء APK سايب خطأ في $OUT_DIR/build-error.txt: $build_error"
fi
if [ ! -f "$KEYS/mh.jks" ]; then
  bad "مفيش مفتاح توقيع في $KEYS/mh.jks — البناء هيقف لحد ما المفتاح القديم يرجع"
fi
if [ -n "$android_tree" ] && [ "$android_tree" != "$apk_tree" ]; then
  bad "android/ فيه تغيير ولسه ماتبناش APK جديد — استنى التايمر، أو: bash $APP_DIR/scripts/apk.sh"
fi
if [ -n "$android_tree" ] && [ -n "$apk_commit" ] && [ "$apk_commit" != "$head" ] && [ "$android_tree" = "$apk_tree" ]; then
  info "android/ زي ما هو من آخر APK؛ الـ APK القديم شغال مع الكود الجديد، بس رقم بنائه قديم."
fi
if [ -z "$apk_commit" ] && [ -z "$apk_error" ] && [ ! -f "$pause_file" ]; then
  bad "لسه مفيش APK اتبني خالص — أول ما android/ يتغير (أو شغّل scripts/apk.sh) هيتعمل"
fi
if [ ! -f "$OUT_DIR/latest.json" ]; then
  bad "مفيش $OUT_DIR/latest.json — التطبيق مش هيعرف فيه تحديث — شغّل: bash $APP_DIR/scripts/apk.sh"
else
  read -r lat_file lat_sha lat_size < <(python3 -c 'import json,sys; j=json.load(open(sys.argv[1])); print(j.get("file",""), j.get("sha",""), j.get("size",0))' "$OUT_DIR/latest.json" 2>/dev/null || echo "")
  if [ -z "${lat_file:-}" ] || [ ! -f "$OUT_DIR/$lat_file" ] || [ "${lat_size:-0}" -lt 10000 ]; then
    bad "latest.json بيشاور على ملف APK مش موجود أو صغير: ${lat_file:-?} — شغّل: bash $APP_DIR/scripts/apk.sh"
  else
    info "latest.json:        $lat_file (كوميت ${lat_sha:-?}, رقم ${lat_size:-?} بايت)"
  fi
fi

# لينك التحميل على بورت 8091: نتأكد إن السيرفر بيرجّعه
if [ -n "$newest" ] && command -v curl >/dev/null 2>&1; then
  bind=${APK_BIND:-192.168.100.8}
  port=${APK_PORT:-8091}
  code=$(curl -s -o /dev/null -m 5 -w '%{http_code}' "http://$bind:$port/$(basename "$newest")" 2>/dev/null || true); code=${code:-000}
  if [ "$code" = 200 ]; then
    ok "لينك 8091 شغال: http://$bind:$port/$(basename "$newest")"
  else
    bad "لينك 8091 مش بيرجّع ملف APK (رد $code) — شغّل: cd $APP_DIR && docker compose up -d apk"
  fi
fi

echo
if [ "$PROBLEMS" -eq 0 ]; then
  echo "تمام: مفيش حاجة عطلانة. النشر والـ APK على $(short "$head")."
  exit 0
fi
echo "فيه $PROBLEMS حاجة عايزة نظرة (فوق)."
echo "لو اللوج عايز تشوفه: bash $APP_DIR/deploy/autodeploy.sh log 40"
echo "                        bash $APP_DIR/deploy/apk-autobuild.sh log 40"
echo "ولو عايز تبنيه بالإيد من الأول: bash $APP_DIR/scripts/apk.sh"
exit 1
