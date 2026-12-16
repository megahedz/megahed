#!/usr/bin/env bash
# Megahed's Home - undo the last deploy.
#
#   bash deploy/rollback.sh              back to the commit that was running before the last deploy
#   bash deploy/rollback.sh <commit>     back to a commit you name (git log --oneline shows them)
#
# It puts the code back, rebuilds the stack, waits for the app to be healthy, and stops the
# automatic deploys so the same bad commit does not come straight back. When he is happy:
#   bash deploy/autodeploy.sh resume
set -euo pipefail

APP_DIR=${MH_APP_DIR:-/opt/megaheds-home}
STATE=${XDG_STATE_HOME:-$HOME/.local/state}/megaheds-home
LOCK=${MH_DEPLOY_LOCK:-/tmp/megaheds-home-deploy.lock}
LOG=$STATE/deploy.log
mkdir -p "$STATE"

ts() { date '+%Y-%m-%d %H:%M:%S'; }
log() { printf '%s %s\n' "$(ts)" "$*" | tee -a "$LOG"; }

cd "$APP_DIR"
exec 9>"$LOCK"
if ! flock -w 900 9; then
  echo "فيه نشر أو بناء شغال دلوقتي، استنى دقيقة وجرب تاني."
  exit 1
fi

cur=$(git rev-parse HEAD)
target=${1:-$(cat "$STATE/previous-commit" 2>/dev/null || true)}
if [ -z "$target" ]; then
  echo "مفيش كوميت مسجل للرجوع. اكتب الكوميت اللي عايزه: bash deploy/rollback.sh <commit>"
  echo "الأخيرة عندك:"; git log --oneline -5
  exit 1
fi
if ! git rev-parse --verify --quiet "$target^{commit}" >/dev/null; then
  echo "الكوميت ده مش موجود في المستودع: $target"
  exit 1
fi
target=$(git rev-parse "$target")

log "رجوع من $(git rev-parse --short "$cur") إلى $(git rev-parse --short "$target")"
git reset --hard "$target" >/dev/null
if ! docker compose up -d --build; then
  log "فشل البناء أثناء الرجوع - البرنامج على $(git rev-parse --short HEAD)، شوف: docker compose logs --tail 40 app"
  exit 1
fi

ok=0
for i in $(seq 1 60); do
  cid=$(docker compose ps -q app 2>/dev/null || true)
  st=$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$cid" 2>/dev/null || echo none)
  case $st in
    healthy) ok=1; break ;;
    unhealthy|exited|dead) break ;;
  esac
  sleep 2
done
if [ "$ok" != 1 ]; then
  log "الرجوع اتعمل بس البرنامج مش سليم - شوف: docker compose logs --tail 40 app"
  exit 1
fi

# keep the way back open: the commit we just left becomes the one a second rollback returns to
echo "$cur" > "$STATE/previous-commit"
# and keep the automatic deploy off the commit we backed away from, until a newer one lands
echo "$cur" > "$STATE/failed-commit"
bash "$APP_DIR/deploy/autodeploy.sh" pause >/dev/null

log "تم الرجوع: شغال على $(git rev-parse --short HEAD) - $(git log -1 --pretty=%s)"
echo
echo "البرنامج رجع على $(git rev-parse --short HEAD)."
echo "الاتوماتيك وقف لحد ما تقول: bash $APP_DIR/deploy/autodeploy.sh resume"
