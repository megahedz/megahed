package eg.megahed.home;

import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.os.Build;

/**
 * B3: جوب شبكة كل ١٥ دقيقة. منبّه الحراسة ممكن أندرويد يأجّله في Doze؛ الجوب ده بيفضل
 * محجوز عند النظام وبيرجّع الخدمة تشتغل أول ما تبقى فيه شبكة. الاتنين بيعملوا نفس الحاجة:
 * يشغّلوا ReminderService اللي بيسأل السيرفر وينزّل الإشعارات من نفس المسار.
 */
public class PollJob extends JobService {
    static final int JOB = 4100;

    static void schedule(Context ctx) {
        try {
            JobScheduler js = (JobScheduler) ctx.getSystemService(Context.JOB_SCHEDULER_SERVICE);
            if (js == null) return;
            if (js.getPendingJob(JOB) != null) return;      // محجوز خلاص
            JobInfoCompat b = new JobInfoCompat(ctx);
            js.schedule(b.build());
        } catch (Throwable t) { Crash.note(ctx, "poll job schedule: " + t); }
    }

    /** شغّل الخدمة دلوقتي من غير ما ترمي: الـreceiver والـjob مش مسموح لهم دايماً. */
    static void startService(Context c) {
        try {
            Intent s = new Intent(c, ReminderService.class);
            if (Build.VERSION.SDK_INT >= 26) c.startForegroundService(s); else c.startService(s);
        } catch (Throwable t) { Crash.note(c, "poll job: خدمة التذكيرات اترفضت (" + t + ")"); }
    }

    @Override public boolean onStartJob(JobParameters params) {
        // اللفة نفسها هنا كمان، مش بس تشغيل الخدمة: أندرويد ١٤ بيوقف خدمة dataSync بعد ٦ ساعات
        // في اليوم، والجوب بيفضل محجوز. من غير السطر ده، المواعيد والورد والفواتير (اللي بتيجي من
        // قايمة السيرفر بأفق ٢٤ ساعة) كانت بتقف تتجدد لوحدها لما الخدمة تموت.
        final android.content.Context app = getApplicationContext();
        new Thread(() -> {
            try { ReminderService.poll(app); } catch (Throwable t) { Crash.note(app, "poll job: " + t); }
            finally { jobFinished(params, false); }
        }).start();
        startService(app);
        return true;
    }

    @Override public boolean onStopJob(JobParameters params) { return true; }
}
