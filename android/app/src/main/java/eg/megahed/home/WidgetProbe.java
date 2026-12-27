package eg.megahed.home;

import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Context;
import android.os.Build;
import android.view.ContextThemeWrapper;
import android.view.LayoutInflater;
import android.view.View;
import android.view.ViewGroup;
import android.widget.FrameLayout;
import android.widget.RemoteViews;

import org.json.JSONArray;
import org.json.JSONObject;

/**
 * «افحص الودجت»: بيعمل اللي اللانشر بيعمله بالحرف، وبيقول النتيجة على الشاشة.
 *
 * ليه: «Couldn't add widget» رسالة اللانشر بيسيبها في لوجكات الجهاز، ومحمد مش بيكتب أوامر
 * ولا بيقرا لوجكات. فالفحص ده بيعيد نفس الخطوات جوه البرنامج:
 *   ١) يفتح كل layout بـLayoutInflater من ثيم محايد (مش ثيم البرنامج)، زي اللانشر.
 *   ٢) يبني RemoteViews ويعمل apply على حاوية، وده اللي بيحصل فعليًا في عمليّة اللانشر.
 *   ٣) يشوف مين الودجتات المضافة فعلًا ويبعتلهم تحديث حقيقي.
 * وأي استثناء بيتكتب باسمه الكامل + رسالته + أول سطر من الـstack، عشان السبب يبقى مقروء
 * من صورة الشاشة بدل ما نتخمّن.
 */
final class WidgetProbe {
    private WidgetProbe() { }

    private static final int[] LAYOUTS = {
        R.layout.widget_safe, R.layout.widget_mini,
        R.layout.widget_1x4, R.layout.widget_1x5, R.layout.widget_2x5,
    };
    private static final String[] NAMES = {
        "widget_safe", "widget_mini", "widget_1x4", "widget_1x5", "widget_2x5",
    };

    static String run(Context ctx) {
        JSONArray lines = new JSONArray();
        boolean ok = true;
        try {
            lines.put("الجهاز: " + Build.MANUFACTURER + " · أندرويد " + Build.VERSION.RELEASE + " (SDK " + Build.VERSION.SDK_INT + ")");
            // ثيم محايد من النظام: مش ثيم البرنامج — أقرب حاجة لعمليّة اللانشر
            Context neutral = new ContextThemeWrapper(ctx, android.R.style.Theme_DeviceDefault);
            for (int i = 0; i < LAYOUTS.length; i++) {
                String a = inflate(ctx, LAYOUTS[i]);
                String b = inflate(neutral, LAYOUTS[i]);
                String c = applyRv(ctx, neutral, LAYOUTS[i]);
                boolean good = a.startsWith("تمام") && b.startsWith("تمام") && c.startsWith("تمام");
                if (!good) ok = false;
                lines.put((good ? "✓ " : "✗ ") + NAMES[i]
                    + " · فتح بثيم البرنامج: " + a
                    + " · فتح بثيم محايد: " + b
                    + " · RemoteViews: " + c);
            }
            lines.put(widgets(ctx));
        } catch (Throwable t) {
            ok = false;
            lines.put("الفحص نفسه وقع: " + name(t));
        }
        try {
            JSONObject out = new JSONObject();
            out.put("ok", ok);
            out.put("lines", lines);
            return out.toString();
        } catch (Throwable t) {
            return "{\"ok\":false,\"lines\":[\"النتيجة مش قادرة تتكتب\"]}";
        }
    }

    /** فتح الـlayout زي اللانشر: من غير attach، وبحاوية أب عادية */
    private static String inflate(Context c, int layout) {
        try {
            LayoutInflater li = LayoutInflater.from(c);
            ViewGroup root = new FrameLayout(c);
            View v = li.inflate(layout, root, false);
            if (v == null) return "وقع: الـinflater رجّع null";
            String kids = v instanceof ViewGroup ? " · " + ((ViewGroup) v).getChildCount() + " عنصر جواه" : "";
            return "تمام (" + v.getClass().getName() + kids + ")";
        } catch (Throwable t) {
            return "وقع: " + name(t);
        }
    }

    /** RemoteViews.apply: ده اللي بيحصل جوه عمليّة اللانشر لما الودجت يتضاف */
    private static String applyRv(Context ctx, Context neutral, int layout) {
        try {
            RemoteViews rv = new RemoteViews(ctx.getPackageName(), layout);
            View v = rv.apply(neutral, new FrameLayout(neutral));
            return "تمام (" + (v == null ? "null" : v.getClass().getName()) + ")";
        } catch (Throwable t) {
            return "وقع: " + name(t);
        }
    }

    /** الودجتات المضافة فعلًا على الشاشة الرئيسية، وتحديث حقيقي لكل واحد */
    private static String widgets(Context ctx) {
        try {
            AppWidgetManager m = AppWidgetManager.getInstance(ctx);
            ComponentName[] comps = {
                new ComponentName(ctx, WidgetProvider.class),
                new ComponentName(ctx, Widget1x5.class),
                new ComponentName(ctx, Widget2x5.class),
                new ComponentName(ctx, WidgetMini.class),
            };
            String[] names = { "البيت", "البيت ١×٥", "البيت ٢×٥", "البيت بسيط" };
            int[] layouts = { R.layout.widget_safe, R.layout.widget_safe, R.layout.widget_safe, R.layout.widget_mini };
            StringBuilder b = new StringBuilder("المضاف على الشاشة:");
            int total = 0;
            for (int i = 0; i < comps.length; i++) {
                int[] ids = m.getAppWidgetIds(comps[i]);
                total += ids.length;
                b.append(" ").append(names[i]).append("=").append(ids.length);
                for (int id : ids) {
                    try {
                        RemoteViews rv = new RemoteViews(ctx.getPackageName(), layouts[i]);
                        m.updateAppWidget(id, rv);
                    } catch (Throwable t) {
                        b.append(" (تحديث #").append(id).append(" وقع: ").append(name(t)).append(")");
                    }
                }
            }
            if (total == 0) b.append(" · مفيش ودجت مضاف دلوقتي");
            return b.toString();
        } catch (Throwable t) {
            return "قراءة الودجتات المضافة وقعت: " + name(t);
        }
    }

    /** اسم الاستثناء كامل: النوع + الرسالة + مكان أول سطر + السبب */
    private static String name(Throwable t) {
        StringBuilder b = new StringBuilder(t.getClass().getName());
        if (t.getMessage() != null) b.append(": ").append(t.getMessage());
        StackTraceElement[] st = t.getStackTrace();
        if (st != null && st.length > 0) b.append(" @ ").append(st[0].toString());
        Throwable c = t.getCause();
        if (c != null && c != t) {
            b.append(" ← ").append(c.getClass().getName());
            if (c.getMessage() != null) b.append(": ").append(c.getMessage());
        }
        return b.toString();
    }
}
