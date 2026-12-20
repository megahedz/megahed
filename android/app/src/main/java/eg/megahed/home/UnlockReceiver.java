package eg.megahed.home;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** فتح الشاشة: بنسأل السيرفر بدري بدل ما نستنى النص ساعة، عشان الويدجت يبقى محدّث أول ما يبص. */
public class UnlockReceiver extends BroadcastReceiver {
    @Override public void onReceive(Context ctx, Intent intent) {
        if (intent == null || !Intent.ACTION_USER_PRESENT.equals(intent.getAction())) return;
        if (Prefs.of(ctx).getString("token", "").isEmpty()) return;
        WidgetJob.start(ctx);
    }
}
