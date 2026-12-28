package eg.megahed.home;

/**
 * حساب العدّاد اللي في الودجت: كام فاضل للأذان، وإيه الأساس اللي Chronometer بيمشي منه.
 * الـChronometer بيعدّ بـSystemClock.elapsedRealtime (ثواني من آخر تشغيل للجهاز)، فلو ادّيناله
 * وقت الحائط (epoch) بيطلع رقم مستحيل. القاعدة هنا: الأساس = elapsedRealtime + الفاضل.
 */
public final class Countdown {
    private Countdown() { }

    /** الفاضل بالميلي ثانية، ومابينزلش تحت الصفر بعد الأذان. */
    public static long remainingMs(long nextMs, long nowMs) {
        return Math.max(0L, nextMs - nowMs);
    }

    /** أساس الـChronometer: نفس ساعة elapsedRealtime + الفاضل. */
    public static long chronometerBase(long nextMs, long nowMs, long elapsedRealtimeMs) {
        return elapsedRealtimeMs + remainingMs(nextMs, nowMs);
    }

    /** نص العدّاد زي ما بيظهر: ساعات:دقايق:ثواني. */
    public static String text(long remainingMs) {
        long s = Math.max(0L, remainingMs) / 1000L;
        return String.format(java.util.Locale.US, "%d:%02d:%02d", s / 3600L, (s % 3600L) / 60L, s % 60L);
    }
}
