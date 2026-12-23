package eg.megahed.home;

import java.util.ArrayList;
import java.util.List;

/** اختيار العنوان على JVM: مفيش جهاز، ومفيش شبكة — الـprober بيتحاكى. */
public class ShellTest {
    static int n = 0, bad = 0;
    static void ok(String what, boolean cond) {
        n++;
        if (!cond) { bad++; System.out.println("FAIL " + what); } else System.out.println("ok " + what);
    }
    /** prober بيجاوب بكود لكل عنوان، ويسجّل مين اتسأل */
    static Shell.Probe probe(final int lan, final int out, final int ts, final List<String> asked) {
        return (base, timeout) -> {
            asked.add(base);
            if (base.equals(Shell.LAN)) return lan;
            if (base.equals(Shell.OUT)) return out;
            if (base.equals(Shell.TS)) return ts;
            return -1;
        };
    }
    public static void main(String[] a) {
        // ١) في البيت: الـLAN بيرد، فبيتاخد من غير ما نسأل حاجة تانية
        List<String> asked = new ArrayList<>();
        Shell.Choice c = Shell.choose("", probe(200, 200, -1, asked));
        ok("في البيت: الـLAN هو اللي بيتاخد", c.origin.equals(Shell.LAN));
        ok("وفي البيت: سؤال واحد بس، مفيش دفع مهلة على عنوان ميت", asked.size() == 1);

        // ٢) بره البيت: الـLAN ميت، الفانل بيرد — والتايلنت مابيتسألش أصلاً
        asked.clear();
        c = Shell.choose("", probe(-1, 200, 200, asked));
        ok("بره البيت: الفانل هو اللي بيتاخد", c.origin.equals(Shell.OUT));
        ok("والتايلنت (100.x) مابيتسألش خالص لو الفانل رد", !asked.contains(Shell.TS));

        // ٣) العنوان اللي نجح آخر مرة بيتجرب الأول
        asked.clear();
        c = Shell.choose(Shell.OUT, probe(200, 200, -1, asked));
        ok("اللي نجح آخر مرة هو الأول", asked.get(0).equals(Shell.OUT) && c.origin.equals(Shell.OUT));
        ok("وسؤال واحد كفاية", asked.size() == 1);

        // ٤) مفيش حاجة ردّت: الفانل، لأنه الوحيد اللي بيشتغل من أي شبكة
        c = Shell.choose("", probe(-1, -1, -1, new ArrayList<>()));
        ok("مفيش رد من حد: بنروح للفانل مش للتايلنت", c.origin.equals(Shell.OUT));

        // ٥) التايلنت آخر حل: لو هو الوحيد اللي بيرد، بيتاخد
        c = Shell.choose("", probe(-1, -1, 200, new ArrayList<>()));
        ok("التايلنت بيتاخد بس لو هو الوحيد اللي رد", c.origin.equals(Shell.TS));

        // ٦) التوكن المرفوض: القرار بيتاخد من السبب اللي السيرفر بيبعته
        ok("باسورد اتغيّر: نصك توكن جديد ونكمّل", Auth.renew("password_changed"));
        ok("جهاز اتشال: مابنصكش — وقفة", !Auth.renew("revoked"));
        ok("حساب مقفول: مابنصكش — وقفة", !Auth.renew("locked"));
        ok("سبب مش معروف: مابنصكش", !Auth.renew(""));
        ok("رسالة المقفول بتقول مقفول", Auth.message(401, "locked").contains("مقفول"));
        ok("رسالة الاتشال بتقول اتشال", Auth.message(401, "revoked").contains("اتشال"));
        ok("كود 0 رسالته مفيش نت", Auth.message(0, "").contains("نت"));

        System.out.println(bad == 0 ? ("\nكل الفحوصات نجحت (" + n + ")") : ("\nفشل " + bad + " من " + n));
        if (bad > 0) System.exit(1);
    }
}
