package eg.megahed.home;

import android.app.job.JobInfo;
import android.content.ComponentName;
import android.content.Context;
import android.os.Build;

/** job كل ١٥ دقيقة بشبكة: نفس الرقم في مكان واحد، وبس على الإصدارات اللي بتدعمه. */
final class JobInfoCompat {
    private final JobInfo.Builder b;
    JobInfoCompat(Context ctx) {
        b = new JobInfo.Builder(PollJob.JOB, new ComponentName(ctx, PollJob.class))
            .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
            .setPersisted(true);
        if (Build.VERSION.SDK_INT >= 24) {
            b.setPeriodic(15 * 60_000L, 5 * 60_000L);   // كل ١٥ دقيقة، بسماحية ٥
        } else {
            b.setPeriodic(15 * 60_000L);
        }
    }
    JobInfo build() { return b.build(); }
}
