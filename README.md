# Megahed's Home (phase 1)

Installable web app (PWA) for the household: two accounts, Today, his money, the shared needs list with the monthly remaining, and a chat.
Node 22, one dependency (`pg`), Postgres. Arabic, right to left.

## Run it locally
Needs a Postgres. Any of these is fine: a local server, `docker run -e POSTGRES_PASSWORD=... -p 5432:5432 postgres`, or the compose file below.

```
export DATABASE_URL=postgres://postgres@127.0.0.1:5432/home
SETUP_CODE=choose-a-code node --no-warnings server.js     # http://localhost:3000
```

First visit: the setup form asks for `SETUP_CODE`, and the first account becomes the owner. The owner makes an invite code (Today > «دعوة المدام») for his wife.
The tables are created on boot, so an empty database is all it needs.

## Environment
| Name | Needed | What |
| --- | --- | --- |
| DATABASE_URL | always | the Postgres connection string. There is no file database: without it the app refuses to start. TLS follows the host: `db` or any single-label name is plain, a dotted host (Neon) gets TLS, and `?sslmode=disable` or `?sslmode=require` overrides both |
| SESSION_SECRET | production | 32+ random characters, signs login cookies |
| SETUP_CODE | first run | one time code to create the owner account |
| PUBLIC_ORIGIN | behind a proxy | the public address, e.g. `https://megahed.tail6c6fc1.ts.net:8443`. The CSRF check accepts it when the proxy rewrites `Host` |
| PORT | no | default 3000 |
| ALLOW_LOCAL_DB | tests only | lets `NODE_ENV=production` talk to a localhost database |

Guard: with `NODE_ENV=production` the app refuses to start when `DATABASE_URL` is missing or points at localhost/127.0.0.1, so a deploy can never quietly write to a database that disappears with the instance. A compose service name such as `db` is a real database on its volume, so it is allowed.

## Backup and restore
The whole household in one file: both accounts (with their password hashes), his accounts, salary and spending, the monthly household amount, recurring items, needs, and the chat.

- In the app: **فلوسي → نسخة احتياطية → نزّل نسخة** (owner only; `GET /api/export`, a JSON attachment).
- On the server, inside the container:
  ```
  sudo docker compose exec -T app node scripts/export.mjs - > backup-$(date +%F).json
  sudo docker compose exec -T app node scripts/restore.mjs - < backup-2026-12-15.json
  ```
  Restore runs in one transaction, so it either comes back whole or changes nothing. It refuses a database that already has data unless you add `--force`, which wipes it first.

Keep the file private: it contains password hashes.

## Tests
```
DATABASE_URL=postgres://postgres@127.0.0.1:5432/postgres npm test      # API + privacy + backup/restore
npm run test:ui                                                        # two phones in headless Chrome
```
The tests create and drop their own throwaway databases on the server in `DATABASE_URL`, so that account needs `CREATEDB`.

## Updates without an APK
`sw.js` is stamped with a hash of the app files. A new image gives phones a new worker; the app fetches it when opened (and every 30 minutes while open), switches to it and reloads once.

## Deploy on the home server (Docker + Tailscale Funnel)
Two containers: the app and its own Postgres. The database lives in the named volume `db`, so it survives restarts and rebuilds. Nothing is published except through Tailscale Funnel.

### First time, on the server: one paste, one question
```
sudo mkdir -p /opt/megaheds-home
sudo chown "$USER":"$USER" /opt/megaheds-home
cd /opt/megaheds-home
read -rp "paste the repo URL from GitHub, then Enter: " REPO
git clone "$REPO" .
DBPASS=$(openssl rand -hex 16)
printf 'POSTGRES_PASSWORD=%s\nDATABASE_URL=postgres://home:%s@db:5432/home\nSESSION_SECRET=%s\nSETUP_CODE=%s\nPUBLIC_ORIGIN=https://megahed.tail6c6fc1.ts.net:8443\n' "$DBPASS" "$DBPASS" "$(openssl rand -hex 32)" "$(openssl rand -hex 6)" > .env
chmod 600 .env
sudo docker compose up -d --build
sudo docker compose ps
curl -fsS http://127.0.0.1:8090/healthz; echo
sudo tailscale funnel --bg --https=8443 http://127.0.0.1:8090
sudo tailscale funnel status
curl -fsS https://megahed.tail6c6fc1.ts.net:8443/healthz; echo
grep SETUP_CODE .env
```
The `.env` holds every secret and is generated on the machine, so nothing secret is typed or committed. `.env` is in `.gitignore`.

### The public address
`tailscale funnel --https=8443` publishes the app on its own port. The portfolio keeps 443 exactly as it is: the two entries are independent, and `tailscale funnel status` lists both. Do not run `tailscale funnel reset`, it would unpublish the portfolio too.

### من الشبكة ومن بره
البرنامج بيسمع على `APP_BIND` (افتراضي `0.0.0.0`) على البورت `APP_PORT` (افتراضي ٨٠٩٠)، يعني:
- من الشبكة: `http://192.168.100.8:8090` من أي جهاز في البيت، من غير تونل.
- من بره: نفس اللينك القديم `https://megahead.tail6c6fc1.ts.net:8443` عبر الفانل، والفانل بيوجّه على `127.0.0.1:8090` اللي لسه شغال لما البايند يبقى `0.0.0.0`.
- عايز ترجّعه للسيرفر نفسه بس: `APP_BIND=127.0.0.1` في `.env` و`sudo docker compose up -d`.
- الإشعارات والتركيب على الموبايل محتاجين **https**، فمن لينك تيلسكيل بس. لينك الشبكة بيفتح البرنامج عادي بنفس البيانات، بس من غير تنبيهات ومن غير تركيب (المتصفح بيمنع الـ service worker على http).

### تعديل على السيرفر نفسه (من غير pull)
```
cd /opt/megaheds-home && sudo docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d
```
كده الكود بيتقرا من الفولدر نفسه مش من الصورة: تعدّل `public/` بـ nano وتعمل refresh، وتعدّل `server.js` أو `lib/` والسيرفر بيعيد تشغيل نفسه. للرجوع للوضع العادي:
```
cd /opt/megaheds-home && sudo docker compose -f docker-compose.yml -f docker-compose.dev.yml down && sudo docker compose up -d --build
```

### Update and redeploy (one line)
```
cd /opt/megaheds-home && git pull && sudo docker compose up -d --build
```
The browser code then updates itself; the image rebuild is what puts the new files on the server.

### Looking at it
```
sudo docker compose logs -f app
sudo docker compose ps
```

## الأذكار ومواعيد التنبيه
الأذكار كاملة من حصن المسلم (باب أذكار الصباح والمساء): https://www.hesnalmuslim.com/blog-27/
النص منقول بالتشكيل والتكرار كما ورد، والصياغة المسائية زي ما المصدر نصّ عليها. التنبيه بيوصل قبل الشروق بنص ساعة (أذكار الصباح) وقبل المغرب بنص ساعة (أذكار المساء)، ومحسوبة كل يوم لإسكندرية من غير إنترنت (`lib/solar.js`)، ومعايرة بدقيقة على تقويم الهيئة المصرية العامة للمساحة.

أيقونة الإشعار الصغيرة (badge) لازم تكون أبيض على شفاف: `public/badge-96.png`. أندرويد بيرسم الشكل من قناة الشفافية بس، فأي أيقونة ملوّنة بتطلع مربع أبيض جنب الإشعار.

## مواقيت الصلاة
المواقيت محسوبة على السيرفر في `lib/prayer.js`: طريقة الهيئة المصرية العامة للمساحة (الفجر 19.5°، العشاء 17.5°، والعصر على ظل المثل)، لإسكندرية، من غير إنترنت ومن غير أي طلب لموقع بره.
- شاشة **مواقيت الصلاة** من القائمة، وكارت في الرئيسية فيه الصلاة الجاية والعدّاد.
- التنبيه **مقفول من الأول** (البرنامج مايبدأش يبعت خمس إشعارات في اليوم من نفسه). تشغيله من الشاشة: وقت الأذان أو قبله بـ 5/10/15/20 دقيقة، وبيوصل بنفس إشعارات الويب والتطبيق.
- الفرق عن تقويم الهيئة اللي على الموبايل دقيقة أو دقيقتين (تلاتة في أقصى حال)، والمواقيت دايمًا بعده مش قبله، ووقت بداية كل صلاة متأخّر دقيقة احتياطًا. الشروق والمغرب بقوا من نفس الحساب اللي الأذكار بتستخدمه، فمافيش «مغرب» مختلف في شاشتين.
- اللي بيتبع أذان مسجد معيّن ياخد وقته من المسجد: دي حسابات فلكية، مش تقويم رسمي.

## «دلوقتي» والأخبار
**تلات كروت صغيرة في أول الرئيسية**: الحرارة، الدولار، الدهب. و**اختصار للأخبار** جنبهم بيفتح شاشة الأخبار.
السحب بيحصل **على السيرفر كل ساعة** وبيتخزن في جدول `live_cache`، فالموبايل ما بيكلمش أي موقع بره، والكروت بتفضل شغالة والنت مقطوع.

| الكارت | المصدر | ملاحظة |
| --- | --- | --- |
| الحرارة | [open-meteo](https://api.open-meteo.com/v1/forecast?latitude=31.2001&longitude=29.9187&current=temperature_2m,weather_code&timezone=Africa/Cairo) | إسكندرية، من غير مفتاح ولا حساب |
| الدولار | [open.er-api](https://open.er-api.com/v6/latest/USD) | **سعر السوق** مش سعر البنك المركزي، وبيتحدث مرة في اليوم |
| الدهب | [goldprice.org](https://data-asg.goldprice.org/dbXRates/EGP) | سعر الأونصة العالمي بالجنيه، والجرام 21 محسوب منه، **مش سعر الصاغة** |

### شاشة الأخبار (`#/news`)
ستة أقسام، كل قسم بحث عربي على جوجل نيوز (آر إس إس، من غير مفتاح ولا حساب)، وكل خبر مكتوب تحته اسم الجريدة ووقت نشره:

| القسم | البحث |
| --- | --- |
| رئاسة الوزراء | رئاسة الوزراء مصر |
| البنك المركزي | البنك المركزي المصري |
| الإجازات الرسمية | الإجازات الرسمية مصر |
| أسعار البنزين والسولار | أسعار البنزين مصر |
| وزارة التربية والتعليم | وزارة التربية والتعليم مصر |
| محافظة الإسكندرية | محافظة الإسكندرية |

- القيمة اللي مصدرها وقع بتفضل معروضة **بوقتها** («آخر تحديث قبل ٣ ساعات») بدل ما تختفي أو تقول خطأ. واللي ما اتسحبتش ولا مرة بتقول «مش متاح» — مفيش صفر ولا رقم مخترع في أي حال.
- القسم اللي ما بيرجعش أخبار بيفضل شغال، وبيبان «مفيش أخبار في الموضوع ده دلوقتي».
- **مش موجود:** أخبار مدرسة أحمد (المدرسة بتنشر على فيسبوك بس، وصفحتها مش بتاعتنا فمفيش قراية موثوقة)، وسعر البنك المركزي الرسمي (مافيش واجهة مجانية ليه).
- في الاختبارات: `LIVE_INTERVAL_MINUTES=0` بيقفل السحب خالص، عشان التستات ما تطلعش على النت.

## الميديا (MiniDLNA)
تاب **الميديا** بيقرا اللي على MiniDLNA اللي على السيرفر (بورت ٨٢٠٠) عن طريق ContentDirectory بتاع UPnP، ويعرض الفولدرات والملفات، والملف بيتشغل من عنوان MiniDLNA نفسه (مش بيتعدى على السيرفر).
- `MINIDLNA_URL` في `.env` (افتراضي `http://192.168.100.8:8200`).
- الملفات بتشتغل وإنت في البيت، لأن المتصفح بيحمّلها من عنوان الشبكة.
- الصيغ اللي المتصفح ما بيشغلهاش (mkv وavi وغيرها) بتظهر مكتوب عليها «مش بيتشغل هنا» بدل ما تفتح مشغل فاضي.
- لو الخدمة واقفة الشاشة بتقول كده، ومعاها أمر إعادة التشغيل.

## السيرفر (المراقبة)
شاشة **السيرفر** من القائمة (للمالك وحده): المعالج والرام والديسك وحرارة اللابتوب، والكونتينرات اللي واقفة.
- **منين الأرقام:** الـ webhook بتاع بوت n8n اللي على السيرفر (`deploy/n8n`). الوركفلو بيقرا `/proc` و`/sys` جوه حاوية n8n (دي أرقام الهوست نفسها) ويسأل `docker-proxy` عن الكونتينرات، ويرجع الرد JSON في طلب واحد. البرنامج بيكلمه كل ٢٠ ثانية وهو مفتوح (وفيه كاش ١٥ ثانية على السيرفر).
- **محمي بتوكن:** الـ Webhook شغال بـ Header Auth (هيدر `x-mh-token`)، والتوكن نفسه في `N8N_MONITOR_TOKEN` في `.env`. الـ webhook مش على الإنترنت العام (الفانل بيروح على 8090 بس)، والتوكن طبقة تانية.
- **مفيش رقم مخترع:** لو n8n مش بيرد، أو التوكن غلط، أو الرد أقدم من دقيقتين، الشاشة بتقول كده ومعاها الخطوات، ومش بتعرض قراءة قديمة كأنها دلوقتي. واللي الحاوية مش شايفاه (زي `/mnt/hdd`) بيتقال مش بيتخمّن.
- **التظبيط مرة واحدة:** استورد `deploy/n8n/mh-server-status.nodes.json` في الوركفلو، اعمل Credential من نوع Header Auth اسمها `MH Monitor Token`، وحط `N8N_MONITOR_URL` و`N8N_MONITOR_TOKEN` في `.env` وبعدين `sudo docker compose up -d`. التفاصيل في `deploy/n8n/README.md`.
- **الهارد الخارجي:** عشان `/mnt/hdd` يظهر، خدمة n8n محتاجة `- /mnt/hdd:/host/mnt/hdd:ro` في `docker-compose` بتاعها.

## الفواتير
شاشة **الفواتير** من القائمة: فاتورة واحدة بتتكرر (كل شهر، كل سنة، أو كل كام شهر)، وكل شهر ليه دفعة لوحده.
- **القالب والدفعة:** الفاتورة فيها الاسم والتصنيف (كهرباء، غاز، مياه، إنترنت، موبايل، مصاريف المدرسة، إيجار، قسط، تأمين، اشتراك) والمبلغ المتوقع (اختياري) ويوم الاستحقاق. والدفعة بتتسجل للشهر لوحدها (`bill_payments`، والشهر الواحد ليه دفعة واحدة بس)، فالشهر اللي فات بيفضل في السجل «متأخرة» لو مادفعتهوش، والشهر الجديد بيبدأ نضيف.
- **«اتدفعت»** بيسأل المبلغ الحقيقي (المتوقع جاهز جوّه الخانة)، ولو غلط فيه «رجّع» لمدة ٢٤ ساعة. السجل بيعرض كل الدفعات وآخر ١٢ مبلغ كأعمدة صغيرة.
- **الحالة:** اتدفعت، متأخرة (المعاد فات)، قريبة (خلال ٣ أيام)، لسه.
- **التنبيهات:** الساعة ٩ صباحًا بتوقيت القاهرة، قبل المعاد بـN أيام (٢ افتراضيًا)، ويوم المعاد، وصباح اليوم اللي بعده لو لسه مادفعتهاش. وهي داخلة في منظومة التذكيرات نفسها، يعني بتوصل كمنبّه دقيق في التطبيق وweb push.
- **«النهارده»:** الفواتير المستحقة خلال ٣ أيام أو المتأخرة بتظهر في الرئيسية.
- **خاص:** الفاتورة الخاصة بيشوفها ويدفعها ويعدّلها صاحبها بس، وفواتير البيت للاتنين.
- **الربط بشهري:** اختياري لكل فاتورة (مقفول افتراضيًا). لو اتفتح، الدفعة بتتسجل مصروف في «شهري» على أول حساب للي دفع، والرجوع بيشيل المصروف كمان.

## العربية
شاشة **العربية**: العربية والعداد، والحاجات اللي بتتغير (زيت، فلتر، كاوتش، بطارية، فحص، ترخيص، تأمين)، والبنزين.
- **العداد:** «حدّث العداد» بيسجله في سجل بتاريخ اليوم، والعداد مابيرجعش لورا (قراية أقل بتترفض برسالة).
- **الحاجات:** كل حاجة ليها مدة بالكيلو أو بالشهور (أو الاتنين)، و«الجاي» بيتحسب من آخر مرة اتعملت. «اتعملت» بتسجّلها بالكيلو الحالي والنهارده، فالجاية تبدأ من هنا. وفيه شريط تقدّم لكل حاجة.
- **التاريخ المتوقع للحاجة بالكيلو:** بيتقدّر من متوسط الكيلومترات في آخر ٦٠ يوم من سجل العداد. لو السجل مش كفاية، مفيش تقدير (مش بنخمّن).
- **البنزين:** سجّل اللترات والتكلفة والعداد، و«فل» أو لأ. الاستهلاك (كم/لتر) وتكلفة الكيلو بيتحسبوا من أول تعبئة فل لآخر تعبئة فل، واللترات هي كل اللي اتحط بينهم (حتى التعبئات النص). مش بنعرض رقم قبل تعبئتين فل.
- **التنبيهات:** الساعة ٩: قبل الترخيص والتأمين بـ٣٠ و٧ ويوم ويومهم، ولما المسافة تقرب من الزيت/الفلتر (٥٠٠ كم قبلها). وحاجات العربية المستحقة خلال أسبوع بتظهر في «النهارده».

## الجمعية
شاشة **الجمعية**: كل جمعية بشريك ثابت كل شهر، وعدد مشاركين، وبداية، وأدواري أنا.
- **الحساب كله من التاريخ:** الدور رقم n معاده بعد n-1 شهر من البداية، في يوم الدفع (أو يوم البداية). أنا بدفع كل دور، وبستلم في أدواري أنا، وكل دور بستلم فيه = المشاركين × الشريك. الصافي = اللي استلمته ناقص اللي دفعته، والفاضل = اللي لسه هدفعه.
- **التايملاين:** كل الأدوار بتواريخها، دوري أنا متعلّم بلون، وكل دور ليه «علّم» (دفعت / استلمت)، والدور اللي عدّى وماتعملش بيتقال «متأخر».
- **التنبيهات:** الساعة ٩ صباحًا يوم الشريك كل دور، و«دورك تستلم» في الدور اللي أنت بتستلم فيه.
- **خاص:** الجمعية الخاصة بيشوفها ويعدّلها صاحبها بس.
- **ملاحظة اختيارية** بأسماء المشاركين (نص عادي، من غير أرقام تليفونات).

## الويدجت على الشاشة الرئيسية
ويدجت أندرويد بحجمين: **٢×٢** (الصلاة الجاية والعداد) و**٤×٢** (وزيهم + ٣ حاجات من النهارده + أول فاتورة مستنية).
- **القراءة:** `GET /api/widget` بتوكن الجهاز نفسه، وبترجع JSON صغير (الصلاة الجاية بوقتها بالميلي ثانية، ٣ حاجات، ٣ فواتير).
- **التحديث:** الشل بيخزّن الرد في `Prefs` ويسأل كل نص ساعة بـ`JobScheduler`، وكمان أول ما الشاشة تتفتح (`USER_PRESENT`) وأول ما التطبيق يفتح.
- **العداد:** `Chronometer` بيتحسب من وقت الصلاة نفسه على الجهاز، فبيفضل صح بين السؤالين من غير ما نصحّي السيرفر.
- **الصدق:** لو السيرفر مش راد، الويدجت بيعرض آخر حاجة وصلته ومعاها «آخر تحديث قبل كذا»، ومابيخترعش رقم.
- **الضغط** بيفتح التطبيق على الرئيسية.
- **الاختبار:** الكود بيتكومبايل ويتحزم في الـAPK (البناء بيتأكد إن كلاسات الويدجت الأربعة اتبنت). اللي **مش** ممكن يتجرّب من غير موبايل: شكل الويدجت على شاشة حقيقية، وتحديث الشاشة بعد فتح القفل.

## ورق البيت (خزنة المستندات)
المستندات على السيرفر بس: مفيش سحابة ولا خدمة جديدة. الملفات في volume اسمه `docs` (`/data/docs` جوه الحاوية)، ومشفّرة **AES-256-GCM** بمفتاح `DOCS_KEY` من `.env`. الشكل على الديسك: غلاف ٤ بايت + IV عشوائي ١٢ بايت لكل ملف + tag ١٦ بايت + المشفّر، فملفين بنفس المحتوى مش بيتشابهوا، وأي عبث في الملف بيفشل فك التشفير بدل ما يرجع نص مقلوب.
- **التظبيط مرة واحدة:** `openssl rand -hex 32` وحط الناتج في `.env` كـ`DOCS_KEY`، والـvolume `docs:/data/docs` في `docker-compose` (موجود في الملف)، وبعدين `sudo docker compose up -d --build`. من غير المفتاح الشاشة بتقول الخطوات دي والرفع مرفوض ٥٠٣، ومفيش مفتاح بيتولّد لوحده.
- **مهم:** خد نسخة من `DOCS_KEY` بره السيرفر (مدير باسوردات). ضياعه معناه إن كل المستندات بقت مش مقروءة، ومفيش طريقة ترجّعها.
- **النسخة الاحتياطية:** صفوف المستندات في الـJSON، والملفات نفسها في الـvolume. خلي الباكاب اليومي (restic) ياخد `/var/lib/docker/volumes/<اسم المشروع>_docs/_data` كمان، وإلا الـJSON هيبقى من غير صور.
- **الحجم:** ١٥ ميجا للملف، والصور بتتصغّر على الموبايل قبل الرفع، والشاشة بتعرض المساحة المستخدمة وتحذّر عند ٨٠٪.
- **الخصوصية:** المستند «خاص» بيشوفه ويقراه ويمسحه صاحبه بس.

## تنبيهات السيرفر (للمالك)
تحت أرقام شاشة «السيرفر» فيه بطاقة **تنبيهات السيرفر**: مفتاح لكل نوع، وحدّ لكل نوع، ووقت هدوء.
- **إيه اللي بيتبعت:** حاوية من `CONTROL_CONTAINERS` واقفة (بعد قراءتين ورا بعض)، الديسك عدّى ٨٥٪ تحذير و٩٣٪ خطر، حرارة المعالج عدّت الحد ٣ قراءات، السواب بيستخدم كتير، الباكاب اليومي عدّى ٣٠ ساعة، والمراقبة نفسها (n8n) مش بترد من ١٠ دقايق.
- **مرة واحدة بس:** المشكلة بتتنبّه لما تتأكد، وبعدها سكوت لحد ما تتحل، وساعتها بيجي «رجع طبيعي» مرة واحدة. الحالة محفوظة في جدول `alert_state`، فإعادة تشغيل البرنامج مابتخليش نفس المشكلة تتبعت تاني. الضغط على التنبيه بيفتح شاشة السيرفر.
- **كل دقيقتين:** الدورة شغالة جوه البرنامج (`ALERTS_INTERVAL_MINUTES`، الافتراضي ٢، و`0` بيقفلها).
- **وقت الهدوء:** لو شغّال، التنبيهات الجديدة بتستنى لبعد الهدوء ومابيتلغيش؛ «رجع طبيعي» بييجي عادي.
- **حد حقيقي:** لو السيرفر نفسه فاصل، مفيش حاجة عليه تقدر تنبّه. الحل الاختياري (مش مبني في البرنامج): خدمة مراقبة من بره تضرب `https://megahed.tail6c6fc1.ts.net:8443/healthz`. بيرجع `ok <كوميت>` طول ما البرنامج والداتابيز شغالين، و٥٠٣ لو الداتابيز وقعت. أي خدمة مجانية بتنبّهك لما مايردش.

### الباكاب: عمر آخر باكاب ناجح
محتاجش أي ملف إضافي ولا تعديل في سكربت الباكاب: النود بيقرا **مستودع restic نفسه** اللي تحت `/mnt/hdd/backup-restic`. أحدث `mtime` في `snapshots/` هو وقت آخر باكاب نجح، لأن restic بيكتب الـsnapshot في الآخر بعد ما يخلص. ومجلد `locks` بيتشال من الحساب (قفل باكاب شايف دلوقتي مش دليل نجاح)، وكذلك `cache` و`tmp`. ولو `snapshots` مش موجود، بيبص على `index/` وبعدين على المستودع كله.
- لو عايز دقة أكتر (وقت النجاح بالظبط مش وقت آخر كتابة): سطر واحد في آخر `/usr/local/bin/nc-backup.sh` بعد ما الباكاب ينجح: `touch /mnt/hdd/backup-restic/.last-ok`. والنود بياخده بالأولوية لو موجود. **اختياري تمامًا.**
- الشرط الوحيد إن حاوية n8n تكون شايفة الهارد: نفس سطر `- /mnt/hdd:/host/mnt/hdd:ro` اللي فوق (اللي بيخلي `/mnt/hdd` يظهر في شاشة السيرفر أصلًا).
- وبعد كده استورد `deploy/n8n/mh-server-status.nodes.json` تاني في n8n، لأن النسخة القديمة مابتجيبش عمر الباكاب. لو النود القديم لسه شغال، بطاقة التنبيهات بتقول بصراحة إن تنبيه الباكاب مش شغال.

## التحديث الاتوماتيكي
السيرفر بيحدّث نفسه: `deploy/autodeploy.sh` بيبص على `origin/main` كل دقيقتين (systemd timer للمستخدم)، ولو الكوميت اتغيّر بيعمل `git merge --ff-only` وبعدين `docker compose up -d --build`، وبيسجّل الكوميت اللي نشره والنتيجة. لو مفيش جديد مابيكتبش حاجة.
- التركيب مرة واحدة: `bash deploy/install-autodeploy.sh` (بيكتب الوحدتين في `~/.config/systemd/user`، ويشغّل التايمر، ويفعّل `enable-linger` بـ sudo عشان يفضل شغال بعد ما تقفل الجلسة).
- الحالة: `bash deploy/autodeploy.sh status` — اللوج: `bash deploy/autodeploy.sh log 40`.
- وقف مؤقت: `bash deploy/autodeploy.sh pause` — رجوع: `bash deploy/autodeploy.sh resume`.
- رجوع لآخر كوميت كان شغال: `bash deploy/rollback.sh` (بينشر ويرجع، وبيوقف الاتوماتيك عشان الكوميت الوحش ما يرجعش، وبيحتفظ بالطريق للرجوع التاني).
- قفل واحد (`/tmp/megaheds-home-deploy.lock`) بيتشارك مع `scripts/apk.sh`، فمفيش نشر في نص بناء APK. الكوميت اللي فشل ما بيتكررش. أي كوميت فيه ملفات من `android/keys` بيوقف النشر قبل ما يلمس حاجة.

## الـ APK بيبني لوحده كمان
`deploy/apk-autobuild.sh` بيشتغل في آخر نفس الدورة بتاعة التايمر، بعد خطوة النشر. بيبص على شجرة `android/` في الكوميت الشغال:
- **مفيش تغيير في `android/`** → مفيش أي حاجة بتحصل: لا docker ولا لوج.
- **فيه تغيير** → بيبني APK جديد ويحطه في `android/build` اللي بيتقدّم على 8091، والصفحة بتعرض أحدث نسخة فوق بزر واحد والباقي تحته (بيحتفظ بآخر ٥).
- **فشل البناء** → السيرفر بيكمل عادي، والخطأ بيتكتب في `apk.log`، وبيبان في `autodeploy.sh status`، وبيتكتب بالأحمر على صفحة 8091 نفسها.
- **مفتاح التوقيع** مش بيتعمل ولا بيتغيّر هنا: `android/keys/mh.jks` بيتعمله mount للقراءة بس. لو مش موجود بيوقف ويقول، ومش بيعمل مفتاح جديد (مفتاح جديد = التحديث مش هينزل فوق التطبيق اللي على الموبايل).

  كل حاجة عن المفتاح في `android/keys` (مش في git، وبياخد نسخة احتياطية معاه):

  | الملف | إيه ده |
  | --- | --- |
  | `mh.jks` | المفتاح نفسه. عمره ما بيتعمل ولا بيتغيّر تلقائيًا. |
  | `mh.pass` | باسورده، صلاحياته ٦٠٠. مابقاش مكتوب في `build.sh`. |
  | `mh-cert.sha256` | بصمة الشهادة. أول بناء بيسجّلها، وبعد كده كل بناء بيقارنها، ولو اختلفت بيوقف قبل ما يطلع APK. |
  | `version-code` | آخر `versionCode` استخدم. بيمشي لفوق بس، فمفيش تحديث بيرجع لورا. |

  `deploy/apk-key.sh` هو اللي بيقرا الأربعة وبيطبعهم للبناء (`MH_KEY_PASS`, `MH_CERT_SHA256`, `BUILD_CODE`). مفتاح جديد بيتعمل في حالة واحدة بس: أول تنصيب، وبأمر صريح `MH_INIT_KEY=1 bash deploy/apk-key.sh`. ضياع المجلد ده معناه إن التطبيق مش هيتحدّث تاني غير بتثبيت يدوي.
- البناء بيحصل في نسخة شغل منفصلة (worktree) عن مجلد البرنامج، وقفل النشر بيتاخد لثواني بس، فالنشر مش بيتقفل ورا البناء.
- الحالة: `bash deploy/apk-autobuild.sh status` — اللوج: `bash deploy/apk-autobuild.sh log 40`.
- وقف الاتنين بأمر واحد: `bash deploy/autodeploy.sh pause` (النشر والـ APK)، والرجوع `resume`. ولو عايز توقف الـ APK لوحده: `bash deploy/apk-autobuild.sh pause`.
- الصفحة من الديسك من غير بناء: `bash deploy/apk-autobuild.sh index`.
- الـ APK بيتقدّم على 8091 على كل العناوين زي البرنامج: من الشبكة المحلية (`http://192.168.100.8:8091`) ومن تيلسكيل (`http://100.x.x.x:8091`). مش على الإنترنت العام، لأن الفانل بيتوجّه على 8090 بس. اللي بيتقدّم ملفات `android/build` للقراءة بس، ومفيش أي مفاتيح جواها (`android/keys` مش في الفولدر ده).

## Not in phase 1
Notifications, schedules, adhkar, wird, coffee counter, her private screen, Nextcloud/server, offline writes (offline the app opens and shows the last data it saw, but adding things needs a connection).

## التحكم في السيرفر والحسابات (للمالك بس)

شاشتين في الدرج، **للمالك وحده**، وكل أمر فيهما بيمر على نفس البوابة:

- **مين**: `role=owner` في السيرفر، مش في الواجهة.
- **من فين**: ممنوع من الفانل العام — أي طلب فيه هيدر `Tailscale-Funnel-Request` بيترفض 403.
  التحكم من شبكة البيت أو من تيلسكيل بس.
- **الباسورد**: `POST /api/control/unlock` بالباسورد بيدي تصريح موقّع صالح **٥ دقايق**، وكل أمر
  لازم يبعته في `x-mh-grant`. التصريح مابيتخزنش في الداتابيز، وبيتحقق منه في كل طلب.
- **السجل**: كل أمر — نجح أو فشل، وكمان فتح الباسورد — بيتكتب في `audit_log` (مين، إيه، على إيه،
  إمتى، النتيجة، والعنوان)، وبيتقري من نفس الشاشة (`GET /api/audit`).

**التحكم** (`/api/control/*`): الحاويات (قايمة، بدء، إيقاف، ريستارت، آخر ٢٠٠ سطر لوج)، المساحة،
تحميلات qBittorrent، «نيّم السيرفر» بمدة (٥ دقايق → ٤ ساعات زي البوت)، و«ريستارت البرنامج». كل ده
بيمشي على webhook واحد في n8n اسمه `mh-control` — البرنامج مابيشوفش docker socket ولا بيشغّل أوامر.

الوركفلو (`deploy/n8n/mh-control.nodes.json`) مبني على أوامر بوت الموميغا بتاعه نفسه:

| الأمر | بيعمل إيه | منين في البوت |
| --- | --- | --- |
| `list` | `GET http://docker-proxy:2375/containers/json?all=true` | `Server Commands` |
| `start` / `stop` / `restart` | `POST /containers/{id}/start` أو `/stop?t=10` أو `/restart?t=10` | `Server Commands` و`Wake Services` |
| `logs` | `GET /containers/{id}/logs?stdout=1&stderr=1&tail=N` وبعدها بيتشال هيدر الستريم | جديد (نفس الـAPI) |
| `disk` | `fs.statfsSync` على `/` وعلى اللي مربوط من الهوست | `buildDiskLines` |
| `downloads` | `POST /api/v2/auth/login` ثم `GET /api/v2/torrents/info` بالـSID | `qB Auth List` + `Fetch Torrents` |
| `suspend` | كتابة المدة في `/home/node/.n8n/rest-request` (الجسر على الهوست هو اللي بينيّم) | `Request Suspend` |
| `restart` | ريستارت حاوية `megaheds-home` | جديد — **مفيش ريستارت للجهاز كله في البوت** |

`CONTROL_CONTAINERS` الافتراضي هو الحاويات الستة اللي على سيرفره فعلًا: `megaheds-home-app`,
`megaheds-home-db`, `n8n`, `jellyfin`, `vaultwarden`, `nextcloud`. **nextcloud مش جزء من البرنامج ده**
(شيلناه في البند ١) — وجوده في القايمة بس عشان يشوفه ويعمل له ريستارت من الشاشة، ولو مش عايزه
بيشيله من السطر في `.env`.

**اللي ماجاش زي ما هو من بوت n8n، وليه:** فحص المالك بتيليجرام (بقى Header Auth + بوابة البرنامج)،
ونود Gemini والأسئلة الحرة، وفحص كل ٥ دقايق (شغّال في البوت خلاص)، وقايمة أسماء الخدمات المكتوبة
في `/restart` (بقت `CONTROL_CONTAINERS` في `.env`)، ووضع «الراحة الخفيف» اللي بيوقف qbittorrent
وhomepage (الشاشة بتنيّم السيرفر نوم حقيقي بس — إيقاف خدمات من غير ما يطلب مش من شغله)، وأي باسورد
أو توكن مكتوب في الملف (بيتقرا من متغيرات بيئة n8n). **أسماء الحاويات من `CONTROL_CONTAINERS` في `.env` وبس**، وأي اسم
مش فيها بيترفض قبل ما يوصل لـ n8n.

**الحسابات** (`/api/users`): كل اللي عندهم حساب — الاسم، التليفون، الدور، آخر استخدام، الأجهزة،
مقفول ولا لأ، وباسورد ضعيف ولا لأ. والأوامر: إضافة، قفل/فتح، وحذف.

- **القفل** بيوقف الدخول وكل جهاز داخل بحسابه: التوكنات بتتمسح، والجلسات بترفض من عمود
  `users.locked` اللي بيتقرا في كل طلب. ومابيمسحش ولا صف من بياناته.
- **الحذف** مابيخلّيش بيانات يتيمة: لو الحساب ليه أي صف في البيت (فلوس، مرتبات، مصروفات،
  احتياجات، شات، مواعيد، ورد، ملفات، قهوة، أجهزة) الحذف بيترفض ويقول «اقفله بدل ما تحذفه».
  الحذف بيتم للحساب اللي مالوش أي صف.
- **المالك مابيقفلش ولا يحذف نفسه** — السيرفر بيرفض.

## الوصول من بره البيت (تيلسكيل HTTPS)

البرنامج بيتقدّم على `127.0.0.1:8090`. عشان يبقى HTTPS جوه تيلسكيل (خدمة العمل، التثبيت،
والتحديث الذاتي بيشتغلوا من غير مشاكل)، مرة واحدة على السيرفر:

```bash
sudo tailscale serve status                                  # اللي متقدّم دلوقتي
sudo tailscale serve --bg --https=8443 http://127.0.0.1:8090
```

**443 سايب للبورتفوليو والفانل — ماتلمسوش.** لو 8443 مشغول، استخدم بورت تاني وحدّث
`Shell.OUT` و`PUBLIC_ORIGIN` بنفس البورت. تفاصيل إيه بيشتغل من فين: [`docs/ACCESS.md`](docs/ACCESS.md).
