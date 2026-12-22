package eg.megahed.home;

import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/**
 * The two addresses of the same app, and the way the shell picks between them the way a browser
 * would: try the home network first, and only fall back to the Tailscale address when the home one
 * does not answer. Nothing here knows about screens; it only decides which origin to open.
 */
final class Shell {
    // the app on his own server: plain http on the home network, https through Tailscale outside it
    static final String LAN = "http://192.168.100.8:8090";
    static final String OUT = "https://megahed.tail6c6fc1.ts.net:8443";
    // the Tailscale address of the same server: it answers wherever the phone is, at home or outside,
    // as long as Tailscale is running. It goes first because the funnel name needs MagicDNS to resolve,
    // and a name that does not resolve is the failure we actually hit.
    static final String TS = "http://100.126.253.34:8090";
    /** كل عناوين البرنامج بالترتيب اللي بيتجربوا بيه: شبكة البيت، بعدين تيلسكيل، وبعدين الفانل العام.
     *  الترتيب ده مقصود: على شبكة البيت الـLAN أسرع وأرخص، وبره البيت تيلسكيل لو شغال، والفانل آخر
     *  حل عشان يشتغل حتى لو تطبيق تيلسكيل مقفول على الموبايل. */
    // تيلسكيل آخر واحد: عنوان 100.x مابيردش خالص من جهاز مش على التايلنت، فكل تنقل كان بيدفع
    // مهلة كاملة على عنوان ميت قبل ما يروح للفانل. الفانل بيشتغل من أي شبكة، فمكانه قبل التايلنت.
    static final String[] ORDER = { LAN, OUT, TS };
    /** مهلة كل محاولة: قصيرة عشان الشاشة ما تقفش، والفانل أطول شوية لأنه على النت */
    static final int[] TIMEOUTS = { 900, 2500, 1200 };

    private Shell() {}

    /** the HTTP code the app answered with, or -1 when nothing answered; for the diagnostics screen */
    static int code(String base, int timeoutMs) {
        HttpURLConnection c = null;
        try {
            c = (HttpURLConnection) new URL(base + "/api/status").openConnection();
            c.setConnectTimeout(timeoutMs); c.setReadTimeout(timeoutMs);
            return c.getResponseCode();
        } catch (Exception e) {
            return -1;
        } finally {
            if (c != null) c.disconnect();
        }
    }

    /** true when the home address answered with a real page, i.e. the phone is on the home network. */
    static boolean reachable(String base, int timeoutMs) {
        HttpURLConnection c = null;
        try {
            c = (HttpURLConnection) new URL(base + "/api/status").openConnection();
            c.setConnectTimeout(timeoutMs);
            c.setReadTimeout(timeoutMs);
            c.setInstanceFollowRedirects(false);
            c.setRequestProperty("Accept", "application/json");
            int code = c.getResponseCode();
            if (code != 200) return false;
            try (InputStream in = c.getInputStream()) {
                byte[] buf = new byte[256];
                int n = in.read(buf);
                if (n <= 0) return false;
                // the app answers with JSON that carries needs_setup; anything else is not our server
                String body = new String(buf, 0, n, "UTF-8");
                return body.contains("needs_setup") || body.contains("ok");
            }
        } catch (Exception e) {
            return false;
        } finally {
            if (c != null) c.disconnect();
        }
    }

    /** the address to use, and what each of the two answered, so the shell can say it on screen */
    static final class Choice {
        final String origin; final int[] codes;
        Choice(String origin, int[] codes) { this.origin = origin; this.codes = codes; }
        /** «العنوان=الكود» لكل عنوان، للعرض في شاشة الإعدادات */
        String codesText() {
            StringBuilder b = new StringBuilder();
            for (int i = 0; i < ORDER.length; i++) {
                if (b.length() > 0) b.append(" · ");
                b.append(ORDER[i]).append('=').append(codes[i]);
            }
            return b.toString();
        }
        public String toString() {
            StringBuilder b = new StringBuilder(origin);
            for (int i = 0; i < ORDER.length; i++) b.append(" | ").append(ORDER[i]).append('=').append(codes[i]);
            return b.toString();
        }
    }

    /**
     * One probe each, then one decision, made from those numbers only: at home the LAN answers, so
     * the LAN is used. The address that worked last time wins a tie, because the session belongs to
     * that origin. Nothing here touches a view, so it is safe on any thread.
     */
    /** اللي بيقيس: بيتحوّل لدالة عادية في الاختبار، وبيبقى HTTP في التطبيق */
    interface Probe { int code(String base, int timeoutMs); }

    static Choice choose(String remembered) { return choose(remembered, Shell::code); }

    static Choice choose(String remembered, Probe probe) {
        int[] codes = new int[ORDER.length];
        for (int i = 0; i < codes.length; i++) codes[i] = -1;
        // ١) اللي نجح آخر مرة الأول: جهاز بيستخدم عنوان واحد معظم الوقت، فمفيش داعي نسأل التانيين
        if (remembered != null && !remembered.isEmpty()) {
            for (int i = 0; i < ORDER.length; i++) {
                if (!ORDER[i].equals(remembered)) continue;
                codes[i] = probe.code(ORDER[i], TIMEOUTS[i]);
                if (codes[i] != -1) return new Choice(ORDER[i], codes);
                break;
            }
        }
        String origin = null;
        // ٢) وبعدها أول عنوان بيرد بالترتيب: LAN، الفانل، والتايلنت آخر واحد
        for (int i = 0; i < ORDER.length; i++) {
            if (codes[i] != -1) continue;   // already tried above
            codes[i] = probe.code(ORDER[i], TIMEOUTS[i]);
            if (codes[i] != -1) { origin = ORDER[i]; break; }   // أول واحد بيرد يكفي
        }
        // nothing answered: stay on the one that worked last time rather than jumping somewhere random
        // مفيش حاجة ردّت: بنفضل على اللي كان شغال قبل كده، ولو مفيش، الفانل — لأنه الوحيد اللي
        // بيشتغل من أي شبكة من غير تيلسكيل
        if (origin == null) origin = (remembered == null || remembered.isEmpty()) ? OUT : remembered;
        return new Choice(origin, codes);
    }

    /** the addresses still to try after the one that is loading, so a failed load moves on by itself */
    static java.util.List<String> after(String origin) {
        java.util.List<String> rest = new java.util.ArrayList<>();
        boolean seen = false;
        for (String o : ORDER) {
            if (!seen && o.equals(origin)) { seen = true; continue; }
            if (seen) rest.add(o);
        }
        for (String o : ORDER) if (!rest.contains(o) && !o.equals(origin)) rest.add(o);
        return rest;
    }

    static String pick(String remembered) { return choose(remembered).origin; }
}
