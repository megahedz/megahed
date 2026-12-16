package eg.megahed.home;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.TextView;

/**
 * A thin shell around the app on his server. It holds no copy of the app: a git pull on the server
 * is the update, and this file only changes when the shell itself has to.
 */
public class MainActivity extends Activity {
    private WebView web;
    private TextView status;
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
        web.setWebViewClient(new WebViewClient());
        web.setWebChromeClient(new WebChromeClient());
        web.addJavascriptInterface(new Bridge(), "MHLocation");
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

        // which address answers is decided off the main thread, then the app is loaded
        new Thread(() -> {
            final String base = Shell.pick();
            runOnUiThread(() -> {
                status.setVisibility(View.GONE);
                web.loadUrl(base + "/");
            });
        }).start();
    }

    @Override public void onBackPressed() {
        if (web != null && web.canGoBack()) web.goBack(); else super.onBackPressed();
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
