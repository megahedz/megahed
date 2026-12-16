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
import android.widget.FrameLayout;
import android.widget.TextView;

/**
 * A thin shell around the app on his server. It holds no copy of the app: a git pull on the server
 * is the update, and this file only changes when the shell itself has to.
 */
public class MainActivity extends Activity {
    private WebView web;
    private TextView status;
    private TextView build;          // which build this is, always on screen
    private boolean loaded = false;
    private String tried = "";
    private final Handler ui = new Handler(Looper.getMainLooper());
    private String base = Shell.OUT;
    private static final int REQ_LOCATION = 11;

    @Override protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.parseColor("#f4f2fb"));

        web = new WebView(this);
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
            @Override public void onPageFinished(WebView v, String url) {
                super.onPageFinished(v, url);
                plantToken(base);
                CookieManager.getInstance().flush();
                loaded = true;
                status.setVisibility(View.GONE);
                web.setVisibility(View.VISIBLE);
            }
            @Override public void onReceivedError(WebView v, WebResourceRequest req, android.webkit.WebResourceError err) {
                if (req != null && req.isForMainFrame()) fail(req.getUrl() == null ? "" : req.getUrl().toString(), String.valueOf(err.getDescription()));
            }
            @Override public void onReceivedError(WebView v, int code, String desc, String failingUrl) {
                fail(failingUrl, desc + " (" + code + ")");
            }
        });
        web.setWebChromeClient(new WebChromeClient());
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
        build.setText("shell " + Build.ID);
        build.setTextColor(Color.parseColor("#8a879b"));
        build.setTextSize(10f);
        build.setPadding(0, 0, 0, 10);
        build.setGravity(android.view.Gravity.CENTER);
        FrameLayout.LayoutParams blp = new FrameLayout.LayoutParams(-1, -2, android.view.Gravity.BOTTOM);
        root.addView(build, blp);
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
            try { picked = Shell.pick(remembered); }
            catch (Throwable t) { picked = Shell.OUT; }   // never leave the phone on a white page because a probe failed
            final String p = picked;
            final String sep = start.contains("?") ? "&" : "?";
            runOnUiThread(() -> open(p + start + sep + "shell=" + Build.ID));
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

    /** puts the phone's own credential back into the WebView before the app loads */
    private void plantToken(String origin) {
        String token = Prefs.of(this).getString("token", "");
        if (token.isEmpty()) return;
        CookieManager.getInstance().setCookie(origin, "mh_device=" + token + "; Path=/; Max-Age=31536000; SameSite=Lax");
        CookieManager.getInstance().flush();
    }

    private void open(String url) {
        base = originOf(url);
        Prefs.of(this).edit().putString("base", base).apply();
        plantToken(base);
        tried = url;
        loaded = false;
        status.setText("بيفتح… " + Build.ID);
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
                status.setText("الصفحة مفتحتش\nshell " + Build.ID
                    + "\nبجرب: " + tried
                    + "\nعنوان الشبكة: " + (lan == -1 ? "مفيش رد" : "رد " + lan)
                    + "\nتيلسكيل: " + (out == -1 ? "مفيش رد" : "رد " + out)
                    + "\nالتوكن: " + (token.isEmpty() ? "مش موجود" : "موجود")
                    + "\nالجلسة: " + (web.getUrl() == null ? "مفيش صفحة" : web.getUrl()));
            });
        }).start();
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
                Intent s = new Intent(MainActivity.this, ReminderService.class);
                if (Build.VERSION.SDK_INT >= 26) startForegroundService(s); else startService(s);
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
                Intent i = new Intent(MainActivity.this, LocationService.class);
                if (Build.VERSION.SDK_INT >= 26) startForegroundService(i); else startService(i);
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
