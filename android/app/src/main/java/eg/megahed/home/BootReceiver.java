package eg.megahed.home;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.Build;

/**
 * التذكيرات بترجع لوحدها بعد الإقلاع، وبعد تحديث التطبيق (التحديث بيقتل العملية)، وبعد أي تغيير في
 * ساعة الموبايل أو التوقيت — كل الحالات دي بتلغي المنبّهات المحجوزة، فلازم تتحجز تاني.
 */
public class BootReceiver extends BroadcastReceiver {
    private static final String[] ACTIONS = {
        Intent.ACTION_BOOT_COMPLETED, Intent.ACTION_MY_PACKAGE_REPLACED,
        Intent.ACTION_TIME_CHANGED, Intent.ACTION_TIMEZONE_CHANGED,
    };

    @Override public void onReceive(Context c, Intent intent) {
        String a = intent == null ? null : intent.getAction();
        boolean ours = false;
        for (String x : ACTIONS) if (x.equals(a)) ours = true;
        if (!ours) return;
        if (Prefs.of(c).getString("token", "").isEmpty()) return;
        AlarmScheduler.reschedule(c);
        // الحراسة والجوب بيتحجوزوا في كل الأحوال: لو أندرويد رفض تشغيل الخدمة دلوقتي،
        // دول هما الطريق البديل اللي بيرجّعها من غير ما التطبيق يقع.
        AlarmScheduler.watchdog(c);
        PollJob.schedule(c);
        // B4: startForegroundService من الـreceiver ممكن يترمي (ForegroundServiceStartNotAllowedException
        // على أندرويد ١٢+). قبل كده كان بيوقع البرنامج عند الإقلاع؛ دلوقتي بنمسكه وبنسجّل بديل.
        try {
            Intent s = new Intent(c, ReminderService.class);
            if (Build.VERSION.SDK_INT >= 26) c.startForegroundService(s); else c.startService(s);
        } catch (Throwable t) {
            Crash.note(c, "boot: خدمة التذكيرات اترفضت (" + t + ") — المنبّه والجوب هما البديل");
        }
    }
}
