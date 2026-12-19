# مراقبة السيرفر (mh-monitor)

بيّكتب أرقام اللابتوب اللي البرنامج شغال عليه في ملف JSON صغير، وشاشة **السيرفر** في البرنامج بتقرا الملف ده.

## ليه بره الحاوية

البرنامج منشور على الإنترنت (Tailscale Funnel)، وبيشيل فلوس البيت. لو الحاوية شافت `/var/run/docker.sock`، أي ثغرة في البرنامج تبقى root على السيرفر. عشان كده القراءة بتحصل على الهوست، والحاوية بتشوف ملف واحد للقراءة بس (`/monitor/status.json`، من `docker-compose.yml`).

## إيه اللي بيتقرا

| الرقم | المصدر |
| --- | --- |
| المعالج % وكل نواة | `/proc/stat`، فرق ثانية واحدة بين قراءتين |
| الحمل (١ / ٥ / ١٥ دقيقة) | `/proc/loadavg` |
| الرام والسواب | `/proc/meminfo` (`MemAvailable`، مش `MemFree`) |
| الديسك | `df` للجذر و`/home` و`/mnt/*` و`/media/*` بس |
| الحرارة | `/sys/class/thermal` و`/sys/class/hwmon` (coretemp)؛ القيم اللي مش معقولة بتتشال |
| الكونتينرات | `docker ps -a` |
| مدة التشغيل والنواة | `/proc/uptime` و`/proc/sys/kernel` |

اللي ما اتقريش بيتشال من الملف (زي الحرارة لو مفيش حساس)، واللي دوكر رفض يرد عليه بيتقال في `docker_error` — مفيش صفر بيتكتب مكان الحقيقة.

## التركيب

```
cd /opt/megaheds-home && sudo bash deploy/monitor/install.sh
```

بيحط `mh-monitor.sh` في `/usr/local/bin`، والوحدة في `/etc/systemd/system`، ويشغّل `megaheds-monitor.service`. الوحدة شغالة كـ root لأنها بتسأل دوكر، وبتقرا بس.

## التغيير

- الفاصل: `MH_MONITOR_INTERVAL` (ثواني، الافتراضي ٣٠) في الوحدة.
- مكان الملف: `MH_MONITOR_OUT`.
- بعد أي تعديل: `sudo systemctl daemon-reload && sudo systemctl restart megaheds-monitor`.
- قراءة واحدة على طول: `sudo mh-monitor.sh --once`.
