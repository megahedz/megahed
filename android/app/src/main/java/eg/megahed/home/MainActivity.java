package eg.megahed.home;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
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
            @Override public void onPageStarted(WebView v, String url, android.graphics.Bitmap icon) {
                super.onPageStarted(v, url, icon);
                // the token goes in before the app's own scripts run, so no request ever leaves without it
                if (url != null && url.startsWith(base)) v.evaluateJavascript(authScript(), null);
            }
            @Override public void onPageFinished(WebView v, String url) {
                super.onPageFinished(v, url);
                CookieManager.getInstance().flush();
            }
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest req) {
                String u = req.getUrl() == null ? "" : req.getUrl().toString();
                if (u.startsWith(base)) return false;              // our own app: stay in the shell
                try { startActivity(new Intent(Intent.ACTION_VIEW, android.net.Uri.parse(u))); } catch (Exception ignored) {}
                return true;                                        // anything else: the phone's browser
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
            final String picked = Shell.pick(remembered);
            runOnUiThread(() -> {
                base = picked;
                Prefs.of(this).edit().putString("base", picked).apply();
                status.setVisibility(View.GONE);
                web.loadUrl(picked + start);
            });
        }).start();
    }

    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        String url = intent == null ? null : intent.getStringExtra("url");
        if (url != null && !url.isEmpty() && web != null) web.loadUrl(base + url);
    }

    /** the page-side script that carries the phone's token, with the token filled in */
    private String authScript() {
        String token = Prefs.of(this).getString("token", "");
        try {
            java.io.InputStream in = getAssets().open("auth.js");
            java.io.ByteArrayOutputStream out = new java.io.ByteArrayOutputStream();
            byte[] buf = new byte[4096]; int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            in.close();
            return new String(out.toByteArray(), "UTF-8").replace("__MH_TOKEN__", token);
        } catch (Exception e) {
            return "";
        }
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
