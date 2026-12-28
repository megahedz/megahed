package eg.megahed.home;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Person;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.media.AudioAttributes;
import android.media.AudioManager;
import android.media.MediaPlayer;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.VibrationEffect;
import android.os.Vibrator;

/**
 * الرنة (buzz): «دوسي على الزرار يرن تليفون التاني» — رنة مكالمة، مش إشعار.
 *
 * إزاي بتشتغل: الخدمة اللي شغالة على طول (ReminderService) بتسأل السيرفر «فيه رنة مستنية؟».
 * لما تلاقي واحدة، هنا بنعمل قناة صوت لوحدها على مسار المنبّه (STREAM_ALARM)، بنرفع صوت
 * المنبّه لأقصى حاجة، وبنشغّل نغمة المنبّه بتلف لحد ما:
 *   • الشات يتفتح على التليفون ده (الويب بيبعت /api/buzz/ack)، أو
 *   • هو يدوس «إيقاف» في الإشعار، أو
 *   • تعدّي ٦٠ ثانية — بعدها الصوت يقف أكيد والإشعار يفضل. مفيش صوت بيفضل شغال بعد كده.
 *
 * Do Not Disturb: لو التطبيق عنده صلاحية «الوصول لعدم الإزعاج» (بيدّيها صاحب التليفون بنفسه
 * من الإعدادات) بنخلي القناة تخترق الوضع الصامت. من غير الصلاحية أندرويد مش بيسمح، والقناة
 * بتفضل عالية عادي — يعني الصوت بيطلع إلا لو الجهاز في وضع صامت تمامًا.
 */
final class Buzz {
    static final String CHANNEL = "mh-buzz";
    static final int NOTIF_ID = 4713;
    static final long MAX_RING_MS = 60_000L;   // أقصى مدة رنة واحدة: الصوت بيقف بعدها مهما حصل
    static final String ACTION_STOP = "eg.megahed.home.BUZZ_STOP";
    private static final String PREF_LAST = "buzz_last_id";   // آخر رنة اتعملت، عشان ماترنش مرتين
    private static final String PREF_VOL = "buzz_vol";        // صوت المنبّه اللي كان قبل الرنة

    private static MediaPlayer player;
    private static Vibrator vib;
    private static Handler main;
    private static Runnable stopper;
    private static int ringingId = 0;
    private static long ringStart = 0;          // بداية الرنة: عدّاد الوقت بيبدأ منها
    private static String ringFrom = "";        // اسم اللي رن، للشريط اللي بيفضل بعد ما الصوت يقف

    private Buzz() {}

    static boolean ringing() { return ringingId > 0; }
    static int ringingId() { return ringingId; }

    /** عملت رنة لنفس الرقم خلاص؟ (بعد ما التليفون يرن مرة، مش بنعيدها لنفس الرنة) */
    static boolean alreadyRang(Context ctx, int id) {
        return Prefs.of(ctx).getInt(PREF_LAST, 0) >= id && id > 0;
    }

    /**
     * ابدأ الرنة. بيرجع false لو مفيش نغمة منبّه على الجهاز أصلًا (ساعتها بنعمل إشعار عالي
     * بالصوت الافتراضي، وهو أقل حاجة ممكنة — والحالة دي بتتقال على شاشة التنبيهات).
     */
    static boolean start(Context ctx, int id, String from) {
        if (id <= 0) return false;
        if (ringingId == id) return true;                 // نفس الرنة شغالة
        stop(ctx, false);                                  // رنة قديمة تقف الأول
        ringingId = id;
        ringStart = System.currentTimeMillis();
        ringFrom = from == null ? "" : from;
        Prefs.of(ctx).edit().putInt(PREF_LAST, id).apply();
        channel(ctx);
        AudioManager am = (AudioManager) ctx.getSystemService(Context.AUDIO_SERVICE);
        boolean loud = false;
        try {
            if (am != null) {
                int max = am.getStreamMaxVolume(AudioManager.STREAM_ALARM);
                Prefs.of(ctx).edit().putInt(PREF_VOL, am.getStreamVolume(AudioManager.STREAM_ALARM)).apply();
                am.setStreamVolume(AudioManager.STREAM_ALARM, max, 0);
                Uri uri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM);
                if (uri == null) uri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE);
                if (uri != null) {
                    player = new MediaPlayer();
                    player.setAudioAttributes(new AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_ALARM)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build());
                    player.setDataSource(ctx, uri);
                    player.setLooping(true);
                    player.prepare();
                    player.start();
                    loud = true;
                }
            }
        } catch (Throwable t) { Crash.note(ctx, "buzz ring: " + t); loud = false; }
        try {
            vib = (Vibrator) ctx.getSystemService(Context.VIBRATOR_SERVICE);
            if (vib != null) {
                long[] pattern = { 0, 700, 500, 700, 500 };
                if (Build.VERSION.SDK_INT >= 26) vib.vibrate(VibrationEffect.createWaveform(pattern, 0));
                else vib.vibrate(pattern, 0);
            }
        } catch (Throwable t) { Crash.note(ctx, "buzz vib: " + t); }
        notifyRing(ctx, from, loud);
        // الصوت بيقف بعد ٦٠ ثانية مهما حصل: مفيش صوت بيفضل شغال لو محدش لمس التليفون
        if (main == null) main = new Handler(Looper.getMainLooper());
        if (stopper != null) main.removeCallbacks(stopper);
        stopper = () -> { if (ringingId == id) { missed(ctx); } };
        main.postDelayed(stopper, MAX_RING_MS);
        return loud;
    }

    /** رنة قديمة (عدّت ١٥ دقيقة): إشعار بالسطر، من غير صوت ومن غير شكل مكالمة */
    static void quiet(Context ctx, int id, String from) {
        if (id <= 0 || alreadyRang(ctx, id)) return;
        Prefs.of(ctx).edit().putInt(PREF_LAST, id).apply();
        ringFrom = from == null ? "" : from;
        channel(ctx);
        missed(ctx);
    }

    /** وقّف الرنة والصوت، وامسح الإشعار. ack=true يعني ابعت للسيرفر إنها اتقفلت. */
    static void stop(Context ctx, boolean ack) {
        int id = ringingId;
        ringingId = 0;
        silent(ctx);
        if (ack && id > 0) ReminderService.ackBuzz(ctx, id);
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null) { nm.cancel(NOTIF_ID); nm.cancel(NOTIF_ID + 1); }
    }

    /** وقّف الصوت والاهتزاز بس، وسيب الإشعار على الشاشة */
    static void silent(Context ctx) {
        try { if (player != null) { if (player.isPlaying()) player.stop(); player.release(); } } catch (Throwable ignored) { }
        player = null;
        try { if (vib != null) vib.cancel(); } catch (Throwable ignored) { }
        vib = null;
        try {
            AudioManager am = (AudioManager) ctx.getSystemService(Context.AUDIO_SERVICE);
            int back = Prefs.of(ctx).getInt(PREF_VOL, -1);
            if (am != null && back >= 0) am.setStreamVolume(AudioManager.STREAM_ALARM, back, 0);
        } catch (Throwable ignored) { }
    }

    private static void channel(Context ctx) {
        if (Build.VERSION.SDK_INT < 26) return;
        try {
            NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return;
            NotificationChannel ch = nm.getNotificationChannel(CHANNEL);
            if (ch == null) {
                ch = new NotificationChannel(CHANNEL, ctx.getString(R.string.buzz_channel), NotificationManager.IMPORTANCE_HIGH);
                ch.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
                ch.enableVibration(true);
                ch.setVibrationPattern(new long[] { 0, 700, 500, 700, 500 });
                // الصوت بيتشغّل من عندنا على مسار المنبّه، فالقناة نفسها ساكتة: صوتين مع بعض
                // بيبقوا إزعاج مش رنة
                ch.setSound(null, null);
                // بيشتغل فعليًا لو الجهاز مدّي صلاحية عدم الإزعاج
                try { ch.setBypassDnd(true); } catch (Throwable ignored) { }
                nm.createNotificationChannel(ch);
            }
        } catch (Throwable t) { Crash.note(ctx, "buzz channel: " + t); }
    }

    private static void notifyRing(Context ctx, String from, boolean loud) {
        try {
            NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return;
            Notification.Builder b = (Build.VERSION.SDK_INT >= 26) ? new Notification.Builder(ctx, CHANNEL) : new Notification.Builder(ctx);
            Intent open = new Intent(ctx, MainActivity.class);
            open.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
            open.putExtra("url", "#/chat");
            int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
            PendingIntent pi = PendingIntent.getActivity(ctx, NOTIF_ID, open, flags);
            Intent stopI = new Intent(ctx, Stop.class);
            stopI.setAction(ACTION_STOP);
            PendingIntent stopPi = PendingIntent.getBroadcast(ctx, NOTIF_ID, stopI, flags);
            String who = from == null || from.isEmpty() ? ctx.getString(R.string.buzz_who) : from;
            b.setContentTitle(ctx.getString(R.string.buzz_title, who))
                .setContentText(loud ? ctx.getString(R.string.buzz_body) : ctx.getString(R.string.buzz_quiet))
                .setSmallIcon(R.drawable.ic_stat_reminder).setColor(ReminderService.ACCENT)
                .setOngoing(true).setAutoCancel(false).setShowWhen(true)
                .setCategory(Notification.CATEGORY_CALL)
                .setVisibility(Notification.VISIBILITY_PUBLIC)
                .setContentIntent(pi);
            if (Build.VERSION.SDK_INT >= 31) {
                // نفس شكل المكالمة الشغالة اللي شافه على سامسونج: اسم اللي رن، وعدّاد الوقت اللي
                // فات، وزرار «إسكات» (نفس زرار إنهاء المكالمة) جنبه زرار «فتح الشات».
                // النظام بيرسمه على شاشة القفل وفي الـshade بنفس الشكل، ومابيتشالش بالسحب.
                Person person = new Person.Builder().setName(who).setImportant(true).build();
                b.setStyle(Notification.CallStyle.forOngoingCall(person, stopPi));
                b.addAction(new Notification.Action.Builder(null, ctx.getString(R.string.buzz_open), pi).build());
                b.setWhen(ringStart > 0 ? ringStart : System.currentTimeMillis()).setUsesChronometer(true);
            } else {
                // أندرويد أقدم من ١٢: مفيش CallStyle، فأقصى حاجة إشعار عالي بزرارين
                b.addAction(new Notification.Action.Builder(null, ctx.getString(R.string.buzz_stop), stopPi).build());
                b.addAction(new Notification.Action.Builder(null, ctx.getString(R.string.buzz_open), pi).build());
            }
            if (Build.VERSION.SDK_INT >= 29) b.setFullScreenIntent(pi, true);
            if (Build.VERSION.SDK_INT >= 26) b.setChannelId(CHANNEL);
            else b.setPriority(Notification.PRIORITY_MAX).setDefaults(Notification.DEFAULT_ALL);
            nm.notify(NOTIF_ID, b.build());
        } catch (Throwable t) { Crash.note(ctx, "buzz notify: " + t); }
    }

    /**
     * عدّت الستين ثانية: الصوت والاهتزاز بيقفوا، وشكل المكالمة بيتشال ويتحوّل لإشعار عادي
     * (مش شريط مكالمة شغالة — مفيش حد بيرن خلاص). الشريط ده بيتشال بالسحب أو بفتح الشات.
     */
    static void missed(Context ctx) {
        ringingId = 0;
        silent(ctx);
        try {
            NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return;
            nm.cancel(NOTIF_ID);
            String who = ringFrom.isEmpty() ? ctx.getString(R.string.buzz_who) : ringFrom;
            Intent open = new Intent(ctx, MainActivity.class);
            open.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
            open.putExtra("url", "#/chat");
            int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
            PendingIntent pi = PendingIntent.getActivity(ctx, NOTIF_ID + 1, open, flags);
            Notification.Builder b = (Build.VERSION.SDK_INT >= 26) ? new Notification.Builder(ctx, CHANNEL) : new Notification.Builder(ctx);
            b.setContentTitle(ctx.getString(R.string.buzz_title, who)).setContentText(ctx.getString(R.string.buzz_missed))
                .setSmallIcon(R.drawable.ic_stat_reminder).setColor(ReminderService.ACCENT)
                .setOngoing(false).setAutoCancel(true).setShowWhen(false)
                .setCategory(Notification.CATEGORY_MESSAGE)
                .setVisibility(Notification.VISIBILITY_PUBLIC)
                .setContentIntent(pi);
            if (Build.VERSION.SDK_INT >= 26) b.setChannelId(CHANNEL);
            else b.setPriority(Notification.PRIORITY_HIGH);
            nm.notify(NOTIF_ID + 1, b.build());
        } catch (Throwable t) { Crash.note(ctx, "buzz missed: " + t); }
    }

    /** زرار «إيقاف» في الإشعار: بيوقف الصوت، ويقفل الرنة على السيرفر كمان */
    public static class Stop extends BroadcastReceiver {
        @Override public void onReceive(Context c, Intent i) {
            try { stop(c, true); } catch (Throwable t) { Crash.note(c, "buzz stop: " + t); }
        }
    }
}
