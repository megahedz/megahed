package eg.megahed.home;

import android.app.PendingIntent;
import android.app.job.JobInfo;
import android.app.job.JobScheduler;
import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.widget.RemoteViews;

import org.json.JSONArray;
import org.json.JSONObject;

/**
 * الشاشة الرئيسية: الصلاة الجاية والعداد، واللي جاي من النهارده، والفواتير المستنية.
 *
 * القاعدة: الويدجت مابيخترعش رقم. اللي جاي من السيرفر بيتخزن في Prefs مع وقته، والعداد بيتحسب
 * على الجهاز من وقت الصلاة نفسه (Chronometer) عشان يفضل صح بين السؤالين. لو السيرفر مش راد،
 * الشاشة بتعرض آخر حاجة وصلتها ومعاها «آخر تحديث»، ومش بتعدّل الأرقام.
 */
final class WidgetUpdate {
    private WidgetUpdate() {}

    static final String KEY = "widget";          // آخر رد من /api/widget
    static final String AT = "widget_at";        // إمتى وصل
    static final long EVERY_MS = 30 * 60_000L;   // نص ساعة
    static final int JOB = 7311;

    /** بينادي السيرفر في الخلفية (JobScheduler)، وبيحدّث الشاشة بعدها */
    static void schedule(Context ctx) {
        try {
            JobScheduler js = (JobScheduler) ctx.getSystemService(Context.JOB_SCHEDULER_SERVICE);
            if (js == null) return;
            JobInfo.Builder b = new JobInfo.Builder(JOB, new ComponentName(ctx, WidgetJob.class))
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                .setPeriodic(EVERY_MS)
                .setPersisted(false);
            js.schedule(b.build());
        } catch (Throwable ignored) { }
    }

    static void updateAll(Context ctx) {
        try {
            AppWidgetManager m = AppWidgetManager.getInstance(ctx);
            int[] ids = m.getAppWidgetIds(new ComponentName(ctx, WidgetProvider.class));
            for (int id : ids) render(ctx, m, id);
        } catch (Throwable ignored) { }
    }

    static void render(Context ctx, AppWidgetManager m, int id) {
        SharedPreferences p = Prefs.of(ctx);
        JSONObject d = null;
        try { d = new JSONObject(p.getString(KEY, "{}")); } catch (Throwable ignored) { }
        long at = p.getLong(AT, 0);
        int minW = 110;
        try { Bundle o = m.getAppWidgetOptions(id); minW = o.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 110); } catch (Throwable ignored) { }
        boolean wide = minW >= 220;
        RemoteViews v = new RemoteViews(ctx.getPackageName(), wide ? R.layout.widget_wide : R.layout.widget_small);

        JSONObject prayer = d == null ? null : d.optJSONObject("prayer");
        String name = prayer == null ? "" : prayer.optString("name", "");
        String when = prayer == null ? "" : prayer.optString("at", "");
        long atMs = prayer == null ? 0 : prayer.optLong("at_ms", 0);
        v.setTextViewText(R.id.w_prayer, name.isEmpty() ? "مواقيت الصلاة" : "الصلاة الجاية · " + name);
        v.setTextViewText(R.id.w_time, when.isEmpty() ? "—" : when);
        // العداد: من وقت الصلاة نفسه، بيتحرك على الجهاز من غير ما نسأل السيرفر
        if (atMs > System.currentTimeMillis() && Build.VERSION.SDK_INT >= 24) {
            v.setViewVisibility(R.id.w_count, View.VISIBLE);
            v.setChronometer(R.id.w_count, atMs, "باقي %s", true);
            v.setChronometerCountDown(R.id.w_count, true);
        } else {
            v.setViewVisibility(R.id.w_count, View.GONE);
        }

        if (wide) {
            JSONArray items = d == null ? null : d.optJSONArray("items");
            int[] rows = { R.id.w_row1, R.id.w_row2, R.id.w_row3 };
            for (int i = 0; i < rows.length; i++) {
                String line = "";
                if (items != null && i < items.length()) {
                    JSONObject it = items.optJSONObject(i);
                    if (it != null) {
                        String t = it.optString("title", "");
                        String a = it.optString("at", "");
                        line = a.isEmpty() ? t : t + " · " + a;
                    }
                }
                v.setTextViewText(rows[i], line);
                v.setViewVisibility(rows[i], line.isEmpty() ? View.GONE : View.VISIBLE);
            }
            JSONArray bills = d == null ? null : d.optJSONArray("bills");
            String billLine = "";
            if (bills != null && bills.length() > 0) {
                JSONObject b = bills.optJSONObject(0);
                if (b != null) {
                    int days = b.optInt("days", 0);
                    billLine = "فاتورة: " + b.optString("title", "") + " · " + (days < 0 ? "فات معادها" : days == 0 ? "النهارده" : "بعد " + days + " يوم");
                }
            }
            v.setTextViewText(R.id.w_bill, billLine);
            v.setViewVisibility(R.id.w_bill, billLine.isEmpty() ? View.GONE : View.VISIBLE);
        }

        // «آخر تحديث»: بيبان بس لما القراءة تبقى قديمة، ومابيشغلش مكان لو الحاجة حديثة
        boolean stale = at == 0 || System.currentTimeMillis() - at > 2 * 60 * 60_000L;
        if (wide) {
            String line = at == 0 ? "لسه مافيش قراءة" : "آخر تحديث " + ago(at);
            v.setTextViewText(R.id.w_stale, line);
            v.setViewVisibility(R.id.w_stale, stale ? View.VISIBLE : View.GONE);
        } else {
            v.setTextViewText(R.id.w_stale, at == 0 ? "—" : ago(at));
            v.setViewVisibility(R.id.w_stale, View.VISIBLE);
        }

        Intent open = new Intent(ctx, MainActivity.class);
        open.putExtra("url", "/#/today");
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
        PendingIntent pi = PendingIntent.getActivity(ctx, 0, open, flags);
        v.setOnClickPendingIntent(R.id.w_root, pi);
        m.updateAppWidget(id, v);
    }

    static String ago(long ms) {
        long mins = Math.max(0, (System.currentTimeMillis() - ms) / 60_000L);
        if (mins < 60) return "قبل " + mins + " دقيقة";
        long hours = mins / 60;
        if (hours < 24) return "قبل " + hours + " ساعة";
        return "قبل " + (hours / 24) + " يوم";
    }
}
