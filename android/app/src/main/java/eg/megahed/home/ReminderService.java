package eg.megahed.home;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.IBinder;
import android.os.Looper;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.Set;

/**
 * The reminders, delivered by Android itself instead of the browser's push, which a WebView does
 * not have. It asks the server what is due, raises one notification per item, and remembers what it
 * already showed today so nothing fires twice. Tapping a notification opens the app on the screen
 * that reminder is about, using the same links the web app already understands.
 *
 * The service says out loud what happened on its last round (the static fields below, mirrored in
 * prefs), so the app's التنبيهات card can show whether it is asking the server at all. A reminder
 * that silently stops asking is the one failure he can never see by looking at the screen.
 */
public class ReminderService extends Service {
    static final String CHANNEL = "mh-reminders";        // the reminders themselves: high, so they arrive
    // قناة الخدمة: معرّف جديد. أندرويد بيثبّت **اسم** القناة أول مرة بتتعمل، فلو غيّرنا الاسم على
    // نفس المعرّف القديم (mh-service) كان هيفضل «تذكيرات البيت» على تليفونه — قناتين بنفس الاسم
    // وواحدة منهم مكتومة بالغلط. المعرّف الجديد بيضمن إن الاسم الجديد يبان فعلاً.
    static final String QUIET = "mh-service2";
    static final String QUIET_OLD = "mh-service";
    static final int FOREGROUND_ID = 4712;
    private static final long EVERY_MS = 60_000L;
    // لون البرنامج على أيقونة الإشعار (أندرويد بيلوّنها لو حطينا اللون ده)
    static final int ACCENT = 0xFF1E6FD9;

    // what the last round did, read by MainActivity.Notify.diag() for the screen
    static volatile boolean RUNNING = false;
    static volatile long STARTED_AT = 0, LAST_AT = 0, LAST_OK = 0;
    static volatile int LAST_CODE = 0, LAST_N = 0;
    static volatile String LAST_ERR = "";
    // أنهي عنوان ردّ فعلًا، وكام محاولة فشلت ورا بعض — عشان الكارت يفرّق بين «مفيش حاجة»
    // و«بنسأل ومحدش بيرد» و«بنحاول من عنوان مش موجود»
    static volatile String LAST_BASE = "";
    static volatile int LAST_FAILS = 0;
    // ليه آخر سؤال فشل، والوقفة لو التوكن اترفض: الكارت بيقراهم من diag()
    static volatile String LAST_REASON = "";
    static volatile String STOPPED = "";
    static volatile String LAST_MINT = "";
    // كل عنوان اتجرب في آخر لفة ونتيجته، و«الموبايل على شبكة ولا لأ» وقتها. الاتنين بيتقالوا على
    // الكارت: قبل كده أي فشل كان بيتكتب «مفيش نت» والموبايل أصلًا على الشبكة، وده بيضلّل.
    static volatile String LAST_TRIES = "";
    static volatile boolean LAST_NET = true;
    // عناوين ماردّتش في اللفة اللي فاتت — بتتحرك لآخر الطابور في اللفة الجاية، عشان عنوان ميت
    // (تيلسكيل مقفول، أو شبكة البيت وهو بره) ما يدفّعش مهلة كل دقيقة قبل العنوان الشغال.
    private static StringBuilder ROUND_DEAD = new StringBuilder();

    private Handler handler;
    private Handler buzzHandler;    // خيط الرنة: بيستنى على السيرفر بدل ما يسأل كل ثانية
    private Runnable buzzTick;
    private HandlerThread worker;   // اللفة على خيط خلفي — على الخيط الرئيسي أندرويد بيرفض أي اتصال
    private final Runnable tick = new Runnable() { @Override public void run() { poll(ReminderService.this); handler.postDelayed(this, EVERY_MS); } };

    @Override public void onCreate() {
        super.onCreate();
        // فتح البرنامج بيمسح الوقفة: هو اللي بيقدر يعمل دخول جديد، وبعدها التذكيرات ترجع
        STOPPED = "";
        LAST_REASON = "";
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel ch = new NotificationChannel(CHANNEL, getString(R.string.rem_channel), NotificationManager.IMPORTANCE_HIGH);
            ch.setShowBadge(true);
            // القناة العالية لازم تبان على شاشة القفل، وبصوت واهتزاز — من غيرها التذكير ييجي ساكت
            ch.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
            ch.enableVibration(true);
            ch.setSound(android.media.RingtoneManager.getDefaultUri(android.media.RingtoneManager.TYPE_NOTIFICATION), null);
            NotificationChannel quiet = new NotificationChannel(QUIET, getString(R.string.svc_channel), NotificationManager.IMPORTANCE_MIN);
            quiet.setShowBadge(false);
            quiet.setSound(null, null);
            quiet.enableVibration(false);
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) { nm.createNotificationChannel(ch); nm.createNotificationChannel(quiet); }
        }
        // Android 14 refuses a foreground service whose type it was not given permission for, and a
        // throw here used to take the whole service down without a word. Now the typed call is tried
        // first, then the plain one, and if neither works we keep asking the server anyway: a service
        // that may be killed later is still better than one that never delivers anything.
        try {
            if (Build.VERSION.SDK_INT >= 29) startForeground(FOREGROUND_ID, quiet(), ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC);
            else startForeground(FOREGROUND_ID, quiet());
        } catch (Throwable t) {
            note(this, "مش عارفة تفضل شغالة في الخلفية");
            try { startForeground(FOREGROUND_ID, quiet()); }
            catch (Throwable t2) { note(this, "مش عارفة تفضل شغالة في الخلفية"); }
        }
        RUNNING = true;
        STARTED_AT = System.currentTimeMillis();
        bookLocally(this);   // الخدمة قامت: احجز اللي عندنا محليًا على طول، مش بعد أول رد
        // الخيط الرئيسي كان بيغطي على الفشل: NetworkOnMainThreadException بترجع من غير أي اتصال،
        // والكارت يقول «مفيش رد» والسيرفر مايكونش وصله حاجة أصلًا. اللفة كلها بقت على خيط لوحدها.
        worker = new HandlerThread("mh-reminders");
        worker.start();
        handler = new Handler(worker.getLooper());
        handler.post(tick);                                   // ask straight away, not a minute after launch
        // الرنة ليها خيطها: السيرفر بيستنى عليها لحد ٤٠ ثانية، فالرنة توصل في اللحظة تقريبًا
        // بدل ما تستنى لفة التذكيرات اللي كل دقيقة — ومفيش سؤال كل ثانية يفضّي البطارية.
        startBuzzLoop();
    }

    /** the permanent line that keeps the service alive; the real reminders come through separately */
    private Notification quiet() {
        Notification.Builder b = (Build.VERSION.SDK_INT >= 26) ? new Notification.Builder(this, QUIET) : new Notification.Builder(this);
        // الدوس على السطر الدايم بيفتح كارت التنبيهات، عشان يبقى واضح إنه هو اللي بيوصّل التذكيرات
        Intent open = new Intent(this, MainActivity.class);
        open.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        open.putExtra("url", "#/account");
        PendingIntent pi = PendingIntent.getActivity(this, 4712, open,
            PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0));
        return b.setContentTitle(getString(R.string.svc_title)).setContentText("").setShowWhen(false)
            .setSmallIcon(R.drawable.ic_stat_reminder).setColor(ACCENT).setOngoing(true)
            .setContentIntent(pi)
            .setPriority(Notification.PRIORITY_MIN).build();
    }

    /** نتيجة محاولة عنوان واحد، بالسطر اللي الكارت بيعرضه: «تيلسكيل=مفيش رد» */
    static void tried(String base, int code) { tried(base, code, ""); }
    static void tried(String base, int code, String why) {
        String tag = base.contains("192.168.") ? "شبكة البيت" : base.contains("100.") ? "تيلسكيل" : "الفانل";
        // الفشل بنوعه: اسم مش بيتحل ≠ مهلة ≠ رفض. «مفيش رد» لوحدها كانت بتخبّي السبب
        String row = tag + "=" + (code > 0 ? String.valueOf(code) : (why == null || why.isEmpty() ? "مفيش رد" : why));
        if (LAST_TRIES.endsWith(row)) return;                    // نفس المحاولة اتعادت: سطر واحد يكفي
        LAST_TRIES = LAST_TRIES.isEmpty() ? row : LAST_TRIES + " · " + row;
        if (code <= 0) ROUND_DEAD.append('|').append(base);
    }

    /** هل الموبايل على شبكة أصلًا؟ «مفيش نت» ما تتقالش غير وهي صح. */
    static boolean online(Context ctx) {
        try {
            android.net.ConnectivityManager cm = (android.net.ConnectivityManager) ctx.getSystemService(Context.CONNECTIVITY_SERVICE);
            if (cm == null) return true;
            android.net.Network n = cm.getActiveNetwork();
            if (n == null) return false;
            android.net.NetworkCapabilities c = cm.getNetworkCapabilities(n);
            return c != null && c.hasCapability(android.net.NetworkCapabilities.NET_CAPABILITY_INTERNET);
        } catch (Throwable t) { return true; }
    }

    /** keep the last thing that went wrong where the screen can show it, and in prefs across restarts */
    static void note(Context ctx, String why) {
        LAST_ERR = why == null ? "" : why;
        try { Prefs.of(ctx).edit().putString("poll_err", LAST_ERR).apply(); } catch (Throwable ignored) { }
    }

    /**
     * اللفة نفسها. static عشان الجوب (PollJob) يعملها لوحده من غير ما الخدمة تكون صاحية:
     * أندرويد ١٤ بيحدّ خدمة dataSync بـ٦ ساعات في اليوم، وبعدها بيوقفها — ومن غير اللفة دي
     * قايمة السيرفر (المواعيد والورد والفواتير) كانت بتقدم يوم واحد بس وبعدها مفيش حاجة تتجدد.
     * @return false لو لازم نوقف اللف (رفض من السيرفر)
     */
    /**
     * يحجز اللي عندنا محليًا من غير أي شبكة: مواقيت الصلاة والأذكار (بتتحسب على الجهاز) وآخر
     * قايمة ناجحة من السيرفر. ده اللي بيخلي المنبّهات تعيش لو النداء فشل — قبل كده الحجز كان
     * جوه مسار النجاح بس، فأي فشل (توكن، نت، رفض) كان معناه إن مفيش ولا منبّه محجوز خالص.
     */
    static void bookLocally(Context ctx) {
        try { AlarmScheduler.schedule(ctx, new JSONArray(AlarmScheduler.cached(ctx))); }
        catch (Throwable t) { note(ctx, "مش عارفة أحجز المنبّهات"); }
    }

    static boolean poll(Context ctx) {
        LAST_AT = System.currentTimeMillis();
        LAST_CODE = 0; LAST_ERR = "";
        LAST_TRIES = "";
        ROUND_DEAD = new StringBuilder();
        LAST_NET = online(ctx);
        // الحجز المحلي الأول: مش مستني رد السيرفر. لو النداء فشل بعد كده، المنبّهات محجوزة برضه.
        bookLocally(ctx);
        try {
            SharedPreferences p = Prefs.of(ctx);
            String token = p.getString("token", "");
            if (token.isEmpty()) {
                // مفيش توكن = مفيش قايمة من السيرفر = مفيش مواعيد ولا شات. قبل كده كنا بنقول
                // «مفيش توكن» ونسكت؛ دلوقتي بنحاول نصكّه من كوكي الجلسة اللي الويب ڤيو شايله،
                // ولو فشل بنقول السبب على الكارت بدل ما الشاشة تفضل ساكتة.
                for (String b : Shell.ORDER) { if (mint(ctx, b)) { token = Prefs.of(ctx).getString("token", ""); break; } }
            }
            if (token.isEmpty()) { note(ctx, LAST_MINT.isEmpty() ? "مفيش توكن على الجهاز" : LAST_MINT); save(ctx); return true; }
            // نفس ترتيب العناوين اللي الشل بيستخدمه: تيلسكيل، وبعده شبكة البيت، وبعدهم فانل —
            // مش العنوان اللي اتخزن وبعده الفانل بس، لأن العنوان اللي اتخزن ممكن يبقى شبكة البيت وهو بره
            String remembered = p.getString("base", "");
            java.util.List<String> order = new java.util.ArrayList<>();
            if (!remembered.isEmpty()) order.add(remembered);
            for (String a : Shell.ORDER) if (!order.contains(a)) order.add(a);
            // اللي ماردّش في اللفة اللي فاتت يروح آخر الطابور: عنوان شغال بيتجرب الأول، والميت
            // بيفضل في القايمة كاحتياطي (لو الشبكة اتغيّرت ورجع) من غير ما يدفّع مهلة كل مرة
            String dead = p.getString("dead", "");
            if (!dead.isEmpty()) {
                java.util.List<String> warm = new java.util.ArrayList<>(), cold = new java.util.ArrayList<>();
                for (String a : order) (dead.contains("|" + a + "|") ? cold : warm).add(a);
                warm.addAll(cold);
                order = warm;
            }
            JSONObject answer = null;
            LAST_BASE = "";
            for (String base : order) {
                answer = fetch(ctx, base, token);
                // الاتصال بيتقطع من غير أي رد على العنوان الواحد نفسه (شفنا ٤ من ١٠ محاولات
                // كده من بره)، فبنعيدها مرة واحدة على نفس العنوان قبل ما نعتبره ميت — أرخص
                // بكتير من إن التذكير يستنى اللفة اللي بعد دقيقة.
                if (answer == null && LAST_CODE == 0) answer = fetch(ctx, base, token);
                if (answer != null) { LAST_BASE = base; break; }
            }
            p.edit().putString("dead", ROUND_DEAD.toString() + "|").apply();
            if (answer == null) {
                LAST_FAILS++;
                // 401: السبب بيقرر. «الباسورد اتغيّر» → محاولة واحدة نصك توكن جديد بكوكي
                // الجلسة ونكمّل. أي سبب تاني → وقفة، ومفيش لف كل دقيقة على رفض.
                if (LAST_CODE == 401) {
                    if (Auth.renew(LAST_REASON) && mint(ctx, order.get(0))) {
                        LAST_FAILS = 0; LAST_REASON = ""; save(ctx);
                        return true;      // اللفة الجاية بعد دقيقة بالتوكن الجديد
                    }
                    STOPPED = Auth.message(LAST_CODE, LAST_REASON);
                    save(ctx);
                    return false;
                }
                save(ctx);
                return true;
            }
            STOPPED = "";
            LAST_FAILS = 0;
            JSONArray items = answer.optJSONArray("items");
            if (items == null) items = new JSONArray();
            // الجاي في الـ٢٤ ساعة بيتحوّل منبّهات دقيقة في أندرويد نفسه: الخدمة ممكن تتقتل،
            // والمنبّه بيصحّي الجهاز في وقته بالظبط
            JSONArray upcoming = answer.optJSONArray("upcoming");
            AlarmScheduler.remember(ctx, upcoming);
            AlarmScheduler.rememberPrayer(ctx, answer.optJSONObject("prayer"));
            // المزامنة الأول: اللي اتعمل على الفون بيطلع للسيرفر واللي اتغيّر عليه بينزل،
            // وبعدها الحجز بيشوف القايمة المدمجة (سيرفر + اللي على الفون) بدل قايمة السيرفر لوحدها
            try { Sync.round(ctx, LAST_BASE, token); } catch (Throwable t) { Crash.note(ctx, "sync: " + t); }
            AlarmScheduler.schedule(ctx, upcoming);
            LAST_CODE = 200;
            LAST_N = items.length();
            LAST_OK = LAST_AT;
            String day = p.getString("day", "");
            Set<String> shown = new HashSet<>(p.getStringSet("shown", new HashSet<>()));
            boolean changed = false;
            // العلامة فيها اليوم (key@day)، فمفيش داعي نمسح المجموعة لما اليوم يتغيّر — وكان ده
            // سبب التكرار: البايلود فيه عناصر بأيام مختلفة (القهوة والفواتير بتحسب يومها لوحدها)،
            // فأي عنصر «امبارح» كان بيمسح كل العلامات، والتذكير اللي بعده بيتقال تاني في نفس الدقيقة
            // وكل لفة. دلوقتي بنشيل بس العلامات القديمة (أيام سابقة) وبنسيب علامات النهارده.
            for (String mark : new ArrayList<>(shown)) {
                int at = mark.lastIndexOf('@');
                if (at < 0) { shown.remove(mark); changed = true; continue; }
                String md = mark.substring(at + 1);
                if (!md.isEmpty() && md.compareTo(day) < 0) { shown.remove(mark); changed = true; }
            }
            for (int i = 0; i < items.length(); i++) {
                JSONObject it = items.getJSONObject(i);
                String key = it.optString("key"); String d = it.optString("day");
                if (key.isEmpty()) continue;
                String mark = key + "@" + (d.isEmpty() ? day : d);
                if (shown.contains(mark)) continue;                                // already shown today
                post(ctx, key, it.optString("title"), it.optString("body"), it.optString("url", "/"));
                shown.add(mark); changed = true;
                if (!d.isEmpty() && d.compareTo(day) > 0) day = d;                 // يوم جديد: العلامة بتفضل
            }
            if (changed) p.edit().putStringSet("shown", shown).putString("day", day).apply();
            save(ctx);
        } catch (Exception e) {
            note(ctx, "مفيش رد من السيرفر");
            save(ctx);
            // offline, or the server is not up: the next minute tries again
        }
        return true;
    }

    /**
     * توكن جديد بكوكي الجلسة اللي الويب ڤيو شايله (نفس التطبيق، نفس الـCookieManager).
     * محاولة واحدة بس: لو فشلت، الخدمة تقف وتقول السبب بدل ما تلف على رفض كل دقيقة.
     */
    static boolean mint(Context ctx, String base) {
        HttpURLConnection c = null;
        try {
            String cookie = android.webkit.CookieManager.getInstance().getCookie(base);
            if (cookie == null || cookie.isEmpty()) { LAST_MINT = "مفيش جلسة في التطبيق"; return false; }
            c = (HttpURLConnection) new URL(base + "/api/device/token").openConnection();
            c.setRequestMethod("POST");
            c.setConnectTimeout(4000); c.setReadTimeout(4000);
            c.setDoOutput(true);
            c.setRequestProperty("Content-Type", "application/json");
            c.setRequestProperty("Cookie", cookie);
            c.getOutputStream().write("{\"label\":\"الموبايل\"}".getBytes("UTF-8"));
            if (c.getResponseCode() != 200) { LAST_MINT = "السيرفر رد " + c.getResponseCode(); return false; }
            InputStream in = c.getInputStream(); ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[4096]; int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            in.close();
            JSONObject j = new JSONObject(new String(out.toByteArray(), "UTF-8"));
            String tok = j.optString("token", "");
            if (tok.isEmpty()) { LAST_MINT = "رد من غير توكن"; return false; }
            Prefs.of(ctx).edit().putString("token", tok).apply();
            LAST_MINT = "";
            return true;
        } catch (Exception e) {
            LAST_MINT = "فشل الصك: " + e.getClass().getSimpleName();
            return false;
        } finally { if (c != null) c.disconnect(); }
    }

    /** وقفة نظيفة: مفيش لف كل دقيقة على رفض، والسبب اللي وقفنا بيه بيتقال على الكارت. */
    private void stopPolling() {
        try { if (handler != null) handler.removeCallbacks(tick); } catch (Throwable ignored) { }
    }

    /** the last round, kept so the card still tells the truth after the app is closed and reopened */
    static void save(Context ctx) {
        try {
            Prefs.of(ctx).edit().putLong("poll_at", LAST_AT).putLong("poll_ok", LAST_OK)
                .putInt("poll_code", LAST_CODE).putInt("poll_n", LAST_N).putString("poll_err", LAST_ERR)
                .putString("poll_base", LAST_BASE).putInt("poll_fails", LAST_FAILS)
                .putString("poll_reason", LAST_REASON).putString("poll_stopped", STOPPED)
                .putString("poll_mint", LAST_MINT).putString("poll_tries", LAST_TRIES)
                .putBoolean("poll_net", LAST_NET).apply();
        } catch (Throwable ignored) { }
    }

    static JSONObject fetch(Context ctx, String base, String token) {
        HttpURLConnection c = null;
        try {
            c = (HttpURLConnection) new URL(base + "/api/reminders/due").openConnection();
            c.setConnectTimeout(4000); c.setReadTimeout(4000);
            c.setRequestProperty("Authorization", "Bearer " + token);
            int code = c.getResponseCode();
            if (code != 200) {
                LAST_CODE = code;
                tried(base, code);
                // جسم الرد بيقول السبب (password_changed / revoked / locked) — من غيره كنا
                // عارفين إن فيه رفض بس، مش ليه، فالتذكيرات كانت تقف ساكتة.
                LAST_REASON = "";
                try {
                    InputStream es = c.getErrorStream();
                    if (es != null) {
                        ByteArrayOutputStream eo = new ByteArrayOutputStream();
                        byte[] eb = new byte[1024]; int en;
                        while ((en = es.read(eb)) > 0 && eo.size() < 4096) eo.write(eb, 0, en);
                        es.close();
                        String body = new String(eo.toByteArray(), "UTF-8");
                        int i = body.indexOf("\"reason\"");
                        if (i >= 0) {
                            int a = body.indexOf('"', body.indexOf(':', i) + 1);
                            int b = a < 0 ? -1 : body.indexOf('"', a + 1);
                            if (a > 0 && b > a) LAST_REASON = body.substring(a + 1, b);
                        }
                    }
                } catch (Throwable ignored) { }
                note(ctx, "السيرفر رد " + code + (LAST_REASON.isEmpty() ? "" : " (" + LAST_REASON + ")"));
                return null;
            }
            InputStream in = c.getInputStream(); ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[4096]; int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            in.close();
            return new JSONObject(new String(out.toByteArray(), "UTF-8"));
        } catch (Exception e) {
            String why = e instanceof java.net.UnknownHostException ? "اسم مش بيتحل"
                : e instanceof java.net.SocketTimeoutException ? "مهلة"
                : e instanceof java.net.ConnectException ? "اترفض الاتصال"
                : e instanceof java.net.SocketException ? "الاتصال اتقطع"
                : e instanceof javax.net.ssl.SSLException ? "مشكلة في التشفير"
                : e instanceof android.os.NetworkOnMainThreadException ? "خطأ داخلي في التطبيق"
                : e instanceof org.json.JSONException ? "رد مش مفهوم"
                : e instanceof java.io.IOException ? "الاتصال قفل"
                : "فشل غير معروف";
            tried(base, 0, why);
            note(ctx, "مفيش رد من " + base);
            return null;
        } finally {
            if (c != null) c.disconnect();
        }
    }

    /** نفس الإشعار من الخدمة ومن المنبّه: مكان واحد، عشان الشكل مايختلفش حسب مين بعته */
    /** إشعار بمفتاح ثابت: نفس التذكير = نفس الـid = يستبدل اللي قبله، مش إشعار جديد */
    static void post(Context ctx, String key, String title, String body, String url) {
        notifyId(ctx, key == null || key.isEmpty() ? (title + url) : key, title, body, url);
    }

    static void post(Context ctx, String title, String body, String url) { post(ctx, null, title, body, url); }

    /** الـid من المفتاح: مفتاح واحد لكل تذكير، فالإشعار بيتستبدل بدل ما يتكرر */
    static int idFor(String key) { return key == null ? 0 : key.hashCode(); }

    private static void notifyId(Context ctx, String idKey, String title, String body, String url) {
        Intent open = new Intent(ctx, MainActivity.class);
        open.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        open.putExtra("url", url);
        int id = idFor(idKey);
        PendingIntent pi = PendingIntent.getActivity(ctx, id, open,
            PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0));
        Notification.Builder b = (Build.VERSION.SDK_INT >= 26) ? new Notification.Builder(ctx, CHANNEL) : new Notification.Builder(ctx);
        b.setContentTitle(title).setContentText(body).setStyle(new Notification.BigTextStyle().bigText(body))
            .setSmallIcon(R.drawable.ic_stat_reminder).setColor(ACCENT).setAutoCancel(true)
            .setContentIntent(pi).setPriority(Notification.PRIORITY_HIGH);
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null) nm.notify(id, b.build());
    }

    /**
     * سجل آخر المنبّهات: المفتاح، وقته المحجوز، ووقت وصوله الفعلي. بيتكتب من المنبّه نفسه
     * (AlarmReceiver) قبل أي حاجة تانية، وعمره ما بيوقف الإشعار: لو الكتابة فشلت بنكمل.
     */
    static void logFire(Context ctx, String key, long at, long fired) {
        try {
            if (key == null || key.isEmpty() || at <= 0) return;
            SharedPreferences p = Prefs.of(ctx);
            JSONArray arr;
            try { arr = new JSONArray(p.getString("fire_log", "[]")); } catch (Throwable t) { arr = new JSONArray(); }
            JSONArray out = new JSONArray();
            out.put(new JSONObject().put("key", key).put("at", at).put("fired", fired));
            for (int i = 0; i < arr.length() && i < 11; i++) out.put(arr.optJSONObject(i));
            p.edit().putString("fire_log", out.toString()).apply();
        } catch (Throwable ignored) { }
    }

    /** اتقال خلاص النهارده؟ (الخدمة والمنبّه بيسألوا نفس السؤال قبل أي إشعار) */
    static boolean alreadyShown(Context ctx, String mark) {
        try { return Prefs.of(ctx).getStringSet("shown", new HashSet<>()).contains(mark); }
        catch (Throwable t) { return false; }
    }

    /** علامة «ده اتقال النهارده» — بيكتبها المنبّه كمان عشان مفيش تذكير يتكرر */
    static void markShown(Context ctx, String mark) {
        try {
            SharedPreferences p = Prefs.of(ctx);
            Set<String> shown = new HashSet<>(p.getStringSet("shown", new HashSet<>()));
            if (!shown.add(mark)) return;
            p.edit().putStringSet("shown", shown).apply();
        } catch (Throwable ignored) { }
    }

    /** هل أندرويد بيسمح للخدمة تفضل صاحية؟ لو لأ، المنبّهات هي اللي بتوصّل التذكيرات */
    static boolean batteryOk(Context ctx) {
        try {
            android.os.PowerManager pm = (android.os.PowerManager) ctx.getSystemService(Context.POWER_SERVICE);
            return pm != null && pm.isIgnoringBatteryOptimizations(ctx.getPackageName());
        } catch (Throwable t) { return false; }
    }


    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && "stop".equals(intent.getAction())) { stopSelf(); return START_NOT_STICKY; }
        return START_STICKY;
    }
    private void startBuzzLoop() {
        try {
            HandlerThread t = new HandlerThread("mh-buzz");
            t.start();
            buzzHandler = new Handler(t.getLooper());
            buzzTick = new Runnable() { @Override public void run() {
                try { buzzRound(ReminderService.this); } catch (Throwable e) { Crash.note(ReminderService.this, "buzz round: " + e); }
                if (buzzHandler != null) buzzHandler.postDelayed(this, 1200);
            } };
            buzzHandler.post(buzzTick);
        } catch (Throwable t) { Crash.note(this, "buzz loop: " + t); }
    }

    /**
     * لفة الرنة: «فيه رنة مستنية عليّ؟» — السيرفر بيمسك الطلب لحد ٤٠ ثانية أو لحد ما رنة
     * جديدة تيجي، فالرد بيوصل فورًا. الرنة اللي عدّت ١٥ دقيقة بقت إشعار من غير صوت (مش
     * معقول تليفون يرن الساعة ٦ الصبح على رنة اتبعتت بدري)، وأي رنة واحدة بترن مرة واحدة بس.
     */
    static void buzzRound(Context ctx) {
        SharedPreferences p = Prefs.of(ctx);
        String token = p.getString("token", "");
        if (token.isEmpty()) return;                  // الخدمة لسه ماصكّتش توكن
        String base = p.getString("base", "");
        if (base.isEmpty()) base = Shell.OUT;
        HttpURLConnection c = null;
        try {
            c = (HttpURLConnection) new URL(base + "/api/buzz/pending?wait=40").openConnection();
            c.setConnectTimeout(5000); c.setReadTimeout(48000);
            c.setRequestProperty("Authorization", "Bearer " + token);
            c.setRequestProperty("Accept", "application/json");
            if (c.getResponseCode() != 200) return;
            InputStream in = c.getInputStream(); ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[2048]; int n;
            while ((n = in.read(buf)) > 0 && out.size() < 16384) out.write(buf, 0, n);
            in.close();
            JSONObject j = new JSONObject(new String(out.toByteArray(), "UTF-8"));
            JSONObject b = j.optJSONObject("buzz");
            if (b == null) {
                // مفيش رنة مفتوحة: يعني اتقفلت (الشات اتفتح أو «إيقاف» اتداس) — الصوت يقف
                if (Buzz.ringing()) Buzz.stop(ctx, false);
                return;
            }
            int id = b.optInt("id");
            String from = b.optString("from", "");
            long age = b.optLong("age_seconds", 0);
            if (Buzz.ringingId() == id) return;        // نفس الرنة شغالة خلاص
            if (Buzz.alreadyRang(ctx, id)) return;     // رنّت قبل كده: مش بنعيدها
            if (age <= 900) Buzz.start(ctx, id, from); // ١٥ دقيقة: رنة جديدة
            else Buzz.quiet(ctx, id, from);            // قديمة: إشعار بالسطر، من غير صوت
        } catch (Throwable ignored) {
            // الشبكة قطعت أو السيرفر مش رادّ: اللفة اللي بعدها بتحاول تاني
        } finally { if (c != null) c.disconnect(); }
    }

    /** قفل الرنة على السيرفر: بيتبعت لما هو يدوس «إيقاف» أو الشات يتفتح */
    static void ackBuzz(Context ctx, int id) {
        SharedPreferences p = Prefs.of(ctx);
        String token = p.getString("token", "");
        String base = p.getString("base", "");
        if (base.isEmpty()) base = Shell.OUT;
        HttpURLConnection c = null;
        try {
            c = (HttpURLConnection) new URL(base + "/api/buzz/ack").openConnection();
            c.setRequestMethod("POST");
            c.setConnectTimeout(4000); c.setReadTimeout(4000);
            c.setDoOutput(true);
            c.setRequestProperty("Content-Type", "application/json");
            c.setRequestProperty("Authorization", "Bearer " + token);
            c.getOutputStream().write(("{\"id\":" + id + "}").getBytes("UTF-8"));
            c.getResponseCode();
        } catch (Throwable ignored) { } finally { if (c != null) c.disconnect(); }
    }

    @Override public void onDestroy() {
        RUNNING = false;
        if (handler != null) handler.removeCallbacks(tick);
        if (worker != null) { try { worker.quitSafely(); } catch (Throwable ignored) { } worker = null; }
        try { if (buzzHandler != null) { buzzHandler.removeCallbacks(buzzTick); buzzHandler.getLooper().quit(); } } catch (Throwable ignored) { }
        buzzHandler = null;
        try { Buzz.stop(this, false); } catch (Throwable ignored) { }
        super.onDestroy();
    }
    @Override public IBinder onBind(Intent intent) { return null; }
}
