package eg.megahed.home;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.os.Bundle;

/** نقطة الشاشة الرئيسية: أول ما تتضاف أو تتحدّث، بنحدّد سؤال السيرفر ونرسم اللي عندنا. */
public class WidgetProvider extends AppWidgetProvider {
    // أي استثناء جوه أي من الدوال دي بيخلي اللانشر يقول «Couldn't add widget» أو يسيب مساحة فاضية.
    // بنمسك كل حاجة: الشكل اللي بيتعرض أهم من إن الكود يبان نضيف.
    private static void safe(Context ctx, int[] ids, String what, Runnable body) {
        try { body.run(); }
        catch (Throwable t) {
            Crash.note(ctx, "widget " + what + ": " + t);
            // حتى لو الرسم فشل، بنبعت شكل بسيط بدل ما اللانشر يفضل على «مش قادر يضيف»
            try { for (int id : ids) WidgetUpdate.fallback(ctx, id); } catch (Throwable ignored) { }
        }
    }

    @Override public void onUpdate(final Context ctx, final AppWidgetManager m, final int[] ids) {
        safe(ctx, ids, "update", () -> {
            WidgetUpdate.schedule(ctx);
            for (int id : ids) WidgetUpdate.render(ctx, m, id);
            WidgetUpdate.arm(ctx);
            WidgetJob.start(ctx);
        });
    }

    @Override public void onEnabled(final Context ctx) {
        safe(ctx, new int[0], "enabled", () -> { WidgetUpdate.schedule(ctx); WidgetJob.start(ctx); });
    }

    @Override public void onAppWidgetOptionsChanged(final Context ctx, final AppWidgetManager m, final int id, Bundle o) {
        safe(ctx, new int[] { id }, "resize", () -> WidgetUpdate.render(ctx, m, id));
    }

    @Override public void onReceive(Context ctx, android.content.Intent intent) {
        try { super.onReceive(ctx, intent); }
        catch (Throwable t) { Crash.note(ctx, "widget receive: " + t); }
    }
}
