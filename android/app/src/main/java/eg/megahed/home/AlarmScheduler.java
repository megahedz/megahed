package eg.megahed.home;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.HashSet;
import java.util.Set;

/**
 * المواعيد الجاية بتتحوّل لمنبّهات دقيقة في أندرويد نفسه (AlarmManager)، مش استنى خدمة في المقدمة
 * تفضل صاحية: الخدمة ممكن أندرويد يقتلها، والمنبّه بيصحّي الجهاز في وقته بالظبط.
 *
 * السيرفر بيبعت الجاي في ٢٤ ساعة مع كل طلب (/api/reminders/due → upcoming)، فكل ما الشل يسأل
 * بنعيد ترتيب المنبّهات: اللي فات بيتشال، واللي لسه جاي بيتحجز. ومع الإقلاع وتحديث التطبيق
 * وفتح البرنامج، بنقرا آخر قايمة متخزّنة ونعيد حجزها.
 *
 * لو أندرويد مش مدّي إذن المنبّهات الدقيقة (أندرويد ١٢+)، بنحجز منبّه عادي (setAndAllowWhileIdle)
 * وبنقولها بصراحة على الشاشة — منبّه متأخر دقيقة أهون من منبّه مش موجود، بس مش هنقول «دقيق» وهو مش دقيق.
 */
final class AlarmScheduler {
    static final String CACHE = "upcoming";        // آخر قايمة من السيرفر، عشان الإقلاع يلاقي حاجة
    private static final String SET = "alarms_set"; // اللي محجوز دلوقتي، عشان يتشال اللي مابقاش له لازمة
    static final String MAP = "alarms_map";         // رقم الطلب → المفتاح ووقته (للشاشة ولعدم الإلغاء الغلط)

    private AlarmScheduler() {}

    /** منبّه الحراسة: كل ١٥ دقيقة بيسأل «الخدمة لسه شغالة؟» ويشغّلها لو وقعت. */
    static final String WATCHDOG_ACTION = "eg.megahed.home.WATCHDOG";
    static final int WATCHDOG_REQ = 9001;
    static final long WATCHDOG_MIN = 15;

    /** بيحجز منبّه الحراسة مرة واحدة؛ اللي بيصحى بيرجع يحجزه تاني (كل ١٥ دقيقة) */
    static void watchdog(Context c) {
        AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;
        PendingIntent pi = watchdogIntent(c);
        long at = System.currentTimeMillis() + WATCHDOG_MIN * 60_000L;
        try {
            if (exactAllowed(c)) am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi);
            else am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi);
        } catch (Throwable t) {
            try { am.set(AlarmManager.RTC_WAKEUP, at, pi); } catch (Throwable ignored) { }
        }
    }

    static PendingIntent watchdogIntent(Context c) {
        Intent i = new Intent(c, AlarmReceiver.class).setAction(WATCHDOG_ACTION);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= 23) flags |= PendingIntent.FLAG_IMMUTABLE;
        return PendingIntent.getBroadcast(c, WATCHDOG_REQ, i, flags);
    }

    static boolean exactAllowed(Context c) {
        if (Build.VERSION.SDK_INT < 31) return true;
        AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        return am != null && am.canScheduleExactAlarms();
    }

    /** آخر قايمة جاية من السيرفر، محفوظة على الديسك */
    static String cached(Context c) {
        return Prefs.of(c).getString(CACHE, "[]");
    }

    static void remember(Context c, JSONArray upcoming) {
        if (upcoming == null) return;
        Prefs.of(c).edit().putString(CACHE, upcoming.toString()).apply();
    }

    /** The server is the authority for the saved prayer toggle and lead; cache both for offline scheduling. */
    static void rememberPrayer(Context c, JSONObject prayer) {
        if (prayer == null || !prayer.has("remind")) return;
        Prefs.of(c).edit().putBoolean("prayer_remind", prayer.optBoolean("remind", false))
            .putInt("prayer_lead", Math.max(0, Math.min(30, prayer.optInt("lead", 0)))).apply();
    }

    /** إعادة حجز كل حاجة من القايمة المتخزّنة (بعد إقلاع، تحديث، أو فتح البرنامج) */
    static void reschedule(Context c) {
        try { schedule(c, new JSONArray(cached(c))); } catch (Exception ignored) { }
    }

    static void schedule(Context c, JSONArray upcoming) {
        if (upcoming == null) return;
        AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;
        SharedPreferences p = Prefs.of(c);
        Set<String> before = new HashSet<>(p.getStringSet(SET, new HashSet<>()));
        Set<String> now = new HashSet<>();
        // خريطة اللي محجوز فعلًا: رقم الطلب → (المفتاح، وقته). منها الشاشة بتقول المنبّه الجاي
        // إمتى، ومنها بنعرف مانلغيش منبّه وقته لسه بيحصل في اللحظة دي.
        JSONObject booked = new JSONObject();
        JSONObject wasBooked = new JSONObject();
        try { wasBooked = new JSONObject(p.getString(MAP, "{}")); } catch (Throwable ignored) { }
        long earliest = 0;
        boolean exact = exactAllowed(c);
        JSONArray combined = new JSONArray();
        Set<String> keys = new HashSet<>();
        for (int i = 0; i < upcoming.length(); i++) {
            JSONObject it = upcoming.optJSONObject(i);
            if (it != null) { combined.put(it); keys.add(it.optString("key", "")); }
        }
        JSONArray local = LocalPrayerTimes.upcoming(System.currentTimeMillis(),
            p.getBoolean("prayer_remind", false), p.getInt("prayer_lead", 0));
        for (int i = 0; i < local.length(); i++) {
            JSONObject it = local.optJSONObject(i);
            if (it != null && keys.add(it.optString("key", ""))) combined.put(it);
        }
        // اللي على الفون كمان: المواعيد والتذكيرات اللي اتحفظت محليًا ولسه مرفوعتش للسيرفر
        // (أو السيرفر مش راد أصلًا). نفس المفتاح بيخلي اللي جاي من السيرفر يغلب ومنتحجزش مرتين.
        JSONArray mine = LocalStore.upcoming(c, System.currentTimeMillis(), 24L * 3600L * 1000L);
        for (int i = 0; i < mine.length(); i++) {
            JSONObject it = mine.optJSONObject(i);
            if (it != null && keys.add(it.optString("key", ""))) combined.put(it);
        }
        for (int i = 0; i < combined.length(); i++) {
            JSONObject it = combined.optJSONObject(i);
            if (it == null) continue;
            long at = it.optLong("at_ms", 0);
            String key = it.optString("key", "");
            if (at <= System.currentTimeMillis() + 5000 || key.isEmpty()) continue;
            int rc = key.hashCode();
            Intent fire = new Intent(c, AlarmReceiver.class)
                .setAction(AlarmReceiver.ACTION)
                .putExtra("key", key)
                .putExtra("title", it.optString("title"))
                .putExtra("body", it.optString("body"))
                .putExtra("url", it.optString("url", "/"))
                .putExtra("at", at);
            int flags = PendingIntent.FLAG_UPDATE_CURRENT;
            if (Build.VERSION.SDK_INT >= 23) flags |= PendingIntent.FLAG_IMMUTABLE;
            PendingIntent pi = PendingIntent.getBroadcast(c, rc, fire, flags);
            try {
                // تذكير الصلاة والأذكار بيحجز «ساعة منبّه»: أندرويد بيعتبرها استثناء من وضع
                // النوم العميق، فبتوصل في وقتها بدل ما تتأخر. الباقي منبّه دقيق عادي.
                if (key.startsWith("prayer:") || key.startsWith("adhkar:")) {
                    Intent show = new Intent(c, MainActivity.class);
                    PendingIntent showPi = PendingIntent.getActivity(c, rc, show,
                        PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0));
                    am.setAlarmClock(new AlarmManager.AlarmClockInfo(at, showPi), pi);
                } else if (exact) am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi);
                else am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi);
            } catch (SecurityException e) {
                // الإذن اتشال من تحت إيدينا: بنكمل بمنبّه عادي بدل ما الشل يسكت
                exact = false;
                try { am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi); } catch (Throwable ignored) { }
            }
            now.add(String.valueOf(rc));
            try { booked.put(String.valueOf(rc), new JSONObject().put("key", key).put("at", at)); } catch (Throwable ignored) { }
            if (earliest == 0 || at < earliest) earliest = at;
        }
        // اللي كان محجوز ومابقاش في القايمة (اتنفّذ أو اتشال من السيرفر): بيتلغي
        long justNow = System.currentTimeMillis() - 10 * 60_000L;
        for (String old : before) {
            if (now.contains(old)) continue;
            // منبّه وقته عدّى في آخر ١٠ دقايق ومحصلش إنه اتلغى؟ بنسيبه: ممكن يكون أندرويد لسه
            // بيصحّي الجهاز وهو بيوصل، وإلغاؤه في اللحظة دي هو اللي بيخلي التذكير «يتأخر».
            try {
                JSONObject o = wasBooked.optJSONObject(old);
                if (o != null && o.optLong("at", 0) > justNow) continue;
            } catch (Throwable ignored) { }
            try {
                Intent fire = new Intent(c, AlarmReceiver.class).setAction(AlarmReceiver.ACTION);
                int flags = PendingIntent.FLAG_NO_CREATE;
                if (Build.VERSION.SDK_INT >= 23) flags |= PendingIntent.FLAG_IMMUTABLE;
                PendingIntent pi = PendingIntent.getBroadcast(c, Integer.parseInt(old), fire, flags);
                if (pi != null) { am.cancel(pi); pi.cancel(); }
            } catch (Throwable ignored) { }
        }
        p.edit().putString(MAP, booked.toString())
            .putStringSet(SET, now)
            .putInt("alarms_n", now.size())
            .putLong("alarms_next", earliest)
            .putBoolean("alarms_exact", exact)
            .putLong("alarms_at", System.currentTimeMillis())
            .apply();
    }

    /** كام منبّه محجوز، وأول واحد إمتى، وهل دقيق — للشاشة */
    static String state(Context c) {
        SharedPreferences p = Prefs.of(c);
        JSONObject o = new JSONObject();
        try {
            o.put("n", p.getInt("alarms_n", 0));
            o.put("next", p.getLong("alarms_next", 0));
            o.put("exact", p.getBoolean("alarms_exact", false));
            o.put("exact_allowed", exactAllowed(c));
            o.put("battery_ok", ReminderService.batteryOk(c));
            o.put("at", p.getLong("alarms_at", 0));
            // اللي محجوز فعلًا في أندرويد دلوقتي: أقرب ٦ بالاسم والوقت — عشان الشاشة تثبت إن
            // المنبّه اتحجز مش بس اتحسب.
            JSONArray arr = new JSONArray();
            try {
                JSONObject map = new JSONObject(p.getString(MAP, "{}"));
                java.util.List<JSONObject> all = new java.util.ArrayList<>();
                for (java.util.Iterator<String> it = map.keys(); it.hasNext(); ) {
                    JSONObject e = map.optJSONObject(it.next());
                    if (e != null && e.optLong("at", 0) > System.currentTimeMillis()) all.add(e);
                }
                all.sort((a, b) -> Long.compare(a.optLong("at"), b.optLong("at")));
                for (int i = 0; i < all.size() && i < 6; i++) arr.put(all.get(i));
            } catch (Throwable ignored) { }
            o.put("booked", arr);
        } catch (Exception ignored) { }
        return o.toString();
    }
}
