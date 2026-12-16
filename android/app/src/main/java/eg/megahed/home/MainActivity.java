package eg.megahed.home;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.View;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.webkit.WebResourceRequest;
import android.view.ViewGroup;
import android.webkit.ConsoleMessage;
import android.webkit.WebResourceError;
import android.webkit.WebResourceResponse;
import android.widget.FrameLayout;
import android.widget.ScrollView;
import android.widget.TextView;

/**
 * A thin shell around the app on his server. It holds no copy of the app: a git pull on the server
 * is the update, and this file only changes when the shell itself has to.
 */
public class MainActivity extends Activity {
    private WebView web;
    private TextView status;
    private TextView build;          // which build this is, always on screen
    private TextView log;            // every step the WebView takes, on the screen
    private boolean loaded = false;
    private String tried = "";
    private final Handler ui = new Handler(Looper.getMainLooper());
    private String base = Shell.OUT;
    private static final int REQ_LOCATION = 11;

    @Override protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        Crash.install(this);
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.parseColor("#f4f2fb"));

        web = new WebView(this);   // the only view that must exist before anything else
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setSupportZoom(false);
        s.setLoadWithOverviewMode(true);
        s.setUseWideViewPort(true);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        // the session lives in a cookie: keep it, and write it to disk so signing in survives the app
        // being closed, not just backgrounded
        CookieManager cm = CookieManager.getInstance();
        cm.setAcceptCookie(true);
        cm.setAcceptThirdPartyCookies(web, false);
        web.setWebViewClient(new WebViewClient() {
            @Override public void onPageStarted(WebView v, String url, android.graphics.Bitmap icon) {
                super.onPageStarted(v, url, icon);
                say("start " + url);
            }
            @Override public void onPageFinished(WebView v, String url) {
                super.onPageFinished(v, url);
                loaded = true;
                status.setVisibility(View.GONE);
                web.setVisibility(View.VISIBLE);
                String ck = CookieManager.getInstance().getCookie(url);
                say("done " + url + " | cookie:" + (ck != null && ck.contains("mh=") ? "yes" : "no"));
                CookieManager.getInstance().flush();
            }
            @Override public void onReceivedError(WebView v, WebResourceRequest req, WebResourceError err) {
                if (req == null || !req.isForMainFrame()) return;
                say("ERR " + err.getDescription() + " " + req.getUrl());
            }
            @Override public void onReceivedError(WebView v, int code, String desc, String failingUrl) {
                say("ERR " + desc + " (" + code + ") " + failingUrl);
            }
            @Override public void onReceivedHttpError(WebView v, WebResourceRequest req, WebResourceResponse res) {
                if (req == null || !req.isForMainFrame()) return;
                say("HTTP " + res.getStatusCode() + " " + req.getUrl());
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onConsoleMessage(ConsoleMessage m) {
                if (m != null && m.messageLevel() == ConsoleMessage.MessageLevel.ERROR) say("JS " + m.message() + " :" + m.lineNumber());
                return true;
            }
        });
        web.addJavascriptInterface(new Bridge(), "MHLocation");
        web.addJavascriptInterface(new Token(), "MHToken");
        root.addView(web, new FrameLayout.LayoutParams(-1, -1));

        // a quiet line while the shell works out which address answers
        status = new TextView(this);
        status.setText("…");
        status.setTextColor(Color.parseColor("#6b6880"));
        status.setTextSize(13f);
        status.setPadding(28, 40, 28, 28);
        root.addView(status, new FrameLayout.LayoutParams(-1, -2));

        // the build id stays on screen, so any screenshot says which version is running
        build = new TextView(this);
        build.setText("shell " + BuildInfo.ID);
        build.setTextColor(Color.parseColor("#8a879b"));
        build.setTextSize(10f);
        build.setPadding(0, 0, 0, 10);
        build.setGravity(android.view.Gravity.CENTER);
        FrameLayout.LayoutParams blp = new FrameLayout.LayoutParams(-1, -2, android.view.Gravity.BOTTOM);
        root.addView(build, blp);

        // the log overlay: what the shell tried and what came back, readable in a screenshot
        log = new TextView(this);
        log.setTextColor(Color.parseColor("#c62828"));
        log.setTextSize(10f);
        log.setPadding(14, 34, 14, 14);
        log.setBackgroundColor(Color.parseColor("#f2f2f8"));
        log.setText("shell " + BuildInfo.ID + "  (دوس هنا تخفيه)\n");
        // what the last run said, and why it died if it died, before anything from this run
        String crash = Prefs.of(this).getString("crash", "");
        String previous = Prefs.of(this).getString("log", "");
        if (!crash.isEmpty()) {
            log.append("=== وقع آخر مرة ===\n" + crash + "\n=== آخر اللوج ===\n");
            Prefs.of(this).edit().remove("crash").apply();
        } else if (!previous.isEmpty()) log.append("=== آخر مرة ===\n" + previous + "\n=== المرة دي ===\n");
        ScrollView scroller = new ScrollView(this);
        scroller.setBackgroundColor(Color.parseColor("#f2f2f8"));
        scroller.addView(log, new FrameLayout.LayoutParams(-1, -2));
        int h = (int) (getResources().getDisplayMetrics().heightPixels * 0.42f);
        FrameLayout.LayoutParams llp = new FrameLayout.LayoutParams(-1, h, android.view.Gravity.TOP);
        root.addView(scroller, llp);
        scroller.setOnClickListener(x -> scroller.setVisibility(scroller.getVisibility() == View.VISIBLE ? View.GONE : View.VISIBLE));
        setContentView(root);

        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, 10);
        }

        // a notification was tapped: open the screen it is about, not the last one
        String tapped = getIntent() == null ? null : getIntent().getStringExtra("url");

        // which address answers is decided off the main thread, then the app is loaded
        final String start = tapped == null || tapped.isEmpty() ? "/" : tapped;
        final String remembered = Prefs.of(this).getString("base", "");
        new Thread(() -> {
            String picked;
            try {
                Shell.Choice c = Shell.choose(remembered);
                picked = c.origin;
                say("probe: " + c);
            } catch (Throwable t) {
                say("probe threw: " + t);
                // keep him on the address he was already using; the log says what happened
                picked = remembered == null || remembered.isEmpty() ? Shell.LAN : remembered;
                say("fallback: " + picked);
            }
            final String p = picked;
            final String sep = start.contains("?") ? "&" : "?";
            final String token = Prefs.of(this).getString("token", "");
            say("token: " + (token.isEmpty() ? "none" : "present") + " | remembered: " + (remembered.isEmpty() ? "none" : remembered));
            runOnUiThread(() -> {
                if (token.isEmpty()) { open(p + start + sep + "shell=" + BuildInfo.ID); return; }
                // hand the phone's own credential to the server; it sets the session and sends us to the app
                base = originOf(p);
                tried = p + "/auth/device";
                status.setVisibility(View.VISIBLE);
                ui.postDelayed(() -> { if (!loaded && !isFinishing()) diagnose(); }, 9000);
                say("post token -> " + tried);
                try { web.postUrl(p + "/auth/device", ("token=" + token).getBytes(java.nio.charset.StandardCharsets.UTF_8)); }
                catch (Throwable t) { say("postUrl threw: " + t); open(p + start + sep + "shell=" + BuildInfo.ID); }
            });
        }).start();
    }

    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        String url = intent == null ? null : intent.getStringExtra("url");
        if (url != null && !url.isEmpty() && web != null) web.loadUrl(base + url);
    }

    /** scheme://host:port of the app, which is what a token may be sent to */
    private static String originOf(String url) {
        try {
            java.net.URL u = new java.net.URL(url);
            return u.getProtocol() + "://" + u.getHost() + (u.getPort() > 0 ? ":" + u.getPort() : "");
        } catch (Exception e) { return Shell.OUT; }
    }

    private void open(String url) {
        base = originOf(url);
        Prefs.of(this).edit().putString("base", base).apply();
        tried = url;
        loaded = false;
        status.setText("بيفتح… " + BuildInfo.ID);
        status.setVisibility(View.VISIBLE);
        // the watchdog: if the page never finishes, say what was tried and what came back
        ui.postDelayed(() -> { if (!loaded && !isFinishing()) diagnose(); }, 9000);
        try { web.loadUrl(url); }
        catch (Throwable t) { fail(url, String.valueOf(t.getMessage())); }
    }

    /** everything we would otherwise have to ask him for, printed on the screen */
    private void diagnose() {
        new Thread(() -> {
            int lan = Shell.code(Shell.LAN, 2000);
            int out = Shell.code(Shell.OUT, 2500);
            final String token = Prefs.of(this).getString("token", "");
            runOnUiThread(() -> {
                if (loaded || isFinishing()) return;
                status.setVisibility(View.VISIBLE);
                web.setVisibility(View.INVISIBLE);
                status.setText("الصفحة مفتحتش\nshell " + BuildInfo.ID
                    + "\nبجرب: " + tried
                    + "\nعنوان الشبكة: " + (lan == -1 ? "مفيش رد" : "رد " + lan)
                    + "\nتيلسكيل: " + (out == -1 ? "مفيش رد" : "رد " + out)
                    + "\nالتوكن: " + (token.isEmpty() ? "مش موجود" : "موجود")
                    + "\nالجلسة: " + (web.getUrl() == null ? "مفيش صفحة" : web.getUrl()));
            });
        }).start();
    }

    private void say(final String line) {
        if (Looper.myLooper() != Looper.getMainLooper()) { ui.post(() -> say(line)); return; }   // views are main-thread only
        if (log == null) return;
        log.append(line + "\n");
        String all = log.getText().toString();
        if (all.length() > 6000) all = all.substring(all.length() - 5000);
        Prefs.of(this).edit().putString("log", all).apply();
    }

    /** says out loud what went wrong, instead of leaving a white screen */
    private void fail(String url, String why) {
        if (isFinishing()) return;
        status.setVisibility(View.VISIBLE);
        status.setText("مش عارف يفتح البرنامج\n" + url + "\n" + why);
        web.setVisibility(View.INVISIBLE);
    }

    @Override protected void onPause() {
        super.onPause();
        CookieManager.getInstance().flush();
    }

    @Override public void onBackPressed() {
        if (web != null && web.canGoBack()) web.goBack(); else super.onBackPressed();
    }

    /** The web app hands over its device token once, so the reminder service can ask without a browser. */
    private class Token {
        @JavascriptInterface public String get() { return Prefs.of(MainActivity.this).getString("token", ""); }
        @JavascriptInterface public void set(final String t) {
            if (t == null || t.isEmpty()) return;
            runOnUiThread(() -> {
                SharedPreferences p = Prefs.of(MainActivity.this);
                p.edit().putString("token", t).putString("base", base).apply();
                try {
                    Intent s = new Intent(MainActivity.this, ReminderService.class);
                    if (Build.VERSION.SDK_INT >= 26) startForegroundService(s); else startService(s);
                } catch (Throwable err) { say("reminder service refused: " + err); }
            });
        }
    }

    /** The way the web app asks for a position later, once the sharing screens exist. */
    private class Bridge {
        @JavascriptInterface public boolean supported() { return true; }

        @JavascriptInterface public boolean sharing() {
            return LocationService.lastFix() != null;
        }

        @JavascriptInterface public void start() {
            runOnUiThread(() -> {
                if (checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED) {
                    requestPermissions(new String[]{Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION}, REQ_LOCATION);
                    return;
                }
                try {
                    Intent i = new Intent(MainActivity.this, LocationService.class);
                    if (Build.VERSION.SDK_INT >= 26) startForegroundService(i); else startService(i);
                } catch (Throwable t) { say("location service refused: " + t); }
            });
        }

        @JavascriptInterface public void stop() {
            Intent i = new Intent(MainActivity.this, LocationService.class);
            i.setAction("stop");
            startService(i);
        }

        /** "lat,lng,accuracy" of the last fix, or an empty string when there is none yet. */
        @JavascriptInterface public String last() {
            android.location.Location l = LocationService.lastFix();
            return l == null ? "" : l.getLatitude() + "," + l.getLongitude() + "," + l.getAccuracy();
        }
    }
}
