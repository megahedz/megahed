package eg.megahed.home;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInstaller;
import android.util.Log;

/**
 * نتيجة التسطيب: أندرويد بيبعت الحالة هنا بعد ما المستخدم يوافق على شاشة التسطيب.
 * النجاح معناه إن العملية هتتقفل وتفتح بالنسخة الجديدة، والفشل بيتسجّل عشان شاشة الحساب تقوله.
 */
public class InstallReceiver extends BroadcastReceiver {
    static final String ACTION = "eg.megahed.home.INSTALL_STATUS";

    @Override public void onReceive(Context c, Intent i) {
        int status = i == null ? PackageInstaller.STATUS_FAILURE : i.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
        // أندرويد ١٢+: التسطيب ممكن يحتاج تأكيد من المستخدم. لازم نفتح شاشة التأكيد دي
        // (EXTRA_INTENT) وإلا التسطيب بيقف ساكت والناس بتقول «مفيش حاجة حصلت».
        if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
            Intent ask = (Intent) (i == null ? null : i.getParcelableExtra(Intent.EXTRA_INTENT));
            if (ask != null) {
                ask.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                try { c.startActivity(ask); } catch (Throwable t) { Log.w("mh-update", "ask failed: " + t); }
            }
            Prefs.of(c).edit().putString("update_result", "asking").apply();
            return;
        }
        String msg = i == null ? "" : i.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE);
        String out = status == PackageInstaller.STATUS_SUCCESS ? "ok" : ("fail " + status + (msg == null || msg.isEmpty() ? "" : ": " + msg));
        Prefs.of(c).edit().putString("update_result", out).apply();
        Log.i("mh-update", out);
    }
}
