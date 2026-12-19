# مراقبة السيرفر من بوت n8n

شاشة **السيرفر** في البرنامج بتقرا الأرقام من webhook في بوت `Momega_bot`. الوركفلو موجود على سيرفره، والقراءة بتتم جوه حاوية n8n.

## الملفات

| الملف | إيه ده |
| --- | --- |
| `mh-server-status.nodes.json` | الـ نودز الجديدة بس (Webhook + Code) — الصقهم في الوركفلو الشغال (Ctrl+V على الكانفس) |
| `Momega_bot_v11.json` | الوركفلو كامل (v10 + النودز الجديدة) لو تحب تستورد نسخة كاملة |

## اللي بيتضاف

- **Webhook: Server Status** — `GET /webhook/mh-server-status`، الرد من آخر نود، ومحمي بـ Header Auth (هيدر `x-mh-token`).
- **Server Status (read-only)** — بيقرا ويحسب بس، مش بيعمل أي حاجة على السيرفر:
  - المعالج: `/proc/stat` بفرق ٤٠٠ مللي (النسبة الكلية + كل نواة)، والحمل من `/proc/loadavg`.
  - الرام والسواب: `/proc/meminfo` (`MemAvailable`).
  - الديسك: `statfs` على `/` (ديسك النظام)، و`/home` لو ديسك لوحده، و`/host/mnt/hdd` للهارد الخارجي.
  - الحرارة: `/sys/class/thermal` و`/sys/class/hwmon` (coretemp).
  - الكونتينرات: `GET http://docker-proxy:2375/containers/json?all=true` — قراءة بس.

## اللي هو بيعمله (مرة واحدة)

1. الصق النودز في الوركفلو (أو استورد `Momega_bot_v11.json`)، وتأكد إن الوركفلو **Active**.
2. اعمل Credential من نوع **Header Auth** اسمها `MH Monitor Token`:
   - Header Name: `x-mh-token`
   - Header Value: توكن طويل عشوائي، مثل ناتج `openssl rand -hex 24`
3. في نود الـ Webhook اختار الـ Credential دي.
4. في `.env` بتاع البرنامج:
   ```
   N8N_MONITOR_URL=http://192.168.100.8:5678/webhook/mh-server-status
   N8N_MONITOR_TOKEN=<نفس التوكن>
   ```
   وبعدها `cd /opt/megaheds-home && sudo docker compose up -d`.
5. عشان الهارد الخارجي يظهر: في `docker-compose` بتاع n8n ضيف للخدمة `- /mnt/hdd:/host/mnt/hdd:ro` (من غيرها الشاشة بتقول إنه مش مربوط).

## اختبار سريع من السيرفر

```
curl -s -H "x-mh-token: $TOKEN" http://192.168.100.8:5678/webhook/mh-server-status | head -c 400
```

من غير الهيدر المفروض يترفض (401/403). ولو رد `{"ok":false,"why":"التوكن مش واصل..."}` يبقى الـ Auth اتفصل من الـ Webhook.

## ليه الأرقام دي صح جوه الحاوية

- `/proc/meminfo` و`/proc/stat` و`/proc/loadavg` مش معزولة في دوكر: الحاوية بتشوف أرقام الهوست (حدود الحاوية نفسها في `/sys/fs/cgroup`، وإحنا مش بنقراها).
- `statfs('/')` جوه الحاوية بيعدي على الفل سيستم اللي تحت الـ overlay، يعني ديسك النظام على الهوست. لو `docker` نفسه على ديسك تاني، الرقم هيبقى بتاع الديسك ده.
- `/home` لو على نفس ديسك النظام مش بيتكرر كسطر، لأن الرقم هو هو.
- `/mnt/hdd` مش شايفه الحاوية غير لما يبقى مربوط (volume).
- لو حساس الحرارة مش ظاهر للحاوية، الشاشة بتقول «مفيش حساس» بدل ما تخترع رقم.
