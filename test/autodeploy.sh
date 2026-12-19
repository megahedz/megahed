#!/usr/bin/env bash
# Proves the automatic deploy behaves before it ever runs on his server: quiet when nothing moved,
# deploys when origin/main moved, never repeats a commit that failed, one-line rollback, and the
# lock keeps a deploy out of the middle of an APK build.
#
# Runs against a throwaway git remote and a fake docker, so it needs no server and no containers.
set -euo pipefail
command -v git >/dev/null || { echo "skip: git مش موجود"; exit 0; }
command -v flock >/dev/null || { echo "skip: flock مش موجود"; exit 0; }

repo=$(cd "$(dirname "$0")/.." && pwd)
T=$(mktemp -d)
trap 'rm -rf "$T"' EXIT
export MH_DEPLOY_LOCK=$T/lock MH_APP_DIR=$T/app MH_BRANCH=main XDG_STATE_HOME=$T/state
export DOCKER_LOG=$T/docker.log DOCKER_FAIL=$T/docker.fail DOCKER_RUN_FAIL=$T/docker.runfail DOCKER_RUNNING_SHA=$T/docker.running
mkdir -p "$T/bin"
cat > "$T/bin/docker" <<'EOF'
#!/usr/bin/env bash
echo "$*" >> "$DOCKER_LOG"
if [ -f "$DOCKER_FAIL" ] && [ "${1:-} ${2:-}" = "compose up" ]; then
  echo "ERROR: failed to build" >&2; exit 1
fi
case "${1:-} ${2:-}" in
  "compose ps") echo cid123 ;;
  "inspect -f") echo healthy ;;
esac
if [ "${1:-}" = exec ]; then printf '%s' "$(cat "$DOCKER_RUNNING_SHA" 2>/dev/null || true)"; exit 0; fi
if [ "${1:-} ${2:-}" = "compose up" ] && [ -z "${DOCKER_FAIL_UP:-}" ]; then printf '%s' "${MH_BUILD_SHA:-}" > "$DOCKER_RUNNING_SHA"; fi
# docker run: the real image writes the APK into the mounted source tree, so the fake does too
if [ "${1:-}" = run ]; then
  if [ -f "$DOCKER_RUN_FAIL" ]; then echo "ERROR: the apk build died" >&2; exit 1; fi
  src=""; sha=""; prev=""
  for a in "$@"; do
    case $a in *:/src) src=${a%%:/src*} ;; esac
    if [ "$prev" = "-e" ]; then case $a in BUILD_SHA=*) sha=${a#BUILD_SHA=} ;; esac; fi
    prev=$a
  done
  [ -n "$src" ] && [ -n "$sha" ] && mkdir -p "$src/android/build" && echo "fake apk $sha" > "$src/android/build/megaheds-home-$sha.apk"
  exit 0
fi
exit 0
EOF
chmod +x "$T/bin/docker"
# keytool مزيّف: بصمة ثابتة، عشان الاختبار مايحتاجش JDK ولا مفتاح حقيقي
cat > "$T/bin/keytool" <<'EOF'
#!/usr/bin/env bash
case " $* " in
  *" -list "*) printf 'Keystore type: PKCS12\nSHA256: AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99:AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99\n' ;;
esac
exit 0
EOF
chmod +x "$T/bin/keytool"
export PATH="$T/bin:$PATH"

say() { echo "  ok $*"; }
fail() { echo "  FAIL $*"; exit 1; }
run() { bash "$MH_APP_DIR/deploy/autodeploy.sh" "${@:-deploy}" >"$T/out" 2>&1; echo $?; }
logsize() { [ -f "$XDG_STATE_HOME/megaheds-home/deploy.log" ] && wc -l < "$XDG_STATE_HOME/megaheds-home/deploy.log" || echo 0; }
head_sha() { git -C "$MH_APP_DIR" rev-parse HEAD; }
commit_push() { # $1 = file content
  echo "$1" > "$T/push.txt"
  git -C "$T/other" pull -q --rebase origin main 2>/dev/null || git -C "$T/other" pull -q origin main
  echo "$1" >> "$T/other/file.txt"
  git -C "$T/other" add -A && git -C "$T/other" commit -qm "$1" && git -C "$T/other" push -q origin main
}

# --- a real remote and two clones -----------------------------------------------------------------
git init -q --bare -b main "$T/origin.git"
git clone -q "$T/origin.git" "$T/app" 2>/dev/null
git clone -q "$T/origin.git" "$T/other" 2>/dev/null
for c in app other; do git -C "$T/$c" config user.email t@example.com; git -C "$T/$c" config user.name t; done
mkdir -p "$T/app/deploy/systemd" "$T/app/android/keys"
cp "$repo/deploy/autodeploy.sh" "$repo/deploy/rollback.sh" "$repo/deploy/apk-autobuild.sh" "$repo/deploy/apk-key.sh" "$T/app/deploy/"
echo "secret" > "$T/app/android/keys/mh.jks"
printf 'android/keys/\nandroid/build/\n' > "$T/app/.gitignore"   # زي .gitignore الحقيقي: مخرجات البناء مش تغييرات محلية
echo one > "$T/app/file.txt"
git -C "$T/app" add -A && git -C "$T/app" commit -qm "first" && git -C "$T/app" push -q origin main
first=$(head_sha)
git -C "$T/other" pull -q origin main

# --- nothing moved: silent, and nothing is built --------------------------------------------------
# جهاز اتنشر عليه قبل كده: فيه سجل نشر، والحاوية بتقول إنها مبنية من نفس الكوميت
mkdir -p "$XDG_STATE_HOME/megaheds-home"
git -C "$MH_APP_DIR" rev-parse HEAD > "$XDG_STATE_HOME/megaheds-home/last-deploy"
git -C "$MH_APP_DIR" rev-parse --short HEAD > "$DOCKER_RUNNING_SHA"
[ "$(run deploy)" = 0 ] || fail "the quiet check should exit 0: $(cat "$T/out")"
[ "$(logsize)" = 0 ] || fail "nothing moved but the log grew: $(cat "$XDG_STATE_HOME/megaheds-home/deploy.log")"
say "nothing moved: quiet, no build"

# --- origin/main moved: it pulls and rebuilds -----------------------------------------------------
commit_push two
second=$(git -C "$T/other" rev-parse HEAD)
[ "$(run deploy)" = 0 ] || fail "deploy failed: $(cat "$T/out")"
[ "$(head_sha)" = "$second" ] || fail "HEAD did not move to origin/main"
grep -q "بننشر" "$XDG_STATE_HOME/megaheds-home/deploy.log" || fail "the deploy was not logged"
grep -q "compose up -d --build" "$DOCKER_LOG" || fail "docker compose up was not run"
[ "$(cat "$XDG_STATE_HOME/megaheds-home/previous-commit")" = "$first" ] || fail "the previous commit was not recorded"
say "moved: pulled, rebuilt, logged, previous commit kept"

# --- same commit again: no second build -----------------------------------------------------------
: > "$DOCKER_LOG"
[ "$(run deploy)" = 0 ] || fail "the second run should exit 0"
grep -q "compose up" "$DOCKER_LOG" && fail "it rebuilt the same commit again"
say "same commit: no second build"

# --- a build that fails is not retried in a loop --------------------------------------------------
commit_push three
touch "$DOCKER_FAIL"
[ "$(run deploy)" != 0 ] || fail "a failed build should exit non-zero"
grep -q "فشل البناء" "$XDG_STATE_HOME/megaheds-home/deploy.log" || fail "the failure was not logged"
bad=$(head_sha)
before=$(logsize)
[ "$(run deploy)" = 0 ] || fail "the retry should be a quiet skip"
[ "$(logsize)" = "$before" ] || fail "it tried the failed commit again"
say "failed build: logged, and not retried"

# --- one-line rollback ----------------------------------------------------------------------------
rm -f "$DOCKER_FAIL"
[ "$(bash "$MH_APP_DIR/deploy/rollback.sh" >"$T/out" 2>&1; echo $?)" = 0 ] || fail "rollback failed: $(cat "$T/out")"
[ "$(head_sha)" = "$second" ] || fail "rollback did not land on the commit that was running"
grep -q "تم الرجوع" "$XDG_STATE_HOME/megaheds-home/deploy.log" || fail "the rollback was not logged"
[ -f "$XDG_STATE_HOME/megaheds-home/paused" ] || fail "rollback did not pause the auto deploy"
[ "$(cat "$XDG_STATE_HOME/megaheds-home/failed-commit")" = "$bad" ] || fail "the bad commit is not blocked"
say "rollback: back on $(git -C "$MH_APP_DIR" rev-parse --short HEAD), auto deploy paused, bad commit blocked"

# --- paused: nothing happens even when origin moves -----------------------------------------------
commit_push four
before=$(logsize)
[ "$(run deploy)" = 0 ] || fail "a paused run should exit 0"
[ "$(logsize)" = "$before" ] || fail "it deployed while paused"
bash "$MH_APP_DIR/deploy/autodeploy.sh" resume >/dev/null
[ "$(run deploy)" = 0 ] || fail "deploy after resume failed: $(cat "$T/out")"
[ "$(head_sha)" = "$(git -C "$T/other" rev-parse HEAD)" ] || fail "resume did not pick the new commit up"
say "paused: quiet; resumed: deployed the next commit"

# --- the lock: a deploy never starts in the middle of a build -------------------------------------
commit_push five
before=$(logsize)
( exec 9>"$MH_DEPLOY_LOCK"; flock 9; sleep 3 ) &
sleep 0.5
[ "$(run deploy)" = 0 ] || fail "a locked-out run should exit 0"
grep -q "اتخطّى: فيه نشر أو بناء APK شغال" "$XDG_STATE_HOME/megaheds-home/deploy.log" || fail "the lock was not respected"
wait
say "lock: skipped while another build holds it"

# --- local edits: it refuses to pull over them ----------------------------------------------------
before=$(logsize)
echo "his own edit" >> "$MH_APP_DIR/file.txt"
[ "$(run deploy)" = 0 ] || fail "a dirty run should exit 0"
grep -q "تعديلات محلية في ملفات متتبعة" "$XDG_STATE_HOME/megaheds-home/deploy.log" || fail "a dirty tree was not reported"
git -C "$MH_APP_DIR" checkout -q -- file.txt
say "dirty tree: refused and said so"

# --- ملفات البناء المتولّدة مايوقفش النشر، والتعديل بإيده هو اللي بيوقفه ---------------------------
# ده اللي كان بيقفل النشر على السيرفر بعد أول بناء APK: build.sh بيكتب Build.java في الشجرة
mkdir -p "$MH_APP_DIR/android/app/src/main/java/eg/megahed/home"
echo "// generated" > "$MH_APP_DIR/android/app/src/main/java/eg/megahed/home/Build.java"
echo "leftover" > "$MH_APP_DIR/some-untracked-file.txt"
commit_push six
[ "$(run deploy)" = 0 ] || fail "ملف متولّد وقف النشر: $(cat "$T/out")"
[ "$(head_sha)" = "$(git -C "$T/other" rev-parse HEAD)" ] || fail "النشر اتخطّى بسبب ملف غير متتبع"
[ -f "$MH_APP_DIR/android/app/src/main/java/eg/megahed/home/Build.java" ] || fail "الملف المتولّد اتشال"
rm -f "$MH_APP_DIR/some-untracked-file.txt"
say "ملفات متولّدة/غير متتبعة: مابتوقفش النشر، والتعديل في ملف متتبع لسه بيوقفه"

# --- لو كوميت جاي فيه ملف بنفس اسم ملف غير متتبع عنده: بيقول كده بوضوح ومش بيعلّمه فاشل ----------
git -C "$T/other" pull -q --rebase origin main 2>/dev/null || git -C "$T/other" pull -q origin main
echo "from the repo" > "$T/other/blocked.txt"
git -C "$T/other" add -A && git -C "$T/other" commit -qm "adds blocked.txt" && git -C "$T/other" push -q origin main
echo "his own untracked copy" > "$MH_APP_DIR/blocked.txt"
before=$(head_sha)
[ "$(run deploy)" != 0 ] || fail "المفروض الدورة تفشل لما الدمج يترفض"
grep -q "git merge --ff-only رفض" "$XDG_STATE_HOME/megaheds-home/deploy.log" || fail "سبب رفض الدمج مش واضح في اللوج"
[ ! -f "$XDG_STATE_HOME/megaheds-home/failed-commit" ] || fail "الكوميت اتعلّم فاشل وهو مش فاشل، كان هيتقفل للأبد"
[ "$(head_sha)" = "$before" ] || fail "HEAD اتحرك رغم رفض الدمج"
rm -f "$MH_APP_DIR/blocked.txt"
[ "$(run deploy)" = 0 ] || fail "بعد ما الملف اتشال المفروض ينشر: $(cat "$T/out")"
[ "$(head_sha)" = "$(git -C "$T/other" rev-parse HEAD)" ] || fail "بعد ما الملف اتشال ماعملش نشر"
say "دمج مرفوض: بيقول السبب، ومايعلّمش الكوميت فاشل، وبيعدّي أول ما العايق يتشال"

# --- الـ APK بيبني لوحده لما android/ يتغيّر بس ----------------------------------------------------
ST=$XDG_STATE_HOME/megaheds-home
runs() { grep -c '^run ' "$DOCKER_LOG" 2>/dev/null || true; }
newest() { ls -t "$MH_APP_DIR"/android/build/megaheds-home-*.apk 2>/dev/null | head -1 || true; }
android_push() { # $1 = ملف جوّه android يتغيّر
  git -C "$T/other" pull -q --rebase origin main 2>/dev/null || git -C "$T/other" pull -q origin main
  mkdir -p "$T/other/android/app"
  echo "$1" >> "$T/other/android/app/note.txt"
  git -C "$T/other" add -A && git -C "$T/other" commit -qm "android $1" && git -C "$T/other" push -q origin main
}
git -C "$T/app" pull -q --rebase origin main 2>/dev/null || true
android_push first
: > "$DOCKER_LOG"
[ "$(run deploy)" = 0 ] || fail "the deploy with a new android/ should pass: $(cat "$T/out")"
apk1=$(newest)
[ -n "$apk1" ] || fail "مفيش APK اتعمل لما android/ اتغير"
grep -q "^run " "$DOCKER_LOG" || fail "الصورة ما اشتغلتش"
[ -f "$MH_APP_DIR/android/build/index.html" ] || fail "مفيش صفحة على 8091"
head -c 4000 "$MH_APP_DIR/android/build/index.html" | grep -q "$(basename "$apk1")" || fail "الصفحة مش بتعرض أحدث APK"
[ "$(cat "$ST/apk-tree")" = "$(git -C "$MH_APP_DIR" rev-parse HEAD:android)" ] || fail "شجرة android مش متسجلة"
say "android اتغيّر: APK جديد، وصفحة 8091 بتعرضه فوق"

before=$(runs)
[ "$(run deploy)" = 0 ] || fail "دورة تانية فشلت"
[ "$(runs)" = "$before" ] || fail "بنى APK تاني من غير أي تغيير في android/"
say "مفيش تغيير في android: مفيش بناء APK تاني"

# --- pull بإيده على السيرفر: الشجرة اتحركت من غير نشر مسجّل، لازم يعيد البناء --------------------
git -C "$T/other" pull -q --rebase origin main 2>/dev/null || git -C "$T/other" pull -q origin main
echo "manual pull" >> "$T/other/file.txt"
git -C "$T/other" add -A && git -C "$T/other" commit -qm "manual pull target" && git -C "$T/other" push -q origin main
git -C "$MH_APP_DIR" pull -q --ff-only origin main          # كأنه عمل pull بإيده: الشجرة بقت على آخر كوميت
[ "$(head_sha)" = "$(git -C "$T/other" rev-parse HEAD)" ] || fail "الإعداد غلط: الشجرة ماطلعتش على آخر كوميت"
: > "$DOCKER_LOG"
[ "$(run deploy)" = 0 ] || fail "deploy failed: $(cat "$T/out")"
grep -q "بنعيد البناء" "$XDG_STATE_HOME/megaheds-home/deploy.log" || fail "pull يدوي ماعملش نشر: $(tail -3 "$XDG_STATE_HOME/megaheds-home/deploy.log")"
grep -q "compose up -d --build" "$DOCKER_LOG" || fail "مابنىش بعد الـ pull اليدوي"
[ "$(cat "$DOCKER_RUNNING_SHA")" = "$(git -C "$MH_APP_DIR" rev-parse --short HEAD)" ] || fail "رقم الكوميت مادخلش الحاوية"
[ "$(cat "$XDG_STATE_HOME/megaheds-home/last-deploy")" = "$(head_sha)" ] || fail "آخر نشر ناجح ماتسجلش"
say "pull يدوي: بيتلقط ويتعاد البناء، والحاوية بتعرف هي مبنية من أنهي كوميت"

# وبعد كده الدورة الساكتة تفضل ساكتة
before=$(logsize); : > "$DOCKER_LOG"
[ "$(run deploy)" = 0 ] || fail "quiet run failed"
[ "$(logsize)" = "$before" ] || fail "لسه بيكتب في اللوج من غير جديد"
grep -q "compose up" "$DOCKER_LOG" && fail "لسه بيعيد البناء من غير سبب"
say "بعد ما الحاوية والكوميت اتطابقوا: الدورة الساكتة ساكتة"

# --- الحاوية على كود قديم والملفات على الجديد: يعيد البناء حتى لو origin ما اتحركش ---------------
printf '%s' "deadbee" > "$DOCKER_RUNNING_SHA"
: > "$DOCKER_LOG"
[ "$(run deploy)" = 0 ] || fail "deploy failed: $(cat "$T/out")"
grep -q "compose up -d --build" "$DOCKER_LOG" || fail "الحاوية القديمة ماتصلحتش"
[ "$(cat "$DOCKER_RUNNING_SHA")" = "$(git -C "$MH_APP_DIR" rev-parse --short HEAD)" ] || fail "لسه على الكود القديم"
say "الحاوية اللي بتقول رقم غلط: بيتعاد بناؤها"

commit_push server-only
before=$(runs)
[ "$(run deploy)" = 0 ] || fail "deploy failed: $(cat "$T/out")"
[ "$(runs)" = "$before" ] || fail "بنى APK لكوميت ملمسش android/"
say "كوميت للسيرفر بس: النشر اشتغل والـ APK ما اتبناش"

android_push second
: > "$DOCKER_LOG"
[ "$(run deploy)" = 0 ] || fail "deploy failed: $(cat "$T/out")"
apk2=$(newest)
[ -n "$apk2" ] && [ "$apk2" != "$apk1" ] || fail "مفيش APK جديد بعد تغيير android/"
head -c 4000 "$MH_APP_DIR/android/build/index.html" | grep -q "$(basename "$apk2")" || fail "أحدث APK مش فوق في الصفحة"
[ -f "$apk1" ] || fail "النسخة القديمة اتشالت من أول بناء"
say "تغيير تاني في android: APK جديد فوق، والقديم لسه موجود"

# --- فشل بناء الـ APK مايوقفش السيرفر، وباين في الصفحة ----------------------------------------------
touch "$DOCKER_RUN_FAIL"
android_push third
[ "$(run deploy)" = 0 ] || fail "فشل الـ APK غيّر نتيجة النشر: $(cat "$T/out")"
grep -q "فشل APK" "$ST/apk.log" || fail "فشل الـ APK مش متسجل"
[ -f "$ST/apk-error" ] || fail "مفيش ملف بيقول إن البناء فشل"
head -c 4000 "$MH_APP_DIR/android/build/index.html" | grep -q "فشل" || fail "الصفحة مش بتقول إن البناء فشل"
[ "$(newest)" = "$apk2" ] || fail "الملف القديم اتغير بعد بناء فاشل"
rm -f "$DOCKER_RUN_FAIL"
say "بناء APK فاشل: السيرفر عادي، والخطأ في اللوج وفي صفحة 8091"

# --- من غير مفتاح توقيع بيقف ومابيعملش مفتاح جديد --------------------------------------------------
mv "$MH_APP_DIR/android/keys/mh.jks" "$T/key.away"
android_push fourth
[ "$(run deploy)" = 0 ] || fail "غياب المفتاح وقف النشر"
[ -f "$MH_APP_DIR/android/keys/mh.jks" ] && fail "عمل مفتاح جديد! ده كان هيخلي التحديث مش ينزل فوق القديم"
grep -q "مفتاح توقيع" "$ST/apk.log" || fail "مفيش كلام واضح عن المفتاح"
mv "$T/key.away" "$MH_APP_DIR/android/keys/mh.jks"
say "من غير مفتاح: وقف وقال كده، وماعملش مفتاح جديد"

# --- pause بيوقف الاتنين بأمر واحد -----------------------------------------------------------------
bash "$MH_APP_DIR/deploy/autodeploy.sh" pause >/dev/null
before=$(runs)
android_push fifth
[ "$(run deploy)" = 0 ] || fail "دورة وهو متوقف"
[ "$(runs)" = "$before" ] || fail "بنى APK وهو متوقف"
bash "$MH_APP_DIR/deploy/autodeploy.sh" resume >/dev/null
: > "$DOCKER_LOG"
[ "$(run deploy)" = 0 ] || fail "deploy failed: $(cat "$T/out")"
grep -q "^run " "$DOCKER_LOG" || fail "بعد الرجوع مابنىش الـ APK اللي فاته"
say "pause: النشر والـ APK وقفوا بأمر واحد، وresume رجّع الاتنين"

# --- the signing keys are never touched -----------------------------------------------------------
git -C "$T/other" pull -q origin main
mkdir -p "$T/other/android/keys"
echo "leaked" > "$T/other/android/keys/mh.jks"
git -C "$T/other" add -f android/keys/mh.jks && git -C "$T/other" commit -qm "keys!" && git -C "$T/other" push -q origin main
[ "$(run deploy)" != 0 ] || fail "a commit that tracks the keys should stop the deploy"
grep -q "مش هلمسها" "$XDG_STATE_HOME/megaheds-home/deploy.log" || fail "the keys guard did not fire"
[ -f "$MH_APP_DIR/android/keys/mh.jks" ] || fail "the keys on disk were disturbed"
say "keys: a commit tracking android/keys stops the deploy, the keys on disk are untouched"

# --- status and log --------------------------------------------------------------------------------
case "$(bash "$MH_APP_DIR/deploy/autodeploy.sh" status)" in *"الشغال دلوقتي"*) ;; *) fail "status does not work" ;; esac
case "$(bash "$MH_APP_DIR/deploy/autodeploy.sh" log 200)" in *"تم الرجوع"*) ;; *) fail "log does not show the rollback" ;; esac
say "status and log print"
echo "كل حاجة تمام"
