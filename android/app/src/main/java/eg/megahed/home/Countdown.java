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

    /** ترتيب أول صلاة لسه جاية من قايمة أوقات (بالميلي ثانية). -1 معناها كلهم فاتوا. */
    public static int nextIndex(long[] atMs, long nowMs) {
        if (atMs == null) return -1;
        for (int i = 0; i < atMs.length; i++) {
            if (atMs[i] > nowMs) return i;
        }
        return -1;
    }

    /** وقت الصلاة الجاية: أول واحد لسه جاي، ولو كلهم فاتوا ففجر بكرة (أول القايمة + ٢٤ ساعة). */
    public static long nextMs(long[] atMs, long nowMs) {
        int i = nextIndex(atMs, nowMs);
        if (i >= 0) return atMs[i];
        return atMs != null && atMs.length > 0 ? atMs[0] + 86400_000L : 0L;
    }

    /**
     * نص العدّاد اللي بيظهر على الشاشة: ساعات:دقايق من غير أي إشارة سالبة.
     * الفاضل بيتقرّب لفوق (٩ دقايق و٥٩ ثانية = 0:10) عشان مايقولش 0:09 والوقت فاضل فيه دقيقة.
     */
    public static String label(long remainingMs) {
        long mins = (Math.max(0L, remainingMs) + 59_999L) / 60_000L;
        return String.format(java.util.Locale.US, "%d:%02d", mins / 60L, mins % 60L);
    }

    /** نص العدّاد بالثواني (للاختبارات والتشخيص). */
    public static String text(long remainingMs) {
        long s = Math.max(0L, remainingMs) / 1000L;
        return String.format(java.util.Locale.US, "%d:%02d:%02d", s / 3600L, (s % 3600L) / 60L, s % 60L);
    }
}
