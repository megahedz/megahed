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

    /** the origin to load right now: home when it answers, otherwise the Tailscale one. */
    static String pick() {
        return reachable(LAN, 1500) ? LAN : OUT;
    }
}
