package eg.megahed.home;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/**
 * وقت صلاة دخل: الشاشة الرئيسية بتترسم تاني فورًا (الصلاة الجاية تتغيّر والعداد يبدأ من جديد)،
 * والمنبّه اللي بعده بيتحجز. من غير الكلام ده الشاشة كانت هتفضل على صلاة فاتت لحد الـjob الجاي.
 */
public class WidgetTick extends BroadcastReceiver {
    static final String ACTION = "eg.megahed.home.WIDGET_TICK";
    /** دقيقة عدّت والشاشة شغالة: نعيد رسم العدّاد (ساعات:دقايق) */
    static final String ACTION_MINUTE = "eg.megahed.home.WIDGET_MINUTE";

    @Override public void onReceive(Context c, Intent i) {
        if (c == null) return;
        WidgetUpdate.updateAll(c);
        WidgetUpdate.arm(c);
    }
}
