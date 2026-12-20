#!/usr/bin/env bash
# Megahed's Home - install the automatic deploy as a systemd timer for this user.
#
#   bash deploy/install-autodeploy.sh
#
# It writes two unit files into ~/.config/systemd/user, turns the timer on, and runs one check so
# he can see it work. Nothing to edit by hand. Undo with:
#   systemctl --user disable --now megaheds-autodeploy.timer
set -euo pipefail

APP_DIR=${MH_APP_DIR:-/opt/megaheds-home}
# USER مش مضمون موجود (مثلًا لو السكربت اتشغّل من cron أو بـ sudo -i)
U=${USER:-$(id -un)}
here=$(cd "$(dirname "$0")" && pwd)
export XDG_RUNTIME_DIR=${XDG_RUNTIME_DIR:-/run/user/$(id -u)}
unit_dir=${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user

[ -d "$APP_DIR/.git" ] || { echo "مش لاقي مستودع git في $APP_DIR - عدّل MH_APP_DIR أو انقل المجلد"; exit 1; }
command -v systemctl >/dev/null || { echo "مفيش systemd على الجهاز ده"; exit 1; }
if ! systemctl --user show-environment >/dev/null 2>&1; then
  echo "systemd بتاع المستخدم مش شغال. جرّب: export XDG_RUNTIME_DIR=/run/user/$(id -u)"
  exit 1
fi

mkdir -p "$unit_dir"
sed "s|@APP_DIR@|$APP_DIR|g" "$here/systemd/megaheds-autodeploy.service.in" > "$unit_dir/megaheds-autodeploy.service"
cp "$here/systemd/megaheds-autodeploy.timer" "$unit_dir/megaheds-autodeploy.timer"
chmod +x "$here/autodeploy.sh" "$here/rollback.sh" "$here/apk-autobuild.sh" 2>/dev/null || true

systemctl --user daemon-reload
systemctl --user enable --now megaheds-autodeploy.timer

# the timer has to keep running when he closes the session, not only while he is logged in
if [ "$(loginctl show-user "$U" --property=Linger --value 2>/dev/null || echo no)" != "yes" ]; then
  echo "بشغّل الخدمة بعد ما تقفل الجلسة (محتاجة sudo مرة واحدة)…"
  # -n: لو sudo محتاج باسورد، منقفش مستنيين؛ بنقول الأمر بالظبط بدل ما التثبيت يتعلق في نصه
  if ! sudo -n loginctl enable-linger "$U" 2>/dev/null; then
    echo
    echo "محتاج سطر واحد زيادة منك عشان الخدمة تفضل شغالة بعد ما تقفل الجلسة:"
    echo "    sudo loginctl enable-linger $U"
    echo "(من غير السطر ده، التحديث بيشتغل طول ما انت داخل على الجهاز بس)"
  fi
fi

# الستاك اللي اتبنى قبل التثبيت هو اللي شغال دلوقتي: بنسجّله «منشور» عشان أول دورة في التايمر
# ماتعيدش نفس البناء من غير داعي. لو الحاوية مش سليمة، مابنسجلش حاجة والتايمر هيعيد البناء لوحده.
STATE=${XDG_STATE_HOME:-$HOME/.local/state}/megaheds-home
mkdir -p "$STATE"
cid=$(cd "$APP_DIR" && docker compose ps -q app 2>/dev/null || true)
health=$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$cid" 2>/dev/null || echo none)
if [ -n "$cid" ] && [ "$health" = "healthy" ]; then
  (cd "$APP_DIR" && git rev-parse HEAD) > "$STATE/last-deploy"
  echo "مسجل إن اللي شغال دلوقتي هو $(cd "$APP_DIR" && git rev-parse --short HEAD) (الحاوية سليمة)."
else
  echo "الحاوية مش سليمة دلوقتي (${health}), فالتايمر هيعيد البناء في أول دورة."
fi

echo
echo "== تجربة واحدة دلوقتي =="
systemctl --user start megaheds-autodeploy.service || true
systemctl --user --no-pager status megaheds-autodeploy.timer | sed -n '1,4p'
echo
echo "== آخر سطور اللوج =="
bash "$here/autodeploy.sh" log 20
echo
echo "تمام. الحالة: bash $APP_DIR/deploy/autodeploy.sh status"
