package eg.megahed.home;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import java.util.TimeZone;

/**
 * منبّه وصل وقته: بينزّل الإشعار بنفسه، ومابيستناش الخدمة تكون صاحية.
 * وبيعمل علامة في نفس القايمة اللي الخدمة بتستخدمها، عشان الخدمة ماتبعتش نفس التذكير تاني بعد شوية.
 */
public class AlarmReceiver extends BroadcastReceiver {
    static final String ACTION = "eg.megahed.home.ALARM";

    @Override public void onReceive(Context c, Intent i) {
        if (i == null) return;
        // منبّه الحراسة: بيشغّل الخدمة لو واقعة، وبيحجز نفسه تاني بعد ١٥ دقيقة
        if (AlarmScheduler.WATCHDOG_ACTION.equals(i.getAction())) {
            AlarmScheduler.watchdog(c);
            PollJob.startService(c);
            return;
        }
        String title = i.getStringExtra("title");
        String body = i.getStringExtra("body");
        String url = i.getStringExtra("url");
        String key = i.getStringExtra("key");
        if (title == null || title.isEmpty()) return;
        // نفس التذكير اللي الخدمة قالته قبل كده (أو المنبّه اتنادى مرتين): مايتقالش تاني.
        // العلامة هي هي اللي الخدمة بتستخدمها (key@day)، والـid من المفتاح، فالإشعار بيتستبدل.
        String day0 = key != null && key.matches(".*:\\d{4}-\\d{2}-\\d{2}$")
            ? key.substring(key.length() - 10)
            : new SimpleDateFormat("yyyy-MM-dd", Locale.US).format(new Date(i.getLongExtra("at", System.currentTimeMillis())));
        String base0 = key == null ? "" : key.replaceAll(":\\d{4}-\\d{2}-\\d{2}$", "");
        if (!base0.isEmpty() && ReminderService.alreadyShown(c, base0 + "@" + day0)) return;
        ReminderService.post(c, key, title, body == null ? "" : body, url == null ? "/" : url);
        // سجل الوصول الحقيقي: وقت الحجز ووقت الوصول. من غيره أي شكوى «وصل متأخر» بتفضل تخمين،
        // والشاشة مابتعرفش تقول الفرق بالدقيقة.
        try { ReminderService.logFire(c, key, i.getLongExtra("at", 0), System.currentTimeMillis()); }
        catch (Throwable ignored) { }
        // بعد كل منبّه بنعيد حجز القايمة (المحلية + آخر قايمة من السيرفر): الأفق بيتقدّم لوحده
        // حتى لو البرنامج ما اتفتحش ولا مرة والخدمة واقفة — ده اللي بيمنع إن التذكيرات تخلص
        // بعد يومين وتسكت للأبد.
        try { AlarmScheduler.reschedule(c); } catch (Throwable ignored) { }
        // نفس العلامة اللي الخدمة بتكتبها (key@day)، فالتذكير مابيتكررش في نفس اليوم
        try {
            String day = key != null && key.matches(".*:\\d{4}-\\d{2}-\\d{2}$")
                ? key.substring(key.length() - 10)
                : new SimpleDateFormat("yyyy-MM-dd", Locale.US).format(new Date(i.getLongExtra("at", System.currentTimeMillis())));
            String base = key == null ? "" : key.replaceAll(":\\d{4}-\\d{2}-\\d{2}$", "");
            if (!base.isEmpty()) ReminderService.markShown(c, base + "@" + day);
        } catch (Throwable ignored) { }
    }
}
