package eg.megahed.home;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.os.Bundle;

/** نقطة الشاشة الرئيسية: أول ما تتضاف أو تتحدّث، بنحدّد سؤال السيرفر ونرسم اللي عندنا. */
public class WidgetProvider extends AppWidgetProvider {
    @Override public void onUpdate(Context ctx, AppWidgetManager m, int[] ids) {
        WidgetUpdate.schedule(ctx);
        for (int id : ids) WidgetUpdate.render(ctx, m, id);
        WidgetUpdate.arm(ctx);
        WidgetJob.start(ctx);
    }

    @Override public void onAppWidgetOptionsChanged(Context ctx, AppWidgetManager m, int id, Bundle o) {
        WidgetUpdate.render(ctx, m, id);
    }
}
