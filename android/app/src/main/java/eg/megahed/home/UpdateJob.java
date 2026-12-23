package eg.megahed.home;

import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;
import android.os.Build;

/**
 * A2: فحص تحديث أوتوماتيك كل ٦ ساعات، في الخلفية. قبل كده الفحص كان بيحصل بس لما هو
 * يفتح شاشة الحساب ويضغط — يعني لو مافتحهاش، التحديث مابيوصلش أبدًا.
 */
public class UpdateJob extends JobService {
    static final int JOB = 4200;

    static void schedule(Context ctx) {
        try {
            JobScheduler js = (JobScheduler) ctx.getSystemService(Context.JOB_SCHEDULER_SERVICE);
            if (js == null || js.getPendingJob(JOB) != null) return;
            JobInfo.Builder b = new JobInfo.Builder(JOB, new ComponentName(ctx, UpdateJob.class))
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                .setPersisted(true);
            if (Build.VERSION.SDK_INT >= 24) b.setPeriodic(6 * 3600_000L, 30 * 60_000L);
            else b.setPeriodic(6 * 3600_000L);
            js.schedule(b.build());
        } catch (Throwable t) { Crash.note(ctx, "update job schedule: " + t); }
    }

    @Override public boolean onStartJob(JobParameters params) {
        final Context ctx = getApplicationContext();
        new Thread(() -> {
            try { Updater.check(ctx); } catch (Throwable t) { Crash.note(ctx, "update check: " + t); }
            jobFinished(params, false);
        }).start();
        return true;
    }

    @Override public boolean onStopJob(JobParameters params) { return false; }
}
