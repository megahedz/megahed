package eg.megahed.home;

import android.app.job.JobParameters;
import android.app.job.JobService;
import android.content.Context;
import android.content.SharedPreferences;
import android.os.Handler;
import android.os.Looper;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.ArrayList;
import java.util.List;

/**
 * سؤال السيرفر كل نص ساعة، وفي الخلفية (JobScheduler). بيسأل بنفس توكن الجهاز، وبنفس ترتيب
 * العناوين اللي الشل بيستخدمه (تيلسكيل، شبكة البيت، فانل)، وبيخزّن الرد مع وقته.
 */
public class WidgetJob extends JobService {
    private static final Handler MAIN = new Handler(Looper.getMainLooper());

    static void start(Context ctx) {
        try {
            android.app.job.JobScheduler js = (android.app.job.JobScheduler) ctx.getSystemService(Context.JOB_SCHEDULER_SERVICE);
            if (js == null) return;
            android.app.job.JobInfo.Builder b = new android.app.job.JobInfo.Builder(WidgetUpdate.JOB + 1,
                    new android.content.ComponentName(ctx, WidgetJob.class))
                .setRequiredNetworkType(android.app.job.JobInfo.NETWORK_TYPE_ANY)
                .setOverrideDeadline(5000);
            js.schedule(b.build());
        } catch (Throwable ignored) { }
    }

    @Override public boolean onStartJob(final JobParameters params) {
        final Context ctx = getApplicationContext();
        new Thread(new Runnable() { @Override public void run() {
            boolean ok = fetch(ctx);
            WidgetUpdate.updateAll(ctx);
            jobFinished(params, !ok);
        } }).start();
        return true;
    }

    @Override public boolean onStopJob(JobParameters params) { return false; }

    private boolean fetch(Context ctx) {
        SharedPreferences p = Prefs.of(ctx);
        String token = p.getString("token", "");
        if (token.isEmpty()) return false;
        List<String> order = new ArrayList<>();
        String remembered = p.getString("base", "");
        if (!remembered.isEmpty()) order.add(remembered);
        for (String a : Shell.ORDER) if (!order.contains(a)) order.add(a);
        for (String base : order) {
            JSONObject j = get(base + "/api/widget", token);
            if (j != null) {
                p.edit().putString(WidgetUpdate.KEY, j.toString()).putLong(WidgetUpdate.AT, System.currentTimeMillis()).apply();
                return true;
            }
        }
        return false;
    }

    private JSONObject get(String url, String token) {
        HttpURLConnection c = null;
        try {
            c = (HttpURLConnection) new URL(url).openConnection();
            c.setConnectTimeout(4000); c.setReadTimeout(4000);
            c.setRequestProperty("Authorization", "Bearer " + token);
            if (c.getResponseCode() != 200) return null;
            InputStream in = c.getInputStream();
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[4096]; int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            in.close();
            return new JSONObject(new String(out.toByteArray(), "UTF-8"));
        } catch (Exception e) {
            return null;
        } finally { if (c != null) c.disconnect(); }
    }
}
