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
        final String origin; final int lan; final int out;
        Choice(String origin, int lan, int out) { this.origin = origin; this.lan = lan; this.out = out; }
        public String toString() { return origin + " (LAN " + lan + ", OUT " + out + ")"; }
    }

    /**
     * One probe each, then one decision, made from those numbers only: at home the LAN answers, so
     * the LAN is used. The address that worked last time wins a tie, because the session belongs to
     * that origin. Nothing here touches a view, so it is safe on any thread.
     */
    static Choice choose(String remembered) {
        int lan = code(LAN, 1500);
        int out = code(OUT, 2000);
        boolean lanOk = lan != -1, outOk = out != -1;
        String origin;
        if (remembered != null && !remembered.isEmpty()) {
            boolean rememberedOk = LAN.equals(remembered) ? lanOk : OUT.equals(remembered) ? outOk : code(remembered, 1500) != -1;
            origin = rememberedOk ? remembered : lanOk ? LAN : outOk ? OUT : remembered;
        } else origin = lanOk ? LAN : OUT;
        return new Choice(origin, lan, out);
    }

    static String pick(String remembered) { return choose(remembered).origin; }
}
