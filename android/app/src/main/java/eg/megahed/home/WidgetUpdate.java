package eg.megahed.home;

import android.app.AlarmManager;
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
 * الشاشة الرئيسية: الخمس مواقيت في تلات مقاسات (١×٤، ١×٥، ٢×٥)، والصلاة الجاية بوقتها.
 *
 * القاعدة: الويدجت مابيخترعش رقم. المواقيت بتيجي من السيرفر (نفس حساب lib/prayer.js) وبتتخزن في
 * Prefs مع وقت كل صلاة بالميلي ثانية. الصلاة الجاية بتتحسب هنا على الجهاز من المخزّن، والعداد
 * Chronometer بيتحرك من وقت الصلاة نفسه — يعني الشاشة بتقلب في اللحظة من غير ما نسأل السيرفر.
 * ومع كل رسمة بنحجز منبّه على أول وقت صلاة جاي، فالقلبة بتحصل حتى لو الجهاز نايم أو الـjob اتأخر.
 */
final class WidgetUpdate {
    private WidgetUpdate() {}

    static final String KEY = "widget";          // آخر رد من /api/widget
    static final String AT = "widget_at";        // إمتى وصل
    static final long EVERY_MS = 30 * 60_000L;   // نص ساعة
    static final int JOB = 7311;
    static final int TICK_RC = 7312;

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
        // كل ما البيانات تتحدّث، المنبّه اللي على وقت الصلاة بيتحجز من جديد — من غير كده الشاشة
        // بتفضل على صلاة فاتت لحد ما حاجة تانية تصحّيها
        arm(ctx);
    }

    /** المواقيت المخزّنة: [{key,name,at,label,at_ms}] بالترتيب */
    static JSONArray prayers(Context ctx) {
        try {
            JSONObject d = new JSONObject(Prefs.of(ctx).getString(KEY, "{}"));
            JSONArray a = d.optJSONArray("prayers");
            if (a != null) return a;
        } catch (Throwable ignored) { }
        return new JSONArray();
    }

    /** تاريخ النهارده الهجري من الجدول اللي السيرفر بيبعته (بيقلب لوحده عند منتصف الليل) */
    static String hijriToday(Context ctx) {
        try {
            JSONObject d = new JSONObject(Prefs.of(ctx).getString(KEY, "{}"));
            JSONObject h = d.optJSONObject("hijri");
            if (h == null) return "";
            java.text.SimpleDateFormat f = new java.text.SimpleDateFormat("yyyy-MM-dd", java.util.Locale.US);
            f.setTimeZone(java.util.TimeZone.getTimeZone("Africa/Cairo"));
            return h.optString(f.format(new java.util.Date()), "");
        } catch (Throwable t) { return ""; }
    }

    /** أول وقت صلاة لسه جاي؛ ولو كله فات، فجر بكرة (نفس اللي السيرفر بيقول عليه) */
    static long nextAt(Context ctx) {
        JSONArray ps = prayers(ctx);
        long now = System.currentTimeMillis();
        for (int i = 0; i < ps.length(); i++) {
            JSONObject p = ps.optJSONObject(i);
            long t = p == null ? 0 : p.optLong("at_ms", 0);
            if (t > now) return t;
        }
        JSONObject f = ps.optJSONObject(0);
        return f == null ? 0 : f.optLong("at_ms", 0) + 86400_000L;
    }

    /** منبّه على أول وقت صلاة جاي، عشان الشاشة تقلب في اللحظة مش بعد نص ساعة */
    static void arm(Context ctx) {
        long at = nextAt(ctx);
        if (at <= System.currentTimeMillis()) return;
        try {
            AlarmManager am = (AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
            if (am == null) return;
            Intent fire = new Intent(ctx, WidgetTick.class).setAction(WidgetTick.ACTION);
            int flags = PendingIntent.FLAG_UPDATE_CURRENT;
            if (Build.VERSION.SDK_INT >= 23) flags |= PendingIntent.FLAG_IMMUTABLE;
            PendingIntent pi = PendingIntent.getBroadcast(ctx, TICK_RC, fire, flags);
            // احتياطي: منبّه تاني كل ٣٠ دقيقة بيرسم الشاشة من الأول. لو منبّه الصلاة نفسه ضاع
            // (نظام قتل التطبيق، أو منبّه دقيق ممنوع)، الصلاة الجاية بتتصلّح في خلال نص ساعة
            // بدل ما تفضل على صلاة فاتت والعداد يمشي سالب.
            try {
                Intent again = new Intent(ctx, WidgetTick.class).setAction(WidgetTick.ACTION);
                PendingIntent backup = PendingIntent.getBroadcast(ctx, TICK_RC + 1, again, flags);
                am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, System.currentTimeMillis() + 30 * 60_000L, backup);
            } catch (Throwable ignored) { }
            // العدّاد نص، فمحتاج يتحدّث كل دقيقة عشان الدقايق تفضل مظبوطة — بس **والشاشة شغالة**.
            // والشاشة مقفولة مفيش حد شايف الودجت، فبنستنى إشارة إن الشاشة ولّعت (WidgetScreenOn)
            // أو الاحتياطي كل ٣٠ دقيقة، فمفيش استهلاك بطارية في الفاضي.
            try {
                if (screenInteractive(ctx)) {
                    Intent min = new Intent(ctx, WidgetTick.class).setAction(WidgetTick.ACTION_MINUTE);
                    PendingIntent mp = PendingIntent.getBroadcast(ctx, TICK_RC + 2, min, flags);
                    long nextMinute = ((System.currentTimeMillis() / 60_000L) + 1) * 60_000L + 500L;
                    am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, nextMinute, mp);
                }
            } catch (Throwable ignored) { }
            long when = at + 2000;   // بعد الوقت بشوية، عشان مايقلبش قبل الوقت بجزء من ثانية
            if (AlarmScheduler.exactAllowed(ctx)) {
                try {
                    am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, when, pi);
                    return;
                } catch (SecurityException ignored) { }
            }
            am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, when, pi);
        } catch (Throwable ignored) { }
    }

    /** الشاشة ولّعت والمستخدم شايف؟ (من غيرها مفيش تحديث كل دقيقة) */
    static boolean screenInteractive(Context ctx) {
        try {
            android.os.PowerManager pm = (android.os.PowerManager) ctx.getSystemService(Context.POWER_SERVICE);
            return pm == null || pm.isInteractive();
        } catch (Throwable t) { return false; }
    }

    /** شكل احتياطي بسيط: لو حاجة في الرسم وقعت، المساحة تبان فيها حاجة بدل ما تفضل فاضية */
    static void fallback(Context ctx, int id) {
        try {
            RemoteViews v = new RemoteViews(ctx.getPackageName(), R.layout.widget_safe);
            AppWidgetManager.getInstance(ctx).updateAppWidget(id, v);
        } catch (Throwable ignored) { }
    }

    static void render(Context ctx, AppWidgetManager m, int id) {
        int minW = 250, minH = 40;
        try {
            Bundle o = m.getAppWidgetOptions(id);
            minW = o.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 250);
            minH = o.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, 40);
        } catch (Throwable ignored) { }
        // صفين = ٢×٥، عمود واحد بس فيه مساحة للعداد فوق = ١×٥، وإلا ١×٤
        final int size = minH >= 100 ? 25 : (minW >= 290 ? 5 : 4);
        int layout = size == 25 ? R.layout.widget_2x5 : (size == 5 ? R.layout.widget_1x5 : R.layout.widget_1x4);
        RemoteViews v = new RemoteViews(ctx.getPackageName(), layout);

        JSONArray ps = prayers(ctx);
        long now = System.currentTimeMillis();
        // الصلاة الجاية بتتحسب من الوقت الحالي في كل رسمة (مش من آخر مرة)، والقرار في دالة
        // واحدة متستة: أول وقت لسه جاي، ولو كلهم فاتوا ففجر بكرة. بعد الصلاة العداد مش بيبقى سالب.
        long[] times = new long[Math.min(ps.length(), 5)];
        for (int i = 0; i < times.length; i++) {
            JSONObject p = ps.optJSONObject(i);
            times[i] = p == null ? 0 : p.optLong("at_ms", 0);
        }
        int next = Countdown.nextIndex(times, now);
        long nextMs = Countdown.nextMs(times, now);
        if (next < 0) next = 0;

        int[] nId = { R.id.w_n0, R.id.w_n1, R.id.w_n2, R.id.w_n3, R.id.w_n4 };
        int[] tId = { R.id.w_t0, R.id.w_t1, R.id.w_t2, R.id.w_t3, R.id.w_t4 };
        String nextName = "", nextLabel = "";
        for (int i = 0; i < 5; i++) {
            JSONObject p = ps.optJSONObject(i);
            String nm = p == null ? "" : p.optString("name", "");
            String lb = p == null ? "" : p.optString("label", "");
            if (i == next) { nextName = nm; nextLabel = lb; }
            v.setTextViewText(nId[i], nm.isEmpty() ? ctx.getString(R.string.widget_dash) : nm);
            v.setTextViewText(tId[i], lb.isEmpty() ? ctx.getString(R.string.widget_dash) : lb);
            boolean on = i == next;
            // المربع الكبير لكل صلاة جاي من الـlayout، وخلفية **الحاوية** بتتغيّر للصلاة الجاية
            // (أبيض بدل الخفيف) — مش خلفية على النص نفسه، فمفيش «حبة» جوه المربع.
            if (size != 4) {
                int[] bId = { R.id.w_b0, R.id.w_b1, R.id.w_b2, R.id.w_b3, R.id.w_b4 };
                int bg = size == 25 ? (on ? R.drawable.w_chip_on_big : R.drawable.w_chip_big)
                                    : (on ? R.drawable.w_chip_on : R.drawable.w_chip);
                v.setInt(bId[i], "setBackgroundResource", bg);
                v.setTextColor(nId[i], ctx.getColor(on ? R.color.w_on_sub : R.color.w_sub));
                v.setTextColor(tId[i], ctx.getColor(on ? R.color.w_on_ink : R.color.w_ink));
            } else {
                v.setTextColor(nId[i], ctx.getColor(on ? R.color.w_ink : R.color.w_sub));
                v.setTextColor(tId[i], ctx.getColor(R.color.w_ink));
            }
        }

        // العدّاد نص محسوب (ساعات:دقايق) مش Chronometer: الـChronometer بيكمّل لتحت الصفر
        // وبينسى إن الصلاة عدّت، وكان بيطلع «فاضل -06:50» بعد المغرب. النص بيتحسب من الفاضل
        // الحقيقي للصلاة الجاية، ومستحيل يبقى سالب.
        String countText = "فاضل " + Countdown.label(Countdown.remainingMs(nextMs, now));
        // التاريخ الهجري: سطر صغير في الهيدر. في ١×٤ (أصغر مقاس) مفيش هيدر، فبيلزق جنب العدّاد.
        String hijri = hijriToday(ctx);
        if (size != 4) {
            try {
                if (hijri.isEmpty()) v.setViewVisibility(R.id.w_hijri, View.GONE);
                else { v.setViewVisibility(R.id.w_hijri, View.VISIBLE); v.setTextViewText(R.id.w_hijri, hijri); }
            } catch (Throwable ignored) { }
        }
        boolean ticking = nextMs > now;
        if (size == 4) {
            // العداد جوّه خانة الصلاة الجاية نفسها: أضيق حاجة ممكنة، وباقي الخانات زي ما هي
            int[] cId = { R.id.w_c0, R.id.w_c1, R.id.w_c2, R.id.w_c3, R.id.w_c4 };
            for (int i = 0; i < 5; i++) v.setViewVisibility(cId[i], View.GONE);
            if (ticking) {
                v.setViewVisibility(cId[next], View.VISIBLE);
                String cd = Countdown.label(Countdown.remainingMs(nextMs, now));
                v.setTextViewText(cId[next], hijri.isEmpty() ? cd : cd + " · " + hijri);
            }
        } else {
            if (size == 5) {
                v.setTextViewText(R.id.w_prayer, nextName.isEmpty() ? "مواقيت الصلاة" : nextName);
                v.setTextViewText(R.id.w_time, nextLabel.isEmpty() ? "—" : nextLabel);
            } else {
                v.setTextViewText(R.id.w_next_text,
                    (nextName.isEmpty() ? "مواقيت الصلاة" : nextName) + (nextLabel.isEmpty() ? "" : " " + nextLabel));
            }
            v.setViewVisibility(R.id.w_count, ticking ? View.VISIBLE : View.GONE);
            if (ticking) v.setTextViewText(R.id.w_count, countText);
        }

        Intent open = new Intent(ctx, MainActivity.class);
        open.putExtra("url", "/#/today");
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
        PendingIntent pi = PendingIntent.getActivity(ctx, 0, open, flags);
        v.setOnClickPendingIntent(R.id.w_root, pi);
        m.updateAppWidget(id, v);
    }
}
