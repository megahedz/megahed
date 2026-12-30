package eg.megahed.home;

import android.content.Context;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/**
 * رفع اللي اتعمل على الفون للسيرفر، ونزول اللي اتغيّر عليه.
 *
 * بيشتغل بعد أي لفة ناجحة، وبكده لو النت رجع بعد شوية انقطاع كل حاجة اتعملت في الفترة دي
 * بتوصل مرة واحدة. التعارض: السيرفر يكسب، والنسخة اللي اترجعت بتتحفظ محليًا وبيتنبّه صاحبها —
 * مفيش تعديل بيضيع في السكات.
 */
final class Sync {
    private Sync() {}

    private static JSONObject call(String base, String path, String method, String token, JSONObject body) {
        HttpURLConnection c = null;
        try {
            c = (HttpURLConnection) new URL(base + path).openConnection();
            c.setRequestMethod(method);
            c.setConnectTimeout(4000);
            c.setReadTimeout(6000);
            c.setRequestProperty("Authorization", "Bearer " + token);
            if (body != null) {
                c.setDoOutput(true);
                c.setRequestProperty("Content-Type", "application/json");
                byte[] b = body.toString().getBytes("UTF-8");
                try (OutputStream o = c.getOutputStream()) { o.write(b); }
            }
            if (c.getResponseCode() != 200) return null;
            InputStream in = c.getInputStream();
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            in.close();
            return new JSONObject(new String(out.toByteArray(), "UTF-8"));
        } catch (Throwable t) {
            return null;
        } finally {
            if (c != null) c.disconnect();
        }
    }

    /** لفة مزامنة كاملة: رفع الطابور، دمج اللي رجع، وتنبيه لو تعديل اترجع. بيرجع true لو وصل */
    static boolean round(Context ctx, String base, String token) {
        if (base == null || base.isEmpty() || token == null || token.isEmpty()) return false;
        JSONArray queue = LocalStore.queue(ctx);
        JSONObject answer;
        if (queue.length() > 0) {
            JSONObject body = new JSONObject();
            try { body.put("ops", queue); } catch (Throwable t) { return false; }
            answer = call(base, "/api/sync", "POST", token, body);
            if (answer == null) return false;
            afterPush(ctx, queue, answer);
        } else {
            String since = LocalStore.since(ctx);
            answer = call(base, "/api/sync" + (since.isEmpty() ? "" : "?since=" + since), "GET", token, null);
            if (answer == null) return false;
        }
        merge(ctx, answer);
        return true;
    }

    private static void afterPush(Context ctx, JSONArray queue, JSONObject answer) {
        JSONArray applied = answer.optJSONArray("applied");
        JSONArray conflicts = answer.optJSONArray("conflicts");
        JSONArray mapped = answer.optJSONArray("mapped");
        java.util.Set<String> done = new java.util.HashSet<>();
        java.util.Set<String> rejected = new java.util.HashSet<>();
        for (int i = 0; applied != null && i < applied.length(); i++) done.add(applied.optString(i, ""));
        for (int i = 0; conflicts != null && i < conflicts.length(); i++) {
            JSONObject cf = conflicts.optJSONObject(i);
            if (cf != null) rejected.add(cf.optString("op_id", ""));
        }
        // اللي اترفض: نسخته المحلية بتتحفظ في «lost» وصاحبه بيتقاله — قبل ما السيرفر يغطي عليها
        JSONArray kept = new JSONArray();
        for (int i = 0; i < queue.length(); i++) {
            JSONObject op = queue.optJSONObject(i);
            if (op == null) continue;
            String opId = op.optString("op_id", "");
            if (!rejected.contains(opId)) continue;
            LocalStore.keepLost(ctx, op.optString("kind", ""), op.optString("id", ""), op.optJSONObject("fields"));
            kept.put(op);
        }
        if (kept.length() > 0) notifyConflict(ctx, kept);
        // اللي خلص (اتطبق أو اترفض) بيطلع من الطابور — الرفض اتسجل، فمفيش فايدة من إعادته
        JSONArray rest = new JSONArray();
        for (int i = 0; i < queue.length(); i++) {
            JSONObject op = queue.optJSONObject(i);
            if (op == null) continue;
            String opId = op.optString("op_id", "");
            if (done.contains(opId) || rejected.contains(opId)) continue;
            rest.put(op);
        }
        LocalStore.setQueue(ctx, rest);
        // الصف المحلي اللي بقى له رقم على السيرفر بيتشال، عشان مايتحجزش منبّهين لنفس التذكير
        for (int i = 0; mapped != null && i < mapped.length(); i++) {
            JSONObject m = mapped.optJSONObject(i);
            if (m == null) continue;
            dropLocal(ctx, m.optString("kind", ""), m.optString("local_id", ""));
        }
    }

    private static void dropLocal(Context ctx, String kind, String localId) {
        if (localId == null || localId.isEmpty()) return;
        JSONArray rows = LocalStore.list(ctx, kind);
        JSONArray out = new JSONArray();
        for (int i = 0; i < rows.length(); i++) {
            JSONObject r = rows.optJSONObject(i);
            if (r == null) continue;
            if (localId.equals(r.optString("id", ""))) continue;
            out.put(r);
        }
        LocalStore.putServerRows(ctx, kind, out);   // نفس المسار: بيرجع المحلي اللي لسه مرفوعش
    }

    private static void merge(Context ctx, JSONObject answer) {
        JSONArray s = answer.optJSONArray("schedules");
        JSONArray r = answer.optJSONArray("routines");
        if (s != null) LocalStore.putServerRows(ctx, "schedule", s);
        if (r != null) LocalStore.putServerRows(ctx, "routine", r);
        String now = answer.optString("now", "");
        if (!now.isEmpty()) LocalStore.setSince(ctx, now);
    }

    /** تنبيه واحد بعدّة تعديلات اترجعت — بالتسمية، عشان يعرف هو كان بيعدّل إيه */
    private static void notifyConflict(Context ctx, JSONArray ops) {
        try {
            StringBuilder names = new StringBuilder();
            for (int i = 0; i < ops.length() && i < 3; i++) {
                JSONObject op = ops.optJSONObject(i);
                JSONObject f = op == null ? null : op.optJSONObject("fields");
                String title = f == null ? "" : f.optString("title", "");
                if (title.isEmpty()) continue;
                if (names.length() > 0) names.append(" · ");
                names.append(title);
            }
            String body = names.length() > 0
                ? names + " — السيرفر كان أحدث، والتعديل اللي على الفون اتحفظ ومتقدر ترجعه"
                : "تعديل اترجع لأن السيرفر كان أحدث. التعديل اللي على الفون اتحفظ ومتقدر ترجعه";
            ReminderService.post(ctx, "sync:undo", "تعديل اترجع", body, "#/habits");
        } catch (Throwable t) { Crash.note(ctx, "sync conflict notify: " + t); }
    }
}
