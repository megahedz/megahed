#!/usr/bin/env bash
# Megahed's Home - the server updates itself.
#
# The timer runs this every couple of minutes. It looks at origin/main, and only when it has moved
# does it pull and rebuild the stack. It never touches the Android signing keys, it never builds the
# APK, and it takes a lock so it cannot overlap with itself or with scripts/apk.sh.
#
#   bash deploy/autodeploy.sh            one check now (this is what the timer runs)
#   bash deploy/autodeploy.sh status     where things stand
#   bash deploy/autodeploy.sh log [n]    the last n lines of the deploy log
#   bash deploy/autodeploy.sh pause      stop deploying, for when he is testing something
#   bash deploy/autodeploy.sh resume     start again
#
# Rolling back is deploy/rollback.sh.
set -euo pipefail

APP_DIR=${MH_APP_DIR:-/opt/megaheds-home}
BRANCH=${MH_BRANCH:-main}
STATE=${XDG_STATE_HOME:-$HOME/.local/state}/megaheds-home
LOCK=${MH_DEPLOY_LOCK:-/tmp/megaheds-home-deploy.lock}
LOG=$STATE/deploy.log
PAUSE=$STATE/paused
FAILED=$STATE/failed-commit
PREV=$STATE/previous-commit
mkdir -p "$STATE"

STATUS_DIR=$APP_DIR/deploy-state
STATUS=$STATUS_DIR/status.json
mkdir -p "$STATUS_DIR" 2>/dev/null || true

ts() { date '+%Y-%m-%d %H:%M:%S'; }
# ملف الحالة اللي التطبيق بيعرضه: رقم الكوميت، وقت آخر فحص، نجح ولا فشل، والسبب بالعربي.
# بيتكتب في كل دورة (حتى لو مفيش جديد) عشان الشاشة تعرف تقول «آخر فحص» بصدق.
write_status() {
  local ok=$1 note=${2:-}
  note=${note//\\/}; note=${note//\"/\'}
  { printf '{"ok":%s,"at":"%s","sha":"%s","prev":"%s","remote":"%s","note":"%s","branch":"%s"}\n' \
    "$ok" "$(date -u '+%Y-%m-%dT%H:%M:%SZ')" \
    "$(git -C "$APP_DIR" rev-parse --short HEAD 2>/dev/null || echo '')" \
    "$(cat "$PREV" 2>/dev/null | cut -c1-12)" \
    "$(git -C "$APP_DIR" rev-parse --short "origin/$BRANCH" 2>/dev/null || echo '')" \
    "$note" "$BRANCH" > "$STATUS.tmp" && mv "$STATUS.tmp" "$STATUS"; } 2>/dev/null || true
}
log() { printf '%s %s\n' "$(ts)" "$*" | tee -a "$LOG"; }
short() { git rev-parse --short "$1" 2>/dev/null || echo "$1"; }

# اللي الحاوية شغالة عليه فعلًا: بيتقرا من /healthz جوه الحاوية، مش من الشجرة.
# لو الحاوية قديمة ومابتقولش رقمها، بيرجع فاضي وبنمشي على سجل النشر بس.
running_sha() {
  local cid out
  cid=$(docker compose ps -q app 2>/dev/null || true)
  [ -n "$cid" ] || return 0
  out=$(docker exec "$cid" node -e 'process.stdout.write(process.env.MH_BUILD_SHA||"")' 2>/dev/null || true)
  printf '%s' "$out" | tr -d '[:space:]' | cut -c1-40
}

# the app container is up only when its own healthcheck says so
wait_healthy() {
  local i st cid
  for i in $(seq 1 60); do
    cid=$(docker compose ps -q app 2>/dev/null || true)
    st=$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$cid" 2>/dev/null || echo none)
    case $st in
      healthy) return 0 ;;
      unhealthy|exited|dead) return 1 ;;
    esac
    sleep 2
  done
  return 1
}

cmd=${1:-deploy}
case $cmd in
  pause)
    ts > "$PAUSE"
    echo "الاتوماتيك وقف. لما تخلص من اللي في إيدك: bash $APP_DIR/deploy/autodeploy.sh resume"
    exit 0 ;;
  resume)
    rm -f "$PAUSE"
    echo "الاتوماتيك رجع شغال: أول ما origin/$BRANCH يتحرك هينشر لوحده."
    exit 0 ;;
  log)
    n=${2:-40}
    [ -f "$LOG" ] && tail -n "$n" "$LOG" || echo "مفيش لوج لسه."
    exit 0 ;;
  status)
    cd "$APP_DIR"
    echo "المجلد:            $APP_DIR"
    echo "الفرع:             $BRANCH"
    echo "الشغال دلوقتي:      $(git rev-parse --short HEAD) - $(git log -1 --pretty=%s)"
    git fetch --quiet origin "$BRANCH" 2>/dev/null || true
    echo "اللي على GitHub:   $(short "origin/$BRANCH") - $(git log -1 --pretty=%s "origin/$BRANCH" 2>/dev/null || echo '?')"
    echo "آخر نشر ناجح:      $(cat "$STATE/last-deploy" 2>/dev/null || echo 'لسه مفيش')"
    rsha=$(running_sha || true)
    echo "الحاوية شغالة على:  ${rsha:-مش بتقول (نسخة قديمة)}"
    echo "اللي قبله للرجوع:  $(cat "$PREV" 2>/dev/null || echo 'لسه مفيش')"
    [ -f "$FAILED" ] && echo "كوميت فشل:         $(cat "$FAILED") (مش هيعيده)"
    echo "آخر APK اتبني من:   $(cat "$STATE/apk-commit" 2>/dev/null || echo 'لسه مفيش')"
    echo "أحدث APK على 8091: $(ls -t "$APP_DIR/android/build"/megaheds-home-*.apk 2>/dev/null | head -1 | xargs -r basename || echo 'لسه مفيش')"
    [ -f "$STATE/apk-error" ] && echo "آخر بناء APK فشل:  $(cat "$STATE/apk-error")"
    if [ -f "$PAUSE" ]; then echo "الحالة:            متوقف مؤقتًا من $(cat "$PAUSE")"; else echo "الحالة:            شغال"; fi
    exit 0 ;;
  deploy) ;;
  *)
    echo "استخدم: deploy | status | log [n] | pause | resume"
    exit 2 ;;
esac

deploy_step() {
# a log that cannot grow without end
if [ -f "$LOG" ] && [ "$(stat -c %s "$LOG")" -gt 200000 ]; then
  tail -n 500 "$LOG" > "$LOG.tmp" && mv "$LOG.tmp" "$LOG"
fi

[ -f "$PAUSE" ] && { write_status true "متوقف مؤقتًا من $(cat "$PAUSE")"; return 0; }   # paused on purpose

# one at a time: scripts/apk.sh holds the same lock, so a deploy never lands in the middle of a build
exec 9>"$LOCK"
if ! flock -n 9; then
  log "اتخطّى: فيه نشر أو بناء APK شغال دلوقتي"
  return 0
fi

cd "$APP_DIR" || { log "مش لاقي مجلد البرنامج: $APP_DIR"; return 1; }
if ! git fetch --quiet origin "$BRANCH"; then
  log "فشل: مش عارف أجيب origin/$BRANCH (الشبكة؟) — هجرب تاني في الدورة الجاية"
  write_status false "مش عارف يوصل GitHub (الشبكة؟). هيحاول تاني في الدورة الجاية."
  return 1
fi
remote=$(git rev-parse "origin/$BRANCH")
head=$(git rev-parse HEAD)
[ "$remote" = "$(cat "$FAILED" 2>/dev/null || true)" ] && return 0   # already failed on this one
# متى ننشر؟ مش بس لما origin/main يتحرك. تلات حاجات بتفرق:
#   ١. origin/main اتغيّر عن آخر نشر ناجح سجّلناه
#   ٢. الشجرة نفسها اتحركت لوحدها (حد عمل git pull بإيده) — الكوميت اللي في الشجرة مش هو اللي سجّلناه
#   ٣. الحاوية نفسها بتقول إنها مبنية من كوميت تاني
# كده pull يدوي أو نشر نصّه خلص مايفضلوش مخفيين.
deployed=$(cat "$STATE/last-deploy" 2>/dev/null || true)
running=$(running_sha)
need=0
[ "$remote" != "$deployed" ] && need=1
[ "$head" != "$deployed" ] && need=1
[ -n "$running" ] && [ "$running" != "$(short "$head")" ] && need=1
if [ "$need" = 0 ]; then write_status true "مفيش جديد"; return 0; fi        # مفيش جديد فعلًا

# الملفات المتولّدة من البناء (زي Build.java اللي build.sh بيكتبه) مش تعديلاته: لو وقفنا عليها
# النشر هيتقفل للأبد بعد أول بناء APK. فبنبص على الملفات المتتبعة بس — أي تعديل حقيقي بإيده
# في ملف من ضمن المشروع لسه بيوقف النشر زي الأول، وده اللي بيحميه.
if [ -n "$(git status --porcelain --untracked-files=no)" ]; then
  log "اتخطّى: فيه تعديلات محلية في ملفات متتبعة في $APP_DIR - النشر بيقف لحد ما تتشال"
  log "التعديلات: $(git status --porcelain --untracked-files=no | head -n 5 | tr '\n' ' ')"
  write_status false "فيه تعديلات محلية في ملفات المشروع، فالنشر واقف لحد ما تتشال."
  return 0
fi
# the signing keys live on his server only. If a commit ever starts tracking them, stop before
# touching anything: the deploy never reads, writes, moves or deletes a file in android/keys.
if [ -n "$(git ls-tree -r --name-only "$remote" android/keys 2>/dev/null)" ]; then
  log "وقفت: الكوميت $(short "$remote") فيه ملفات من android/keys متتبعة - مش هلمسها"
  return 1
fi

if [ "$remote" != "$head" ]; then
  log "بننشر $(short "$remote") (كان $(short "$head")): $(git log -1 --pretty=%s "$remote")"
  echo "$head" > "$PREV"
fi
if [ "$remote" != "$head" ] && ! git merge --ff-only "origin/$BRANCH" >/dev/null 2>&1; then
  git merge --abort >/dev/null 2>&1 || true
  log "فشل: git merge --ff-only رفض (غالبًا ملف غير متتبع هيتكتب فوقه). الكوميت مش متسجل كفاشل، وهحاول تاني في الدورة الجاية."
  return 1
fi

if [ "$remote" = "$head" ]; then
  log "الكود على $(short "$head") بس ${deployed:+آخر نشر مسجل كان $(git rev-parse --short "$deployed")}${deployed:-مفيش نشر مسجل}${running:+، والحاوية شغالة على $running}: بنعيد البناء عشان يطابق"
fi
# ورق البيت: الـvolume اللي دوكر عمله قبل كده ملك root، والحاوية بتشتغل بـnode، فالمجلد مقفول
# والرفع بيرجع 500. بنصلّح الملكية هنا (مرة واحدة فعليًا؛ الباقي no-op) قبل ما الحاوية تقوم.
# لو الصورة لسه ماتبنتش، الأمر بيفشل وبنكمل — مش هنوقف النشر عشانه.
if docker compose run --rm --no-deps -u 0 --entrypoint sh app -c 'chown -R node:node /data/docs' >/dev/null 2>&1; then
  :
else
  log "تنبيه: ماتقدرتش أصلّح ملكية مجلد ورق البيت (الصورة لسه ماتبنتش؟) — هحاول في النشر الجاي"
fi

# رقم الكوميت بيتحط في الحاوية وقت إنشائها، فبعد كده /healthz بيقول الحاوية دي مبنية من إيه
export MH_BUILD_SHA=$(git rev-parse --short HEAD)
if out=$(docker compose up -d --build 2>&1); then
  if wait_healthy; then
    log "تم: شغال على $(git rev-parse --short HEAD)"
    write_status true "اتنشر $(git rev-parse --short HEAD)"
    printf '%s %s %s\n' "$(ts)" "$(git rev-parse HEAD)" "$(git log -1 --pretty=%s)" >> "$STATE/deploys"
    git rev-parse HEAD > "$STATE/last-deploy"
    rm -f "$FAILED"
  else
    log "فشل: البرنامج مش سليم بعد النشر. رجوع بأمر واحد: bash $APP_DIR/deploy/rollback.sh"
    write_status false "النشر خلص بس البرنامج مش سليم. محتاج رجوع: bash deploy/rollback.sh"
    git rev-parse HEAD > "$FAILED"
    return 1
  fi
else
  log "فشل البناء: $(printf '%s' "$out" | tail -n 3 | tr '\n' ' ')"
  write_status false "البناء فشل. اللوج: bash deploy/autodeploy.sh log 40"
  log "رجوع بأمر واحد: bash $APP_DIR/deploy/rollback.sh"
  git rev-parse HEAD > "$FAILED"
  return 1
fi
}

rc=0
deploy_step || rc=$?
# قفل النشر يتقفل هنا: خطوة الـ APK بتاخده لوحدها لثواني وترجّعه، ومابتقفلش النشر
exec 9>&- 2>/dev/null || true
# الـ APK بيتحسب بعد النشر وبعد ما القفل يتفك. فشله مايغيّرش نتيجة النشر ولا بيوقفه،
# والخطأ بيتكتب في apk.log وفي صفحة 8091 نفسها.
if [ "${MH_APK_AUTO:-1}" = 1 ]; then
  bash "$(cd "$(dirname "$0")" && pwd)/apk-autobuild.sh" build || true
fi
exit $rc
