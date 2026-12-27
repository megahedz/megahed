package eg.megahed.home;

import android.content.Context;
import android.content.SharedPreferences;

import org.json.JSONArray;
import org.json.JSONObject;

import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Calendar;
import java.util.Date;
import java.util.List;
import java.util.Locale;
import java.util.TimeZone;
import java.util.UUID;

/**
 * المواعيد والتذكيرات بتتحفظ على الفون الأول.
 *
 * الإضافة والتعديل والمسح بيتكتبوا هنا في نفس اللحظة، والمنبّه بيتحجز على طول — البرنامج مفتوح
 * أو مقفول، وفيه نت أو مفيش. كل عملية بتتحفظ في طابور (queue) ببصمة ليها، والطابور بيترفع للسيرفر
 * أول ما لفة تنجح. السيرفر بيلحق، مش شرط عشان التنبيه يضرب.
 *
 * التعارض: السيرفر هو اللي يكسب، بس التعديل اللي اترجع بيتحفظ في «lost» عشان مايضيعش في السكات.
 */
final class LocalStore {
    private static final String KEY_SCHED = "schedules", KEY_ROUT = "routines", KEY_QUEUE = "queue",
        KEY_LOST = "lost", KEY_SINCE = "since", KEY_AT = "local_at";
    private static final TimeZone CAIRO = TimeZone.getTimeZone("Africa/Cairo");

    private LocalStore() {}

    private static SharedPreferences p(Context c) { return c.getSharedPreferences("mh-local", Context.MODE_PRIVATE); }

    static JSONArray list(Context c, String kind) {
        try { return new JSONArray(p(c).getString(kindKey(kind), "[]")); } catch (Throwable t) { return new JSONArray(); }
    }
    private static String kindKey(String kind) { return "routine".equals(kind) ? KEY_ROUT : KEY_SCHED; }
    private static void putList(Context c, String kind, JSONArray a) { p(c).edit().putString(kindKey(kind), a.toString()).apply(); }

    static int pending(Context c) {
        try { return new JSONArray(p(c).getString(KEY_QUEUE, "[]")).length(); } catch (Throwable t) { return 0; }
    }
    static int lostCount(Context c) {
        try { return new JSONArray(p(c).getString(KEY_LOST, "[]")).length(); } catch (Throwable t) { return 0; }
    }

    /** كل صف محلي بشكل واحد للطرفين: المواعيد والتذكيرات ليهم نفس الحقول هنا */
    private static JSONObject row(String kind, String id, JSONObject f) {
        JSONObject o = new JSONObject();
        try {
            o.put("kind", kind);
            o.put("id", id == null ? "" : id);
            o.put("title", f.optString("title", ""));
            o.put("at", f.optString("at", ""));
            o.put("days", f.optJSONArray("days") == null ? new JSONArray() : f.optJSONArray("days"));
            o.put("on_date", f.optString("on_date", ""));
            o.put("detail", f.optString("detail", ""));
            o.put("place", f.optString("place", ""));
            o.put("every_days", f.optInt("every_days", 0));
            o.put("every_from", f.optString("every_from", ""));
            o.put("active", f.optBoolean("active", true));
            o.put("owner_id", f.optInt("owner_id", 0));
            o.put("updated_at", f.optString("updated_at", ""));
            o.put("pending", f.optBoolean("pending", false));
        } catch (Throwable ignored) { }
        return o;
    }

    /** نسخة السيرفر بتنزل هنا زي ما هي: هي الأحدث، والنسخة المحلية اللي كانت مستنية بتتشال */
    static void putServerRows(Context c, String kind, JSONArray rows) {
        JSONArray local = list(c, kind);
        JSONArray out = new JSONArray();
        List<String> serverIds = new ArrayList<>();
        for (int i = 0; i < rows.length(); i++) {
            JSONObject r = rows.optJSONObject(i);
            if (r == null) continue;
            serverIds.add(String.valueOf(r.optInt("id", 0)));
            out.put(row(kind, String.valueOf(r.optInt("id", 0)), r));
        }
        // المحلي اللي لسه مرفوعش (id بيبدأ بـlocal-) بيفضل مكانه لحد ما السيرفر يديه رقم
        for (int i = 0; i < local.length(); i++) {
            JSONObject r = local.optJSONObject(i);
            if (r == null) continue;
            if (!String.valueOf(r.optString("id", "")).startsWith("local-")) continue;
            out.put(r);
        }
        putList(c, kind, out);
    }

    /** مفتاح المنبّه اللي السيرفر بيستخدمه: عشان الاتنين مايحجزوش نفس التذكير مرتين */
    static String key(String kind, String id) { return ("routine".equals(kind) ? "routine:" : "appt:") + id; }

    /** إضافة أو تعديل من الفون: بيتكتب محليًا في نفس اللحظة، وبيتسجّل في الطابور للسيرفر */
    static JSONObject save(Context c, String kind, String id, JSONObject fields, boolean queue) {
        JSONArray local = list(c, kind);
        String realId = id == null ? "" : id;
        if (realId.isEmpty()) realId = "local-" + UUID.randomUUID().toString().substring(0, 8);
        JSONObject old = null;
        for (int i = 0; i < local.length(); i++) {
            JSONObject r = local.optJSONObject(i);
            if (r != null && realId.equals(r.optString("id"))) { old = r; break; }
        }
        JSONObject merged = new JSONObject();
        try {
            if (old != null) { java.util.Iterator<String> it = old.keys(); while (it.hasNext()) { String k = it.next(); merged.put(k, old.opt(k)); } }
            java.util.Iterator<String> it = fields.keys();
            while (it.hasNext()) { String k = it.next(); merged.put(k, fields.opt(k)); }
            merged.put("id", realId);
            merged.put("active", true);
            merged.put("pending", queue);
        } catch (Throwable ignored) { }
        JSONArray out = new JSONArray();
        boolean replaced = false;
        for (int i = 0; i < local.length(); i++) {
            JSONObject r = local.optJSONObject(i);
            if (r != null && realId.equals(r.optString("id"))) { out.put(merged); replaced = true; }
            else if (r != null) out.put(r);
        }
        if (!replaced) out.put(merged);
        putList(c, kind, out);
        if (queue) enqueue(c, kind, old == null ? "create" : "update", realId, merged);
        return merged;
    }

    /** مسح من الفون: علامة (active=false) زي السيرفر بالظبط — مفيش صف بيختفي من غير أثر */
    static void remove(Context c, String kind, String id, boolean queue) {
        JSONArray local = list(c, kind);
        JSONArray out = new JSONArray();
        JSONObject old = null;
        for (int i = 0; i < local.length(); i++) {
            JSONObject r = local.optJSONObject(i);
            if (r == null) continue;
            if (String.valueOf(id).equals(r.optString("id"))) {
                try { r.put("active", false); r.put("pending", queue); } catch (Throwable ignored) { }
                old = r;
            }
            out.put(r);
        }
        putList(c, kind, out);
        if (queue && old != null) enqueue(c, kind, "delete", String.valueOf(id), old);
    }

    private static void enqueue(Context c, String kind, String action, String id, JSONObject row) {
        try {
            JSONArray q = new JSONArray(p(c).getString(KEY_QUEUE, "[]"));
            JSONObject op = new JSONObject();
            op.put("op_id", UUID.randomUUID().toString());
            op.put("kind", kind);
            op.put("action", action);
            op.put("local_id", String.valueOf(id).startsWith("local-") ? id : "");
            if (!String.valueOf(id).startsWith("local-")) op.put("id", id);
            op.put("base_updated_at", row == null ? "" : row.optString("updated_at", ""));
            op.put("fields", fieldsOf(row));
            JSONArray out = new JSONArray();
            for (int i = 0; i < q.length(); i++) out.put(q.get(i));
            out.put(op);
            p(c).edit().putString(KEY_QUEUE, out.toString()).apply();
        } catch (Throwable t) { Crash.note(c, "local enqueue: " + t); }
    }

    private static JSONObject fieldsOf(JSONObject row) {
        JSONObject f = new JSONObject();
        if (row == null) return f;
        try {
            String[] keys = { "title", "at", "days", "on_date", "detail", "place", "every_days", "every_from", "kind", "owner_id", "active" };
            for (String k : keys) if (row.has(k)) f.put(k, row.opt(k));
        } catch (Throwable ignored) { }
        return f;
    }

    static JSONArray queue(Context c) {
        try { return new JSONArray(p(c).getString(KEY_QUEUE, "[]")); } catch (Throwable t) { return new JSONArray(); }
    }
    static void setQueue(Context c, JSONArray q) { p(c).edit().putString(KEY_QUEUE, q.toString()).apply(); }

    /** العملية اللي اترجعت كتعارض: تعديله بيتحفظ هنا بدل ما يضيع، والتطبيق يقدر يقوله بعدين */
    static void keepLost(Context c, String kind, String id, JSONObject fields) {
        try {
            JSONArray l = new JSONArray(p(c).getString(KEY_LOST, "[]"));
            JSONObject o = new JSONObject();
            o.put("kind", kind);
            o.put("id", id == null ? "" : id);
            o.put("fields", fields == null ? new JSONObject() : fields);
            o.put("at", System.currentTimeMillis());
            JSONArray out = new JSONArray();
            for (int i = 0; i < l.length(); i++) out.put(l.get(i));
            out.put(o);
            p(c).edit().putString(KEY_LOST, out.toString()).apply();
        } catch (Throwable ignored) { }
    }

    static String since(Context c) { return p(c).getString(KEY_SINCE, ""); }
    static void setSince(Context c, String iso) { p(c).edit().putString(KEY_SINCE, iso == null ? "" : iso).apply(); }

    // ---------- الجاي في الـ٢٤ ساعة، محسوب هنا على الفون ----------

    static String dayKey(long ms) { return new SimpleDateFormat("yyyy-MM-dd", Locale.US).format(new Date(ms)); }
    private static String weekdayKey(long ms) {
        SimpleDateFormat f = new SimpleDateFormat("EEE", Locale.US); f.setTimeZone(CAIRO);
        return f.format(new Date(ms)).toLowerCase(Locale.US);
    }
    /** وقت القاهرة الحقيقي ليوم وساعة — بيتحسب بالتوقيت الصيفي من الجهاز نفسه */
    static long atMs(String day, String hhmm) {
        try {
            String[] d = day.split("-"), t = hhmm.split(":");
            Calendar c = Calendar.getInstance(CAIRO);
            c.clear();
            c.set(Integer.parseInt(d[0]), Integer.parseInt(d[1]) - 1, Integer.parseInt(d[2]),
                Integer.parseInt(t[0]), Integer.parseInt(t[1]), 0);
            return c.getTimeInMillis();
        } catch (Throwable t) { return 0; }
    }
    private static boolean onDay(JSONArray days, String dk) {
        for (int i = 0; i < days.length(); i++) {
            String d = String.valueOf(days.optString(i, "")).toLowerCase(Locale.US);
            if ("daily".equals(d) || d.equals(dk)) return true;
        }
        return false;
    }
    private static long dayDiff(String a, String b) {
        try {
            SimpleDateFormat f = new SimpleDateFormat("yyyy-MM-dd", Locale.US);
            f.setTimeZone(TimeZone.getTimeZone("UTC"));
            return Math.round((f.parse(a).getTime() - f.parse(b).getTime()) / 86400000.0);
        } catch (Throwable t) { return 0; }
    }

    /** نفس شكل السيرفر بالظبط: key / at_ms / title / body / url */
    static JSONArray upcoming(Context c, long nowMs, long horizonMs) {
        JSONArray out = new JSONArray();
        for (int pass = 0; pass < 2; pass++) {
            String kind = pass == 0 ? "schedule" : "routine";
            JSONArray rows = list(c, kind);
            for (int i = 0; i < rows.length(); i++) {
                JSONObject r = rows.optJSONObject(i);
                if (r == null || !r.optBoolean("active", true)) continue;
                String at = r.optString("at", "");
                if (at.length() < 5) continue;
                String title = r.optString("title", "");
                String id = r.optString("id", "");
                if (id.isEmpty()) continue;
                for (int d = 0; d < 2; d++) {
                    long dayMs = nowMs + d * 86400000L;
                    String day = dayKey(dayMs), dk = weekdayKey(dayMs);
                    String onDate = r.optString("on_date", "");
                    int every = r.optInt("every_days", 0);
                    boolean when;
                    if (!onDate.isEmpty()) when = onDate.equals(day);
                    else if (every > 0) {
                        String from = r.optString("every_from", "");
                        long diff = from.isEmpty() ? -1 : dayDiff(day, from);
                        when = diff >= 0 && diff % every == 0;
                    } else when = onDay(r.optJSONArray("days"), dk);
                    if (!when) continue;
                    long atMs = atMs(day, at);
                    if (atMs <= nowMs + 5000 || atMs > nowMs + horizonMs) continue;
                    try {
                        JSONObject it = new JSONObject();
                        it.put("key", key(kind, id));
                        it.put("at_ms", atMs);
                        it.put("title", "Megahed's Home");
                        it.put("body", title + " · " + at);
                        it.put("url", "routine".equals(kind) ? "#/today" : "#/habits");
                        out.put(it);
                    } catch (Throwable ignored) { }
                }
            }
        }
        return out;
    }
}
