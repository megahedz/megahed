package eg.megahed.home;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/**
 * الشاشة ولّعت أو المستخدم فتح القفل: الودجت بيترسم تاني في اللحظة.
 *
 * العدّاد نص بيتحدّث كل دقيقة، وده مربوط بإن الشاشة شغالة — فاللحظة اللي الشاشة تولّع فيها
 * لازم الرسمة تتجدّد، وإلا الصلاة الجاية والعدّاد يفضلوا على حالهم من آخر مرة الشاشة كانت شغالة.
 */
public class WidgetScreenOn extends BroadcastReceiver {
    @Override public void onReceive(Context c, Intent i) {
        if (c == null) return;
        try { WidgetUpdate.updateAll(c); } catch (Throwable ignored) { }
    }
}
