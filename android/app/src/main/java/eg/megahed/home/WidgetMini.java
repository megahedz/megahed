package eg.megahed.home;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.widget.RemoteViews;

import org.json.JSONArray;
import org.json.JSONObject;

/**
 * خطة ب: أبسط ودجت ممكن — TextView واحد بيعرض الصلاة الجاية ووقتها.
 *
 * الغرض منه التشخيص مش الجمال: لو ده اشتغل على الشاشة الرئيسية والأول لأ،
 * يبقى المشكلة في شكل الـlayout الكبير مش في تسجيل الويدجت نفسه.
 */
public class WidgetMini extends AppWidgetProvider {

    @Override public void onUpdate(Context ctx, AppWidgetManager m, int[] ids) {
        for (int id : ids) {
            try {
                RemoteViews v = new RemoteViews(ctx.getPackageName(), R.layout.widget_mini);
                v.setTextViewText(R.id.w_mini, text(ctx));
                m.updateAppWidget(id, v);
            } catch (Throwable t) {
                // حتى لو الرسم وقع، بنقول للمستخدم حاجة بدل مساحة فاضية
                try {
                    Crash.note(ctx, "widget mini: " + t);
                    RemoteViews v = new RemoteViews(ctx.getPackageName(), R.layout.widget_mini);
                    v.setTextViewText(R.id.w_mini, ctx.getString(R.string.widget_dash));
                    m.updateAppWidget(id, v);
                } catch (Throwable ignored) { }
            }
        }
        try { WidgetUpdate.schedule(ctx); WidgetJob.start(ctx); } catch (Throwable ignored) { }
    }

    /** الصلاة الجاية من المخزّن على الجهاز: «العشاء ٧:١٢». مفيش تخزين = شرطة. */
    static String text(Context ctx) {
        try {
            JSONArray ps = WidgetUpdate.prayers(ctx);
            long now = System.currentTimeMillis();
            JSONObject pick = null;
            for (int i = 0; i < ps.length(); i++) {
                JSONObject p = ps.optJSONObject(i);
                if (p != null && p.optLong("at_ms", 0) > now) { pick = p; break; }
            }
            if (pick == null) pick = ps.optJSONObject(0);
            if (pick != null) {
                String nm = pick.optString("name", ""), lb = pick.optString("label", "");
                if (!nm.isEmpty()) return (nm + " " + lb).trim();
            }
        } catch (Throwable ignored) { }
        return ctx.getString(R.string.widget_dash);
    }
}
