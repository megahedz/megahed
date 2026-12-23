package eg.megahed.home;

import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInstaller;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/**
 * تحديث التطبيق من نفسه: الشل بيسأل السيرفر اللي هو متصل بيه «فيه نسخة أحدث؟»، ولو فيه بينزّل الملف
 * من نفس السيرفر ويسلّمه لمسطّب أندرويد (PackageInstaller) — يعني مفيش صفحة 8091 ولا ملف بيتنزّل بإيده.
 *
 * التسطيب نفسه بيفضل بإذن أندرويد («تسطيب تطبيقات من مصدر غير معروف») وأزراره، لأن ده مش حاجة
 * التطبيق يقدر يعديها لوحده. اللي التطبيق بيعمله: يكتشف، ينزّل، ويفتح شاشة التسطيب جاهزة.
 *
 * المفتاح اللي بيوقّع الملف لازم يكون نفسه اللي التطبيق الحالي متوقّع بيه، وإلا أندرويد بيرفض
 * التحديث. السيرفر مش بيقدّم نسخة بمفتاح تاني أصلًا (deploy/apk-key.sh بيمنعها).
 */
public final class Updater {
    private static volatile int latestCode = 0;
    private static volatile String latestSha = "", phase = "idle", err = "";
    private static volatile String fileSha = "", running = "", latestUrl = "";
    private static volatile boolean behind = false;   // الريل أقدم من الكوميت اللي السيرفر شغال بيه
    private static volatile long checkedAt = 0;

    private Updater() {}

    private static String readAll(InputStream in) throws Exception {
        ByteArrayOutputStream b = new ByteArrayOutputStream();
        byte[] buf = new byte[8192];
        int n;
        while ((n = in.read(buf)) > 0) b.write(buf, 0, n);
        return b.toString("UTF-8");
    }

    static String origin(Context c) {
        String base = Prefs.of(c).getString("base", "");
        return base == null ? "" : base;
    }

    /** بيسأل السيرفر. مابيرمي حاجة: أي فشل بيتسجّل في phase/err وبيبان على الشاشة. */
    static synchronized void check(Context ctx) {
        String origin = origin(ctx);
        String token = Prefs.of(ctx).getString("token", "");
        if (origin.isEmpty() || token.isEmpty()) { phase = "noauth"; return; }
        phase = "checking"; err = "";
        try {
            HttpURLConnection c = (HttpURLConnection) new URL(origin + "/api/app/version").openConnection();
            c.setConnectTimeout(6000);
            c.setReadTimeout(6000);
            c.setRequestProperty("Authorization", "Bearer " + token);
            int code = c.getResponseCode();
            if (code != 200) { phase = "error"; err = "HTTP " + code; return; }
            String body;
            try (InputStream in = c.getInputStream()) { body = readAll(in); }
            JSONObject j = new JSONObject(body);
            checkedAt = System.currentTimeMillis();
            if (!j.optBoolean("available", false)) { phase = "none"; latestCode = 0; return; }
            latestCode = j.optInt("code", 0);
            latestSha = j.optString("sha", "");
            fileSha = j.optString("file_sha256", "");
            latestUrl = j.optString("url", "");
            running = j.optString("running", "");
            behind = j.optBoolean("behind", false);
            // ريل أقدم من السيرفر: مابنعرضش كتحديث. تنزيل نسخة أقدم من اللي شغالة هو
            // بالظبط اللي ضيّع يوم قبل كده.
            if (behind) phase = "behind";
            else phase = latestCode > BuildInfo.CODE ? "ready" : "current";
        } catch (Exception e) {
            phase = "error";
            err = e.getClass().getSimpleName() + ": " + e.getMessage();
        }
    }

    /** اللي الشاشة بتقراه: رقم البناء الحالي، واللي على السيرفر، والحالة بالكلام. */
    static String state() {
        JSONObject o = new JSONObject();
        try {
            o.put("current", BuildInfo.CODE);
            o.put("id", BuildInfo.ID);
            o.put("latest", latestCode);
            o.put("sha", latestSha);
            o.put("phase", phase);
            o.put("err", err);
            o.put("checked", checkedAt);
            o.put("can_install", !behind);
            o.put("file_sha256", fileSha);
            o.put("running", running);
            o.put("behind", behind);
        } catch (Exception ignored) { }
        return o.toString();
    }

    /** بينزّل الملف ويسلّمه للمسطّب. بيرجع: downloading | perm | noauth | error:<كلام> */
    static String install(Context ctx) {
        String origin = origin(ctx);
        String token = Prefs.of(ctx).getString("token", "");
        if (origin.isEmpty() || token.isEmpty()) return "noauth";
        if (behind) return "behind";
        if (latestCode <= BuildInfo.CODE) return "current";
        if (Build.VERSION.SDK_INT >= 26 && !ctx.getPackageManager().canRequestPackageInstalls()) {
            // الإذن ده بياخده من إعدادات أندرويد مرة واحدة، وبعد كده كل التحديثات بتعدي
            try {
                Intent i = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + ctx.getPackageName()));
                i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(i);
            } catch (Exception ignored) { }
            return "perm";
        }
        phase = "downloading";
        new Thread(() -> {
            try {
                // الرابط ممكن يكون على السيرفر (نسبي) أو على الريل المنشور (مطلق).
                // البصمة اللي بنتحقق بيها جاية من سيرفره في الحالتين، مش من جنب الملف.
                String url = latestUrl == null || latestUrl.isEmpty() ? "/api/app/apk" : latestUrl;
                boolean outside = url.startsWith("http");
                String full = outside ? url : origin + url;
                HttpURLConnection c = (HttpURLConnection) new URL(full).openConnection();
                c.setConnectTimeout(10000);
                c.setReadTimeout(30000);
                c.setInstanceFollowRedirects(true);
                if (!outside) c.setRequestProperty("Authorization", "Bearer " + token);
                int code = c.getResponseCode();
                if (code != 200) throw new IllegalStateException("HTTP " + code);
                int len = c.getContentLength();
                // بننزّل في ملف الأول، ونتحقق من البصمة، وبعدين نسلّم للمسطّب.
                // من غير كده إحنا بنسطّب أي حاجة السيرفر بعتها، حتى لو الطلب اتلخبط في السكة.
                java.io.File tmp = new java.io.File(ctx.getCacheDir(), "update.apk");
                java.security.MessageDigest md = java.security.MessageDigest.getInstance("SHA-256");
                try (InputStream in = c.getInputStream(); OutputStream fo = new java.io.FileOutputStream(tmp)) {
                    byte[] buf = new byte[64 * 1024];
                    int n;
                    while ((n = in.read(buf)) > 0) { fo.write(buf, 0, n); md.update(buf, 0, n); }
                }
                StringBuilder hex = new StringBuilder();
                for (byte b : md.digest()) hex.append(String.format("%02x", b));
                String got = hex.toString();
                if (fileSha != null && !fileSha.isEmpty() && !got.equalsIgnoreCase(fileSha)) {
                    tmp.delete();
                    throw new IllegalStateException("بصمة الملف مختلفة عن اللي السيرفر قاله");
                }
                long realLen = tmp.length();

                PackageInstaller pi = ctx.getPackageManager().getPackageInstaller();
                PackageInstaller.SessionParams p = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
                // أندرويد ١٢+: من غير setRequireUserAction التسطيب ممكن يتعلّق مستني تأكيد
                // مايجيش؛ و١٤+: setRequestUpdateOwnership بيقول للنظام مين بيملك التحديث.
                if (Build.VERSION.SDK_INT >= 31) p.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED);
                if (Build.VERSION.SDK_INT >= 34) p.setRequestUpdateOwnership(true);
                int id = pi.createSession(p);
                try (PackageInstaller.Session s = pi.openSession(id)) {
                    try (OutputStream out = s.openWrite("base.apk", 0L, realLen); InputStream in = new java.io.FileInputStream(tmp)) {
                        byte[] buf = new byte[64 * 1024];
                        int n;
                        while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
                        s.fsync(out);
                    }
                    tmp.delete();
                    Intent done = new Intent(ctx, InstallReceiver.class).setAction(InstallReceiver.ACTION);
                    int flags = PendingIntent.FLAG_UPDATE_CURRENT;
                    if (Build.VERSION.SDK_INT >= 23) flags |= PendingIntent.FLAG_IMMUTABLE;
                    PendingIntent cb = PendingIntent.getBroadcast(ctx, 1, done, flags);
                    s.commit(cb.getIntentSender());
                }
                phase = "installing";
            } catch (Exception e) {
                phase = "error";
                err = e.getClass().getSimpleName() + ": " + e.getMessage();
            }
        }).start();
        return "downloading";
    }
}
