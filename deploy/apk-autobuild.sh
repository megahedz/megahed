#!/usr/bin/env bash
# Megahed's Home - the APK builds itself.
#
# The same timer that deploys the server calls this right after the deploy step. It looks at what
# is actually checked out (HEAD) and at the tree of android/ inside it:
#
#   android/ unchanged since the last APK  ->  nothing happens, no docker, no noise
#   android/ changed                      ->  a fresh APK is built and lands in android/build,
#                                             which is the folder the 8091 server hands out
#
# It never blocks the server deploy: it takes the deploy lock only for the few seconds it needs to
# read git, gives it straight back, and builds in a throwaway worktree so a deploy can pull and
# rebuild at the same time. If the build fails the server keeps running, the failure goes into
# apk.log, into `autodeploy.sh status`, and onto the 8091 page itself.
#
# The signing key is never created or replaced here: the real android/keys/mh.jks is mounted
# read-only into the build. If it is missing, this stops and says so instead of making a new one
# (a new key would mean the phone refuses to install over the app it already has).
#
#   bash deploy/apk-autobuild.sh            one check now (what the timer runs)
#   bash deploy/apk-autobuild.sh status     where things stand
#   bash deploy/apk-autobuild.sh log [n]    the last n lines of apk.log
#   bash deploy/apk-autobuild.sh index      rebuild the 8091 page from what is on disk
#
# Stopping it: `bash deploy/autodeploy.sh pause` stops the server deploy and this together.
set -euo pipefail

APP_DIR=${MH_APP_DIR:-/opt/megaheds-home}
BRANCH=${MH_BRANCH:-main}
STATE=${XDG_STATE_HOME:-$HOME/.local/state}/megaheds-home
DEPLOY_LOCK=${MH_DEPLOY_LOCK:-/tmp/megaheds-home-deploy.lock}
APK_LOCK=${MH_APK_LOCK:-/tmp/megaheds-home-apk.lock}
LOG=$STATE/apk.log
PAUSE=$STATE/paused
TREE_FILE=$STATE/apk-tree
COMMIT_FILE=$STATE/apk-commit
ERROR_FILE=$STATE/apk-error
OUT_DIR=$APP_DIR/android/build
KEYS=$APP_DIR/android/keys
IMAGE=${MH_APK_IMAGE:-mh-android}
KEEP=${MH_APK_KEEP:-5}
mkdir -p "$STATE"

ts() { date '+%Y-%m-%d %H:%M:%S'; }
log() { printf '%s %s\n' "$(ts)" "$*" | tee -a "$LOG"; }

# ---------- the 8091 page: newest APK first, and the last build's outcome in plain words ----------
write_index() {
  local newest latest err line
  mkdir -p "$OUT_DIR"
  newest=$(ls -t "$OUT_DIR"/megaheds-home-*.apk 2>/dev/null | head -1 || true)
  err=$(cat "$ERROR_FILE" 2>/dev/null || true)
  {
    echo '<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8">'
    echo '<meta name="viewport" content="width=device-width,initial-scale=1">'
    echo '<title>تطبيق Megahed'"'"'s Home</title>'
    echo '<style>body{font-family:system-ui,-apple-system,"Segoe UI",Tahoma,sans-serif;background:#eff5fc;color:#17161f;margin:0;padding:22px 16px;line-height:1.7}'
    echo 'main{max-width:520px;margin:auto}h1{font-size:19px;margin:0 0 4px}.muted{color:#6b6880;font-size:13px}'
    echo '.card{background:#fff;border-radius:18px;padding:16px;margin:14px 0;box-shadow:0 10px 30px -20px rgba(16,52,92,.5)}'
    echo '.big{display:block;text-align:center;background:#1e6fd9;color:#fff;text-decoration:none;font-size:18px;font-weight:700;border-radius:14px;padding:15px;margin-top:12px}'
    echo '.name{font-size:15px;font-weight:700;word-break:break-all}.old a{font-size:13px;color:#1e6fd9;word-break:break-all}'
    echo '.bad{background:#fdecef;color:#a5162c}.bad b{display:block;margin-bottom:4px}'
    echo 'code{background:#eef2f8;border-radius:6px;padding:1px 5px;font-size:12px}</style><main>'
    echo '<h1>تطبيق Megahed'"'"'s Home</h1>'
    echo '<div class="muted">أحدث نسخة هي اللي فوق. نزّلها وثبّتها فوق القديمة على طول — نفس مفتاح التوقيع.</div>'
    if [ -n "$err" ]; then
      echo '<div class="card bad"><b>آخر بناء للـ APK فشل</b>'
      echo "$err" | sed 's/&/\&amp;/g; s/</\&lt;/g; s/>/\&gt;/g'
      echo '</div>'
    fi
    if [ -n "$newest" ]; then
      echo '<div class="card">'
      echo '<div class="name">'"$(basename "$newest")"'</div>'
      echo '<div class="muted">'"$(stat -c %s "$newest")"' بايت · '"$(date -r "$newest" '+%Y-%m-%d %H:%M')"'</div>'
      echo '<a class="big" href="'"$(basename "$newest")"'">نزّل أحدث نسخة</a>'
      echo '<div class="muted" style="margin-top:10px">بعد التثبيت، رقم البناء اللي في التطبيق لازم يكون <code>'"$(basename "$newest" | sed 's/megaheds-home-//; s/\.apk$//')"'</code>.</div>'
      echo '</div>'
      local others
      others=$(ls -t "$OUT_DIR"/megaheds-home-*.apk 2>/dev/null | tail -n +2 | head -n $((KEEP - 1)) || true)
      if [ -n "$others" ]; then
        echo '<div class="card"><div class="muted" style="margin-bottom:8px">نسخ أقدم (لو الجديدة فيها مشكلة)</div>'
        while IFS= read -r old; do
          [ -n "$old" ] || continue
          echo '<div class="old"><a href="'"$(basename "$old")"'">'"$(basename "$old")"'</a> <span class="muted">'"$(date -r "$old" '+%Y-%m-%d %H:%M')"'</span></div>'
        done <<< "$others"
        echo '</div>'
      fi
    else
      echo '<div class="card muted">لسه مفيش APK هنا. أول ما الكوميت يلمس android/ هيتعمل لوحده.</div>'
    fi
    echo '<div class="muted">التطبيق غلاف حوالين البرنامج اللي على السيرفر: أي تحديث للسيرفر بيوصله من غير ما تعيد التثبيت.</div>'
    echo '</main></html>'
  } > "$OUT_DIR/index.html.tmp"
  mv "$OUT_DIR/index.html.tmp" "$OUT_DIR/index.html"
}

case ${1:-build} in
  index)
    write_index
    echo "اتكتبت صفحة 8091 من اللي على الديسك."
    exit 0 ;;
  pause)
    ts > "$STATE/apk-paused"
    echo "بناء الـ APK الاتوماتيكي وقف. الرجوع: bash $APP_DIR/deploy/apk-autobuild.sh resume"
    exit 0 ;;
  resume)
    rm -f "$STATE/apk-paused"
    echo "بناء الـ APK رجع شغال: أول ما android/ يتغيّر هيتعمل APK جديد لوحده."
    exit 0 ;;
  log)
    n=${2:-40}
    [ -f "$LOG" ] && tail -n "$n" "$LOG" || echo "مفيش لوج لسه."
    exit 0 ;;
  status)
    cd "$APP_DIR" 2>/dev/null || { echo "مش لاقي $APP_DIR"; exit 1; }
    head=$(git rev-parse HEAD 2>/dev/null || echo '?')
    echo "المجلد:            $APP_DIR"
    echo "الشغال دلوقتي:      $(git rev-parse --short HEAD 2>/dev/null || echo '?') - $(git log -1 --pretty=%s 2>/dev/null || echo '?')"
    echo "آخر APK اتبني من:   $(cat "$COMMIT_FILE" 2>/dev/null || echo 'لسه مفيش')"
    echo "أحدث ملف في 8091:   $(ls -t "$OUT_DIR"/megaheds-home-*.apk 2>/dev/null | head -1 | xargs -r basename || echo 'لسه مفيش')"
    if [ "$(git rev-parse "$head:android" 2>/dev/null || echo x)" = "$(cat "$TREE_FILE" 2>/dev/null || echo y)" ]; then
      echo "حالة android/:       مفيش تغيير عن آخر APK"
    else
      echo "حالة android/:       فيه تغيير — هيتعمل APK في أول دورة"
    fi
    [ -f "$ERROR_FILE" ] && echo "آخر بناء فشل:       $(cat "$ERROR_FILE")"
    if [ -f "$PAUSE" ]; then echo "الحالة:            متوقف مع النشر من $(cat "$PAUSE")"
    elif [ -f "$STATE/apk-paused" ]; then echo "الحالة:            الـ APK بس متوقف من $(cat "$STATE/apk-paused")"
    else echo "الحالة:            شغال"; fi
    exit 0 ;;
  build) ;;
  *)
    echo "استخدم: build | status | log [n] | index | pause | resume"
    exit 2 ;;
esac

[ -f "$LOG" ] && [ "$(stat -c %s "$LOG")" -gt 200000 ] && { tail -n 500 "$LOG" > "$LOG.tmp" && mv "$LOG.tmp" "$LOG"; }

# متوقف بقرار منه (مع النشر، أو لوحده): بنسكت خالص
[ -f "$PAUSE" ] && exit 0
[ -f "$STATE/apk-paused" ] && exit 0

# بناء واحد بس في نفس الوقت، وقفل تاني غير قفل النشر عشان مايتخانقوش
exec 8>"$APK_LOCK"
if ! flock -n 8; then log "اتخطّى: فيه بناء APK شغال دلوقتي"; exit 0; fi

# قفل النشر بيتاخد لثواني بس: قراءة git وعمل worktree. لو النشر شغال، النشر له الأولوية.
if ! { exec 9>"$DEPLOY_LOCK"; flock -n 9; }; then
  log "اتخطّى: النشر شغال دلوقتي، هجرب تاني في الدورة الجاية"
  exit 0
fi

cd "$APP_DIR"
git worktree prune >/dev/null 2>&1 || true
git fetch --quiet origin "$BRANCH" 2>/dev/null || true
target=$(git rev-parse HEAD)
short_target=$(git rev-parse --short "$target")
tree=$(git rev-parse "$target:android" 2>/dev/null || echo '')
if [ -z "$tree" ]; then log "اتخطّى: مفيش مجلد android/ في $short_target"; exec 9>&- || true; exit 0; fi
if [ "$tree" = "$(cat "$TREE_FILE" 2>/dev/null || true)" ]; then
  exec 9>&- || true
  exit 0                     # نفس اللي اتبنى قبل كده: مفيش داعي نبني تاني
fi

# مفتاح التوقيع: موجود، ومش بيتعمل ولا بيتغيّر هنا
if [ ! -f "$KEYS/mh.jks" ]; then
  exec 9>&- || true
  msg="مفيش مفتاح توقيع في $KEYS/mh.jks — وقفت قبل ما أعمل مفتاح جديد، عشان التحديث لازم يتوقّع بنفس المفتاح القديم."
  printf '%s %s\n' "$(ts)" "$msg" > "$ERROR_FILE"
  log "$msg"
  write_index
  exit 1
fi

WT=$(mktemp -d "${TMPDIR:-/tmp}/mh-apk-XXXXXX")
cleanup() {
  cd "$APP_DIR" 2>/dev/null || true
  git worktree remove --force "$WT" >/dev/null 2>&1 || { rm -rf "$WT" 2>/dev/null; git worktree prune >/dev/null 2>&1 || true; }
  # نسخة شغل قديمة اتكتبت باسم root (من بناء قبل الإصلاح): نقول إزاي تتشال بدل ما نسيبها في السكات
  if [ -d "$WT" ]; then echo "تنبيه: مجلد مؤقت فاضل ملك root: sudo rm -rf $WT" >&2; fi
}
trap cleanup EXIT

if ! git worktree add --detach --force "$WT" "$target" >/dev/null 2>&1; then
  exec 9>&- || true
  log "فشل: مش عارف أعمل نسخة شغل منفصلة لـ $short_target"
  exit 1
fi
exec 9>&- || true          # القفل رجع للنشر: البناء الطويل بيحصل في النسخة المنفصلة

log "بنبني APK لـ $short_target ($(git log -1 --pretty=%s "$target" | cut -c1-60))"

fail() {
  local msg=$1
  printf '%s %s\n' "$(ts)" "$msg" > "$ERROR_FILE"
  # نسخة في مجلد البناء نفسه: ده اللي التطبيق بيقراه (مش عنده وصول لمجلد الحالة)
  mkdir -p "$OUT_DIR" 2>/dev/null && printf '%s %s\n' "$(ts)" "$msg" > "$OUT_DIR/build-error.txt" 2>/dev/null || true
  log "فشل APK: $msg"
  write_index
  exit 1
}

docker build -q -f "$APP_DIR/deploy/android/Dockerfile" -t "$IMAGE" "$APP_DIR" >>"$STATE/apk-docker.log" 2>&1 \
  || fail "بناء صورة الأندرويد فشل — آخر سطور: $(tail -n 2 "$STATE/apk-docker.log" | tr '\n' ' ')"

# الباسورد والبصمة ورقم البناء من مكان واحد (deploy/apk-key.sh): المفتاح مش بيتعمل هنا،
# وبصمته لازم تطابق المتسجّلة، والرقم بيمشي لفوق بس
if ! keyout=$(MH_APP_DIR="$APP_DIR" MH_KEYS_DIR="$KEYS" MH_APK_IMAGE="$IMAGE" bash "$APP_DIR/deploy/apk-key.sh" 2>"$STATE/apk-key.err"); then
  fail "مفتاح التوقيع: $(tail -n 2 "$STATE/apk-key.err" | tr '\n' ' ')"
fi
eval "$keyout"

# بنبني بنفس المستخدم اللي شغّل السكربت (مش root): لو الحاوية كتبت باسم root، نسخة الشغل
# المؤقتة بتفضل ملك root والتنظيف بعدها بيفشل (Permission denied).
docker run --rm --user "$(id -u):$(id -g)" -e HOME=/tmp \
  -e BUILD_SHA="$short_target" -e BUILD_CODE="$BUILD_CODE" \
  -e MH_KEY_PASS="$MH_KEY_PASS" -e MH_CERT_SHA256="$MH_CERT_SHA256" \
  -v "$WT":/src -v "$KEYS":/src/android/keys:ro "$IMAGE" >>"$STATE/apk-docker.log" 2>&1 \
  || fail "بناء الـ APK جوه الصورة فشل — آخر سطور: $(tail -n 2 "$STATE/apk-docker.log" | tr '\n' ' ')"

built=$(ls -t "$WT"/android/build/megaheds-home-*.apk 2>/dev/null | head -1 || true)
[ -n "$built" ] || fail "الصورة خلصت من غير ما تطلع أي APK"

mkdir -p "$OUT_DIR"
cp -f "$built" "$OUT_DIR/$(basename "$built")"
# الأقدم بيتشال، والأحدث بيفضل: عشان الصفحة تفضل واضحة ومفيش ملف قديم يتلخبط بالجديد
ls -t "$OUT_DIR"/megaheds-home-*.apk 2>/dev/null | tail -n +$((KEEP + 1)) | while IFS= read -r old; do rm -f "$old"; done

# وصف النسخة اللي البرنامج بيقراه من جوّه (/api/app/version): الملف ورقم البناء وبصمته.
# من غير الملف ده الشل مش هيعرف فيه تحديث، فبيتكتب في نفس اللحظة اللي بيتحط فيها الـAPK.
printf '{"file":"%s","sha":"%s","code":%s,"size":%s,"cert":"%s","built_at":"%s"}\n' \
  "$(basename "$built")" "$short_target" "$BUILD_CODE" "$(stat -c %s "$OUT_DIR/$(basename "$built")")" "$MH_CERT_SHA256" "$(date -Iseconds)" > "$OUT_DIR/latest.json"

printf '%s' "$tree" > "$TREE_FILE"
printf '%s' "$target" > "$COMMIT_FILE"
rm -f "$ERROR_FILE" "$OUT_DIR/build-error.txt"
write_index
log "تم: $(basename "$built") ($(stat -c %s "$OUT_DIR/$(basename "$built")") بايت) من $short_target"
