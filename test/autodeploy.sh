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
export DOCKER_LOG=$T/docker.log DOCKER_FAIL=$T/docker.fail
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
exit 0
EOF
chmod +x "$T/bin/docker"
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
cp "$repo/deploy/autodeploy.sh" "$repo/deploy/rollback.sh" "$T/app/deploy/"
echo "secret" > "$T/app/android/keys/mh.jks"
echo "android/keys/" > "$T/app/.gitignore"
echo one > "$T/app/file.txt"
git -C "$T/app" add -A && git -C "$T/app" commit -qm "first" && git -C "$T/app" push -q origin main
first=$(head_sha)
git -C "$T/other" pull -q origin main

# --- nothing moved: silent, and nothing is built --------------------------------------------------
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
[ -s "$DOCKER_LOG" ] && fail "it rebuilt the same commit again"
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
grep -q "تغييرات محلية" "$XDG_STATE_HOME/megaheds-home/deploy.log" || fail "a dirty tree was not reported"
git -C "$MH_APP_DIR" checkout -q -- file.txt
say "dirty tree: refused and said so"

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
