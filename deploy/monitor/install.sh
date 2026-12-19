#!/usr/bin/env bash
# One paste on the home server: put the collector in place and start it.
#   cd /opt/megaheds-home && sudo bash deploy/monitor/install.sh
# It only adds a script, a systemd unit and the folder the app reads. Nothing else is touched,
# and no service of his is restarted.
set -euo pipefail

[ "$(id -u)" = 0 ] || { echo "شغّله بـ sudo: sudo bash deploy/monitor/install.sh"; exit 1; }

here=$(cd "$(dirname "$0")" && pwd)

install -D -m 755 "$here/mh-monitor.sh" /usr/local/bin/mh-monitor.sh
install -D -m 644 "$here/megaheds-monitor.service" /etc/systemd/system/megaheds-monitor.service
mkdir -p /var/lib/megaheds-monitor
chmod 755 /var/lib/megaheds-monitor

systemctl daemon-reload
systemctl enable --now megaheds-monitor.service

# one reading right now, so the app has something to show before the first loop tick
/usr/local/bin/mh-monitor.sh --once >/dev/null || true

sleep 1
echo
systemctl --no-pager --lines=0 status megaheds-monitor.service | head -5 || true
echo
if [ -s /var/lib/megaheds-monitor/status.json ]; then
  echo "القراءة الأولى:"
  head -c 400 /var/lib/megaheds-monitor/status.json; echo
  echo
  echo "شاشة «السيرفر» في البرنامج هتلاقي الأرقام دلوقتي."
else
  echo "الملف ما اتكتبش. بص على اللوج: journalctl -u megaheds-monitor -n 30"
fi
