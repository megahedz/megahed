package eg.megahed.home;

import android.Manifest;
import android.app.Activity;
import android.app.AlarmManager;
import android.app.DownloadManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.ClipData;
import android.content.Intent;
import android.provider.MediaStore;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.graphics.Color;
import android.net.ConnectivityManager;
import android.net.Uri;
import android.net.Network;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.view.View;
import android.view.Window;
import android.view.WindowInsetsController;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import org.json.JSONArray;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.webkit.WebResourceRequest;
import android.view.ViewGroup;
import android.webkit.ConsoleMessage;
import android.webkit.ValueCallback;
import android.webkit.WebResourceError;
import android.webkit.WebResourceResponse;
import android.widget.FrameLayout;
import android.widget.Toast;
import android.media.AudioManager;
import android.view.WindowManager;
import android.widget.ScrollView;
import android.widget.TextView;

import org.json.JSONObject;

import java.io.File;
import java.util.ArrayList;
import java.util.List;

/**
 * A thin shell around the app on his server. It holds no copy of the app: a git pull on the server
 * is the update, and this file only changes when the shell itself has to.
 */
public class MainActivity extends Activity {
    private WebView web;
    private FrameLayout root;
    // قفل البصمة: طبقة بتتغطّى على البرنامج لحد ما يتفتح
    private android.view.View lockView;
    private boolean unlocked = false;
    private TextView status;
    private TextView build;          // which build this is, always on screen

    private boolean loaded = false;
    private String tried = "";
    private final Handler ui = new Handler(Looper.getMainLooper());
    // النشاط ده ممكن يموت في أي لحظة، والشبكة بتتغيّر بعد ما يموت: الحاجز ده هو اللي بيمنع أي كود بعد
    // كده من إنه يلمس WebView اتدمر (ده اللي كان بيرمي NullPointerException في recheckAddress).
    private volatile boolean dead = false;
    private ConnectivityManager.NetworkCallback netcb;   // محفوظ عشان يتشال في onDestroy
    private String base = Shell.TS;
    private final java.util.List<String> fallbacks = new java.util.ArrayList<>();   // what to try if a load fails
    private String startPath = "/";
    private static final int REQ_LOCATION = 11;
    // the page's own colours (style.css --page-top at the top of the screen, --page at the bottom):
    // the shell paints its window and the system bars with these, so the bands above the header and
    // below the bottom bar are the page's colour in both themes and there is no seam
    private static final int LIGHT_TOP = 0xFFFBFDFF, LIGHT_PAGE = 0xFFEFF5FC;
    private static final int DARK_TOP = 0xFF000000, DARK_PAGE = 0xFF000000;
    // اختيار الملفات من الصفحة (ورق البيت): الويب فيو مابيفتحش منتقي ملفات لوحده —
    // لازم onShowFileChooser، وده اللي كان ناقص فزرار «ورق جديد» كان مش بيعمل أي حاجة.
    private ValueCallback<Uri[]> filePick;
    private Uri cameraOut;
    private static final int REQ_PICK = 4310, REQ_CAM = 4311;
    private boolean dark;
    private boolean authRetried = false;    // one silent retry with the device token per launch
    private boolean fullscreen = false;    // a video or a photo is filling the screen
    private volatile String nextStream = "";   // الملف اللي بعد اللي بيتشغّل، للمشغّل الأصلي
    private long lastBack = 0;             // the second press of back that closes the app

    @Override protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        Crash.install(this);
        // the theme he last had, applied before anything is drawn: no white flash on a dark screen
        dark = Prefs.of(this).getBoolean("dark", systemDark());
        root = new FrameLayout(this);
        root.setBackgroundColor(topColor());
        // the first frame, before the page paints: the page's own top colour, never a white flash
        getWindow().setBackgroundDrawable(new android.graphics.drawable.ColorDrawable(topColor()));

        web = new WebView(this);   // the only view that must exist before anything else
        web.setBackgroundColor(topColor());
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setSupportZoom(false);
        s.setLoadWithOverviewMode(true);
        s.setUseWideViewPort(true);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        // the page does its own light/dark theme: Android must never darken or invert it for us
        try {
            if (Build.VERSION.SDK_INT >= 33) s.setAlgorithmicDarkeningAllowed(false);
            else if (Build.VERSION.SDK_INT >= 29) s.setForceDark(WebSettings.FORCE_DARK_OFF);
        } catch (Throwable ignored) { }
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
                if (v == null || dead) return;
                loaded = true;
                status.setVisibility(View.GONE);
                v.setVisibility(View.VISIBLE);
                String ck = CookieManager.getInstance().getCookie(url);
                say("done " + url + " | cookie:" + (ck != null && ck.contains("mh=") ? "yes" : "no"));
                CookieManager.getInstance().flush();
                maybeCheckUpdate();
            }
            @Override public void onReceivedError(WebView v, WebResourceRequest req, WebResourceError err) {
                if (req == null || !req.isForMainFrame()) return;
                say("ERR " + err.getDescription() + " " + req.getUrl());
                nextAddress(err.getDescription() + " on " + req.getUrl());
            }
            @Override public void onReceivedError(WebView v, int code, String desc, String failingUrl) {
                say("ERR " + desc + " (" + code + ") " + failingUrl);
                nextAddress(desc + " on " + failingUrl);
            }
            @Override public void onReceivedHttpError(WebView v, WebResourceRequest req, WebResourceResponse res) {
                if (req == null || !req.isForMainFrame()) return;
                int code = res.getStatusCode();
                say("HTTP " + code + " " + req.getUrl());
                // the server answers a refused request with a line of JSON, and that is not a screen:
                // the app asks again with the phone's own token, and if that is refused too it says so
                // in Arabic instead of showing the server's words
                if (code == 401 || code == 403) relogin(code);
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onConsoleMessage(ConsoleMessage m) {
                if (m != null && m.messageLevel() == ConsoleMessage.MessageLevel.ERROR) say("JS " + m.message() + " :" + m.lineNumber());
                return true;
            }

            // <input type="file">: الكاميرا لو الصفحة طلبت تصوير، وإلا منتقي ملفات عادي
            // (صور وPDF، وأكتر من ملف). من غير الدالة دي الضغط على الزرار مابيعملش أي حاجة خالص.
            @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> cb, FileChooserParams params) {
                if (filePick != null) { filePick.onReceiveValue(null); filePick = null; }
                filePick = cb;
                boolean capture = false;
                try { capture = params != null && params.isCaptureEnabled(); } catch (Throwable ignored) { }
                if (capture && startCamera()) return true;
                return startPicker();
            }
        });
        web.addJavascriptInterface(new Bridge(), "MHLocation");
        web.addJavascriptInterface(new Theme(), "MHTheme");
        web.addJavascriptInterface(new Notify(), "MHNotify");
        web.addJavascriptInterface(new Player(), "MHPlayer");
        web.addJavascriptInterface(new Token(), "MHToken");
        web.addJavascriptInterface(new ShellInfo(), "MHShell");
        web.addJavascriptInterface(new UpdaterBridge(), "MHUpdater");
        web.addJavascriptInterface(new Download(), "MHDownload");
        web.addJavascriptInterface(new Alarms(), "MHAlarms");
        web.addJavascriptInterface(new WidgetBridge(), "MHWidget");

        // الشبكة بتتغيّر وهو بره البيت أو راجع: بنعيد اختيار العنوان (تيلسكيل / البيت / فانل)
        // من غير ما نخرّجه. الجلسة بتاعة كل عنوان لوحده، فبننقل التوكن للعنوان الجديد
        // عن طريق /auth/device — نفس اللي بيحصل في أول فتح.
        try {
            ConnectivityManager netcm = (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
            if (netcm != null) {
                netcb = new ConnectivityManager.NetworkCallback() {
                    @Override public void onAvailable(Network n) { recheckAddress(); }
                    @Override public void onLost(Network n) { recheckAddress(); }
                };
                netcm.registerDefaultNetworkCallback(netcb);
            }
        } catch (Throwable t) { say("network callback: " + t); }

        root.addView(web, new FrameLayout.LayoutParams(-1, -1));

        // a quiet line while the shell works out which address answers
        status = new TextView(this);
        status.setText("…");
        status.setTextColor(Color.parseColor("#6b6880"));
        status.setTextSize(13f);
        status.setPadding(28, 40, 28, 28);
        root.addView(status, new FrameLayout.LayoutParams(-1, -2));


        setContentView(root);
        applyTheme(dark);          // bars, their icons, and the loading line follow the same theme
        if (BiometricGate.enabled(this)) showLock();

        showCrashIfAny();

        // الخدمة كانت بتتقفل مع تحديث التطبيق (تحديث الـAPK بيقتل العملية) وماكانش فيه حاجة بترجّعها:
        // التوكن موجود بالفعل فالصفحة مش بتبعتّه تاني، والتذكيرات تفضل ميتة لحد ما الموبايل يتقفل ويتفتح.
        // دلوقتي كل فتحة للبرنامج بتتأكد إن الخدمة شغالة، فالتحديث بيسيب نفسه لوحده.
        autoEnableOnFirstSignIn();
        if (!Prefs.of(this).getString("token", "").isEmpty()) startReminders();
        // الويدجت: تسجيل السؤال الدوري، وطلب تحديث دلوقتي (لو الجهاز فاتح التطبيق، يبقى فيه شبكة)
        WidgetUpdate.schedule(this);
        WidgetUpdate.updateAll(this);
        AlarmScheduler.reschedule(this);
        // B3: منبّه الحراسة كل ١٥ دقيقة + جوب شبكة، بيتحجوزوا من كل فتحة للبرنامج
        if (!Prefs.of(this).getString("token", "").isEmpty()) {
            AlarmScheduler.watchdog(this);
            PollJob.schedule(this);
            // A2: فحص تحديث مع كل فتحة (مش من شاشة الحساب بس) + جوب كل ٦ ساعات
            UpdateJob.schedule(this);
            new Thread(() -> { try { Updater.check(this); } catch (Throwable t) { say("update check: " + t); } }).start();
        }

        // أذونات التنبيهات بقت بتتطلب مرة واحدة في أول فتحة (askPermissionsOnce تحت) —
        // إشعارات، واستثناء البطارية، والمنبّهات الدقيقة لو الجهاز لسه محتاجها.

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
                lastCodes = c.codesText();
                say("probe: " + c);
                say("origin: " + picked);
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
                if (dead) return;          // الشاشة راحت وهو لسه بيسأل: مفيش حاجة تتحمّل
                if (token.isEmpty()) { open(p + start + sep + "shell=" + BuildInfo.ID); return; }
                // hand the phone's own credential to the server; it sets the session and sends us to the app
                base = originOf(p);
                tried = p + "/auth/device";
                status.setVisibility(View.VISIBLE);
                ui.postDelayed(() -> { if (!loaded && !isFinishing()) diagnose(); }, 9000);
                say("post token -> " + tried);
                if (!postToken(p + "/auth/device", deviceBody(token, start))) open(p + start + sep + "shell=" + BuildInfo.ID);
            });
        }).start();
    }

    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        String url = intent == null ? null : intent.getStringExtra("url");
        if (url != null && !url.isEmpty()) go(base + url);
    }

    /** keep the reminder service up: the one thing every path that wants reminders calls */
    /** كل كام ساعة: فيه نسخة أحدث؟ مابيسألش مع كل تنقّل، ومابيعطّلش أي حاجة. */
    /** طبقة القفل فوق البرنامج: بتتشال لما البصمة تعدّي أو لما يختار الباسورد */
    private void showLock() {
        try {
            if (lockView != null) { lockView.setVisibility(android.view.View.VISIBLE); return; }
            final android.view.View v = getLayoutInflater().inflate(R.layout.lock, root, false);
            v.setBackgroundColor(dark ? Color.parseColor("#0E1014") : Color.parseColor("#FFFFFF"));
            android.widget.TextView t = v.findViewById(R.id.lock_title);
            android.widget.TextView sub = v.findViewById(R.id.lock_sub);
            if (dark) { if (t != null) t.setTextColor(Color.parseColor("#E8EEF7")); if (sub != null) sub.setTextColor(Color.parseColor("#9DB2C7")); }
            lockView = v;
            root.addView(v, new FrameLayout.LayoutParams(-1, -1));
            android.widget.Button bio = v.findViewById(R.id.lock_bio);
            if (bio != null) bio.setOnClickListener(x -> askBiometric());
            android.widget.Button pw = v.findViewById(R.id.lock_pw);
            if (pw != null) pw.setOnClickListener(x -> passwordFallback());
            askBiometric();
        } catch (Throwable t) { say("lock: " + t); unlocked = true; }
    }

    private void askBiometric() {
        BiometricGate.prompt(this, getString(R.string.lock_title), getString(R.string.lock_sub),
            () -> runOnUiThread(this::unlockNow),
            () -> runOnUiThread(() -> {
                android.widget.TextView sub = lockView == null ? null : lockView.findViewById(R.id.lock_sub);
                if (sub != null) sub.setText(getString(R.string.lock_failed));
            }));
    }

    private void unlockNow() {
        unlocked = true;
        if (lockView != null) { try { root.removeView(lockView); } catch (Throwable ignored) { } lockView = null; }
    }

    /** مفيش بصمة؟ بريد الباسورد: بنخرّج من الجلسة وبنفتح شاشة الدخول — مش بنفتح البرنامج بمجرد لمسة */
    private void passwordFallback() {
        try {
            if (web != null) web.evaluateJavascript(
                "(async()=>{try{await fetch('/api/logout',{method:'POST'});}catch(e){}" +
                "try{if(window.MHToken&&window.MHToken.clear)window.MHToken.clear();}catch(e){}" +
                "location.hash='#/login';location.reload();})()", null);
        } catch (Throwable t) { say("lock pw: " + t); }
        unlockNow();
    }

    private void maybeCheckUpdate() {
        long last = Prefs.of(this).getLong("update_checked", 0);
        if (System.currentTimeMillis() - last < 6L * 60 * 60 * 1000) return;
        if (Prefs.of(this).getString("token", "").isEmpty()) return;
        Prefs.of(this).edit().putLong("update_checked", System.currentTimeMillis()).apply();
        new Thread(() -> { Updater.check(getApplicationContext()); say("update: " + Updater.state()); }).start();
    }

    /**
     * B2: أول دخول على الجهاز = التنبيهات شغالة.
     * من غير كده، أي تركيب جديد (أو بعد تحديث بيمسح البيانات) بيسيبه من غير تنبيهات وهو مش عارف،
     * لأن المفتاح بيبدأ مقفول. «notify_decided» بيتحط أول ما يقرر بنفسه (شغّل أو قفل)،
     * فلو هو قفلها بنفسه بعد كده مابنرجعش نفتحها عليه.
     */
    private void autoEnableOnFirstSignIn() {
        try {
            SharedPreferences p = Prefs.of(this);
            if (p.getString("token", "").isEmpty()) return;
            if (p.getBoolean("notify_decided", false)) return;
            p.edit().putBoolean("notify_on", true).putBoolean("notify_decided", true).apply();
            say("notifications: اتفتحت أوتوماتيك بعد أول دخول");
            if (!hasNotifPermission() && Build.VERSION.SDK_INT >= 33) {
                requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, 10);
            }
        } catch (Throwable t) { say("auto enable failed: " + t); }
    }

    private void startReminders() {
        // مفتاح التنبيهات هو اللي بيقرر: لو هو قافله، الخدمة مابتشتغلش حتى لو البرنامج اتفتح —
        // وإلا كل فتحة كانت هترجّع تنبيهات هو قفلها بنفسه
        if (!Prefs.of(this).getBoolean("notify_on", false)) return;
        try {
            Intent s = new Intent(this, ReminderService.class);
            if (Build.VERSION.SDK_INT >= 26) startForegroundService(s); else startService(s);
        } catch (Throwable t) { say("reminder service refused: " + t); }
    }

    private int pageColor() { return dark ? DARK_PAGE : LIGHT_PAGE; }   // what the bottom of the page is
    private int topColor() { return dark ? DARK_TOP : LIGHT_TOP; }      // what the top of the page is

    /** the phone's own setting, used only the very first time, before the page has said anything */
    private boolean systemDark() {
        return (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
    }

    /**
     * Paint the shell the way the page looks: the window behind it, the WebView, the status bar and
     * the navigation bar, with light icons on a dark page and dark icons on a light one. The page
     * calls this through the theme bridge on every load and whenever the theme is toggled, and the
     * choice is kept so the next launch starts in it.
     */
    private void applyTheme(boolean d) {
        dark = d;
        int page = pageColor(), top = topColor();
        try {
            if (root != null) root.setBackgroundColor(top);
            if (web != null) web.setBackgroundColor(top);
            if (status != null) status.setTextColor(d ? 0xFFA09CB5 : 0xFF6B6880);
            Window w = getWindow();
            w.setStatusBarColor(top);        // it sits on the page's top gradient
            w.setNavigationBarColor(page);   // and this one under the page's bottom
            if (Build.VERSION.SDK_INT >= 30) {
                WindowInsetsController c = w.getInsetsController();
                if (c != null) {
                    int light = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
                    c.setSystemBarsAppearance(d ? 0 : light, light);
                }
            } else {
                View dv = w.getDecorView();
                int flags = View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
                if (Build.VERSION.SDK_INT >= 26) flags |= View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
                dv.setSystemUiVisibility(d ? (dv.getSystemUiVisibility() & ~flags) : (dv.getSystemUiVisibility() | flags));
            }
            Prefs.of(this).edit().putBoolean("dark", d).apply();
        } catch (Throwable t) { say("theme: " + t); }
    }

    /** the last run died: say why, once, with a way to dismiss it. Nothing shows otherwise. */
    private void showCrashIfAny() {
        try {
            final String crash = Prefs.of(this).getString("crash", "");
            if (crash.isEmpty()) return;
            String last = Prefs.of(this).getString("log", "");
            if (last.length() > 1200) last = last.substring(last.length() - 1200);
            Prefs.of(this).edit().remove("crash").remove("log").apply();
            new android.app.AlertDialog.Builder(this)
                .setTitle("وقع آخر مرة · shell " + BuildInfo.ID)
                .setMessage(crash + (last.isEmpty() ? "" : "\n\nآخر الخطوات:\n" + last))
                .setPositiveButton("تمام", null)
                .show();
        } catch (Throwable ignored) { /* never let the report itself crash the app */ }
    }

    /** the form the shell posts to /auth/device: the token, the screen to land on, and which build this is */
    private byte[] deviceBody(String token, String path) {
        try {
            String next = (path == null || path.isEmpty()) ? "/" : path;
            return ("token=" + java.net.URLEncoder.encode(token, "UTF-8")
                + "&next=" + java.net.URLEncoder.encode(next, "UTF-8")
                + "&shell=" + java.net.URLEncoder.encode(BuildInfo.ID, "UTF-8")).getBytes("UTF-8");
        } catch (Exception e) {
            return ("token=" + token).getBytes(java.nio.charset.StandardCharsets.UTF_8);
        }
    }

    /** scheme://host:port of the app, which is what a token may be sent to */
    private static String originOf(String url) {
        try {
            java.net.URL u = new java.net.URL(url);
            return u.getProtocol() + "://" + u.getHost() + (u.getPort() > 0 ? ":" + u.getPort() : "");
        } catch (Exception e) { return Shell.OUT; }
    }

    /**
     * The session is gone or was refused. The phone's own token is the thing that gets it back, so it
     * is handed over once more; if the server refuses that too, the screen says so in plain Arabic.
     */
    private volatile long lastNetCheck = 0;
    /** كل عنوان ورد بإيه، بتتعرض في شاشة الإعدادات */
    private String lastCodes = "";

    /**
     * هل ينفع نلمس الشاشة؟ لأ لو النشاط بيروح، ولأ لو مفيش WebView. دي الحاجة الوحيدة اللي بتقرر،
     * وكل لمسة للـWebView بتعدي عليها — عشان مايبقاش فيه مسار بيوصل لـnull (الكراش كان بالظبط كده).
     */
    static boolean canTouch(boolean dead, Object view) { return !dead && view != null; }

    private boolean alive() { return canTouch(dead, web); }

    /** الطريقة الوحيدة لفتح صفحة: لو الشاشة راحت، مفيش حاجة بتحصل ومفيش حاجة بتتبلّغ */
    private boolean go(String url) {
        if (url == null || !alive()) return false;
        try { web.loadUrl(url); return true; }
        catch (Throwable t) { say("load " + url + ": " + t); return false; }
    }

    /** والطريقة الوحيدة لإرسال التوكن: نفس الحاجز */
    private boolean postToken(String url, byte[] body) {
        if (url == null || !alive()) return false;
        try { web.postUrl(url, body); return true; }
        catch (Throwable t) { say("post " + url + ": " + t); return false; }
    }

    /**
     * قرار «ننقل الجلسة فين» من غير أي لمسة للشاشة، عشان يبقى قابل للاختبار لوحده:
     * نفس العنوان = مفيش نقل؛ عنوان جديد ومعانا توكن = post على /auth/device؛ من غير توكن = فتح عادي.
     */
    static final class Move {
        final String origin, url, fallbackUrl, token, path; final boolean post;
        Move(String origin, String url, String fallbackUrl, String token, String path, boolean post) {
            this.origin = origin; this.url = url; this.fallbackUrl = fallbackUrl;
            this.token = token; this.path = path; this.post = post;
        }
    }

    static Move planMove(String was, String now, String token, String path) {
        if (now == null || now.isEmpty() || now.equals(was)) return null;
        String p = (path == null || path.isEmpty()) ? "/" : path;
        if (token == null || token.isEmpty()) return new Move(now, now + p, now + p, "", p, false);
        return new Move(now, now + "/auth/device", now + p, token, p, true);
    }

    private void recheckAddress() {
        if (dead) return;                                               // النشاط راح: مفيش حاجة تتعمل
        if (System.currentTimeMillis() - lastNetCheck < 4000) return;   // الشبكة بتتبلّغ مرتين
        lastNetCheck = System.currentTimeMillis();
        final String was = base;
        new Thread(() -> {
            String now;
            try {
                now = Shell.choose(Prefs.of(this).getString("base", "")).origin;
            } catch (Throwable t) { say("network recheck: " + t); return; }
            say("network changed: " + was + " -> " + now);
            final Move move = planMove(was, now, Prefs.of(this).getString("token", ""), startPath);
            if (move == null) return;
            // العنوان بيتحفظ قبل أي لمسة للشاشة: لو النشاط مات في النص، الفتحة الجاية بتلاقي العنوان
            // الجديد محفوظ والتوكن لسه معاها، فبتبني الجلسة عليه من جديد — يعني النقل يتخطّى بأمان
            Prefs.of(this).edit().putString("base", move.origin).apply();
            runOnUiThread(() -> {
                if (!alive()) { say("move skipped: the screen is gone"); return; }
                base = move.origin;
                loaded = false;
                if (!move.post) { go(move.url); return; }
                // نفس الجهاز، عنوان تاني: التوكن هو اللي بيفتح الجلسة على العنوان الجديد
                if (!postToken(move.url, deviceBody(move.token, move.path))) go(move.fallbackUrl);
            });
        }).start();
    }

    private void relogin(int code) {
        final String token = Prefs.of(this).getString("token", "");
        if (!token.isEmpty() && !authRetried) {
            authRetried = true;
            say("session refused (" + code + "): asking again with the device token");
            runOnUiThread(() -> {
                if (!alive()) return;
                loaded = false;
                postToken(base + "/auth/device", deviceBody(token, startPath));
            });
            return;
        }
        runOnUiThread(() -> {
            if (!alive()) return;
            web.setVisibility(View.INVISIBLE);
            status.setVisibility(View.VISIBLE);
            status.setText("الجلسة انتهت على الجهاز ده.\nاقفل التطبيق وافتحه تاني، أو سجّل دخول من جديد.\n(shell " + BuildInfo.ID + " · " + code + ")");
            status.setOnClickListener((v) -> { authRetried = false; open(base + "/"); });
        });
    }

    /**
     * A load that failed is not the end: the next address in the list is tried, so a phone whose
     * Tailscale name does not resolve still reaches the app over the network it can reach.
     */
    private void nextAddress(String why) {
        if (dead || fallbacks.isEmpty() || isFinishing()) return;
        final String next = fallbacks.remove(0);
        say("fallback -> " + next + " (" + why + ")");
        final String path = startPath;
        final String token = Prefs.of(this).getString("token", "");
        runOnUiThread(() -> {
            if (!alive()) return;
            loaded = false;
            open(next + path + (path.contains("?") ? "&" : "?") + "shell=" + BuildInfo.ID);
            // the session cookie belongs to the address it was set on, so the phone's own token goes
            // to the new one too, and the app opens signed in instead of asking for a password
            if (!token.isEmpty()) postToken(next + "/auth/device", deviceBody(token, path));
        });
    }

    private void open(String url) {
        if (dead) return;
        base = originOf(url);
        Prefs.of(this).edit().putString("base", base).apply();
        tried = url;
        loaded = false;
        authRetried = false;
        try { startPath = new java.net.URL(url).getPath() + (new java.net.URL(url).getQuery() == null ? "" : "?" + new java.net.URL(url).getQuery()); } catch (Exception ignored) { startPath = "/"; }
        if (fallbacks.isEmpty()) fallbacks.addAll(Shell.after(base));
        status.setText("بيفتح… " + BuildInfo.ID);
        status.setVisibility(View.VISIBLE);
        // the watchdog: if the page never finishes, say what was tried and what came back
        ui.postDelayed(() -> { if (!loaded && !isFinishing()) diagnose(); }, 9000);
        if (!go(url) && !dead) fail(url, "مش عارف يفتح");
    }

    /** everything we would otherwise have to ask him for, printed on the screen */
    private void diagnose() {
        new Thread(() -> {
            int lan = Shell.code(Shell.LAN, 2000);
            int out = Shell.code(Shell.OUT, 2500);
            final String token = Prefs.of(this).getString("token", "");
            runOnUiThread(() -> {
                if (!alive() || loaded || isFinishing()) return;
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

    /** the steps of this run, kept out of sight: they are shown only if the app dies */
    private void say(final String line) {
        try {
            String all = Prefs.of(this).getString("log", "");
            all = all + line + "\n";
            if (all.length() > 4000) all = all.substring(all.length() - 3000);
            Prefs.of(this).edit().putString("log", all).apply();
        } catch (Throwable ignored) { /* a log line must never be the reason something breaks */ }
    }

    /** says out loud what went wrong, instead of leaving a white screen */
    private void fail(String url, String why) {
        if (dead || isFinishing()) return;
        status.setVisibility(View.VISIBLE);
        status.setText("مش عارف يفتح البرنامج\n" + url + "\n" + why);
        web.setVisibility(View.INVISIBLE);
    }

    @Override protected void onResume() {
        super.onResume();
        // أول فتحة بعد التركيب: النظام نفسه يسأل عن الأذونات، مرة واحدة وخلاص
        if (!permPassRan) { permPassRan = true; askPermissionsOnce(); }
        // رجع للبرنامج بعد ما سابه: يتقفل تاني، ولو القفل مفعّل بيسأل البصمة
        if (BiometricGate.enabled(this)) { unlocked = false; showLock(); }
    }

    // ---------- الأذونات: مرة واحدة، من النظام، وبعد كده ما بنزنّش ----------
    // محمد طلب إن التطبيق يطلب الصلاحيات بنفسه مرة واحدة بدل ما يدخل الإعدادات. الترتيب:
    // الإشعارات (ديالوج النظام) → استثناء البطارية (شاشة النظام) → المنبّهات الدقيقة لو الجهاز
    // لسه محتاجها (مع USE_EXACT_ALARM غالبًا مش محتاجة). لو رفض أي واحدة، بنكمّل الباقي وبنكتب
    // إنه اتسأل — الكارت في التنبيهات بيفضل يقول إنها ناقصة، بس التطبيق ما بيسألش تاني.
    private boolean permPassRan = false;
    private int permStage = 0;
    private static final int REQ_NOTIF = 10, REQ_BATT = 12;

    private void askPermissionsOnce() {
        try { if (Prefs.of(this).getInt("perm_asked", 0) >= 1) return; } catch (Throwable ignored) { }
        permNext();
    }

    private void permNext() {
        if (isFinishing() || isDestroyed()) return;
        if (permStage < 1) {
            permStage = 1;
            if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                try { requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, REQ_NOTIF); return; }
                catch (Throwable t) { say("askNotif: " + t); }
            }
        }
        if (permStage < 2) {
            permStage = 2;
            if (!ReminderService.batteryOk(this)) {
                try {
                    startActivityForResult(new Intent(android.provider.Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
                        android.net.Uri.parse("package:" + getPackageName())), REQ_BATT);
                    return;
                } catch (Throwable t) { say("askBattery: " + t); }
            }
        }
        if (permStage < 3) {
            permStage = 3;
            if (Build.VERSION.SDK_INT >= 31 && !AlarmScheduler.exactAllowed(this)) {
                try {
                    startActivityForResult(new Intent(android.provider.Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM,
                        android.net.Uri.parse("package:" + getPackageName())), REQ_BATT);
                    return;
                } catch (Throwable t) { say("askExact: " + t); }
            }
        }
        try { Prefs.of(this).edit().putInt("perm_asked", 1).apply(); } catch (Throwable ignored) { }
    }

    @Override public void onRequestPermissionsResult(int req, String[] perms, int[] res) {
        super.onRequestPermissionsResult(req, perms, res);
        if (req == REQ_NOTIF) permNext();   // كمّل للخطوة اللي بعدها، سواء وافق أو رفض
    }

    @Override protected void onPause() {
        super.onPause();
        CookieManager.getInstance().flush();
    }

    /** الكاميرا: الصورة بتتكتب في cache البرنامج عن طريق DocFileProvider (مفيش إذن تخزين). */
    private boolean startCamera() {
        try {
            File dir = DocFileProvider.dir(this);
            if (!dir.exists()) dir.mkdirs();
            File f = new File(dir, "doc-" + System.currentTimeMillis() + ".jpg");
            cameraOut = DocFileProvider.uriFor(this, f);
            Intent cam = new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
            cam.putExtra(MediaStore.EXTRA_OUTPUT, cameraOut);
            cam.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
            startActivityForResult(cam, REQ_CAM);
            return true;
        } catch (Throwable t) {
            say("camera: " + t);
            cameraOut = null;
            return false;                 // مفيش كاميرا؟ بنفتح منتقي الملفات بدالها
        }
    }

    /** منتقي الملفات: صور وPDF، وأكتر من ملف في المرة. */
    private boolean startPicker() {
        try {
            Intent pick = new Intent(Intent.ACTION_GET_CONTENT);
            pick.addCategory(Intent.CATEGORY_OPENABLE);
            pick.setType("*/*");
            pick.putExtra(Intent.EXTRA_MIME_TYPES, new String[] { "image/*", "application/pdf" });
            pick.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
            startActivityForResult(pick, REQ_PICK);
            return true;
        } catch (Throwable t) {
            say("picker: " + t);
            if (filePick != null) { filePick.onReceiveValue(null); filePick = null; }
            Toast.makeText(this, "مش لاقي منتقي ملفات على الجهاز", Toast.LENGTH_SHORT).show();
            return false;
        }
    }

    /** رجع من الكاميرا أو من منتقي الملفات: بنسلّم الصفحة الملفات اللي اختارها. */
    @Override protected void onActivityResult(int req, int res, Intent data) {
        if (req == REQ_BATT) { permNext(); return; }   // رجع من شاشة البطارية/المنبّهات: كمّل
        if (req != REQ_PICK && req != REQ_CAM) { super.onActivityResult(req, res, data); return; }
        ValueCallback<Uri[]> cb = filePick;
        filePick = null;
        if (cb == null) { cameraOut = null; return; }
        if (res != RESULT_OK) { cb.onReceiveValue(null); cameraOut = null; return; }
        if (req == REQ_CAM) {
            Uri shot = cameraOut;
            cameraOut = null;
            cb.onReceiveValue(shot == null ? null : new Uri[] { shot });
            return;
        }
        List<Uri> out = new ArrayList<>();
        if (data != null) {
            ClipData cd = data.getClipData();
            if (cd != null) {
                for (int i = 0; i < cd.getItemCount(); i++) { Uri u = cd.getItemAt(i).getUri(); if (u != null) out.add(u); }
            } else if (data.getData() != null) out.add(data.getData());
        }
        cb.onReceiveValue(out.isEmpty() ? null : out.toArray(new Uri[0]));
    }

    /**
     * Back walks the app's own screens first. In the middle of a video it leaves fullscreen instead of
     * leaving the app, and only on the home screen does it ask for a second press within two seconds.
     */
    @Override public void onBackPressed() {
        if (fullscreen) { applyFullscreen(false); return; }
        if (web == null || dead) { exitOrAsk(); return; }
        // ١) أي حاجة مفتوحة جوه البرنامج (شيت/نافذة/عارض) بتتقفل الأول: البرنامج بيقول بنفسه
        //    لو عرف يتصرف (window.__mhBack بيرجع true). ٢) وبعدها رجوع في تاريخ الشاشات.
        //    ٣) وعلى الرئيسية مفيش حاجة → خروج بضغطة تانية في خلال ثانيتين.
        try {
            web.evaluateJavascript("(function(){try{return !!(window.__mhBack&&window.__mhBack())}catch(e){return false}})()",
                value -> {
                    if ("true".equals(value)) return;
                    if (web != null && !dead && web.canGoBack()) { web.goBack(); return; }
                    exitOrAsk();
                });
        } catch (Throwable t) {
            if (web.canGoBack()) { web.goBack(); return; }
            exitOrAsk();
        }
    }

    /** مفيش حاجة يرجعلها: ضغطة تانية في خلال ثانيتين بتقفل التطبيق */
    private void exitOrAsk() {
        long now = System.currentTimeMillis();
        if (now - lastBack < 2000) { finishAndClose(); return; }
        lastBack = now;
        Toast.makeText(this, "اضغط مرة تانية للخروج", Toast.LENGTH_SHORT).show();
    }

    /** closing means closing: nothing of the UI is left behind, only the reminder service stays */
    private void finishAndClose() {
        if (web != null) go("about:blank");
        if (Build.VERSION.SDK_INT >= 21) finishAndRemoveTask(); else finish();
    }

    /** the system bars go away and the screen turns with the phone while a video is playing */
    /**
     * النوتش: من غير السطر ده، النافذة مابتتمددش جوه منطقة القطع، فالفيديو بيقف عند
     * النوتش ويسيب سواد حواليه حتى وهو «ملء الشاشة». ALWAYS على أندرويد ١١+ وSHORT_EDGES قبلها.
     */
    private void setCutout(boolean on) {
        try {
            if (Build.VERSION.SDK_INT >= 28) {
                WindowManager.LayoutParams lp = getWindow().getAttributes();
                lp.layoutInDisplayCutoutMode = on
                    ? (Build.VERSION.SDK_INT >= 30 ? WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS
                                                   : WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES)
                    : WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_DEFAULT;
                getWindow().setAttributes(lp);
            }
        } catch (Throwable t) { say("cutout: " + t); }
    }

    private void applyFullscreen(boolean on) {
        fullscreen = on;
        try {
            if (on) {
                setCutout(true);
                getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                setRequestedOrientation(android.content.pm.ActivityInfo.SCREEN_ORIENTATION_SENSOR);
                if (Build.VERSION.SDK_INT >= 30) {
                    getWindow().setDecorFitsSystemWindows(false);
                    WindowInsetsController c = getWindow().getInsetsController();
                    if (c != null) { c.hide(android.view.WindowInsets.Type.systemBars()); c.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE); }
                } else {
                    getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                        | View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_LAYOUT_STABLE);
                }
            } else {
                setCutout(false);
                getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                setRequestedOrientation(android.content.pm.ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED);
                if (Build.VERSION.SDK_INT >= 30) {
                    getWindow().setDecorFitsSystemWindows(true);
                    WindowInsetsController c = getWindow().getInsetsController();
                    if (c != null) c.show(android.view.WindowInsets.Type.systemBars());
                } else {
                    getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_VISIBLE);
                }
                applyTheme(dark);      // the bars get their colours back
            }
        } catch (Throwable t) { say("fullscreen: " + t); }
    }

    @Override protected void onDestroy() {
        // الحاجز الأول: من هنا ورايح مفيش أي كود بيلمس الشاشة، حتى لو الشبكة بلّغت بعد كده
        dead = true;
        // والشبكة نفسها بتتشال: من غير السطر ده onAvailable/onLost بيفضلوا بينادوا نشاط ميت
        try {
            if (netcb != null) {
                ConnectivityManager cm = (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
                if (cm != null) cm.unregisterNetworkCallback(netcb);
            }
        } catch (Throwable t) { say("network callback off: " + t); }
        netcb = null;
        // the WebView holds the activity, the interfaces hold the activity, and the watchdog holds the
        // activity for nine more seconds: all of it goes, or the process stays up with nothing on screen
        try { ui.removeCallbacksAndMessages(null); } catch (Throwable ignored) { }
        try {
            WebView w = web;
            if (w != null) {
                w.stopLoading();
                w.setWebChromeClient(null);
                w.setWebViewClient(null);
                w.removeJavascriptInterface("MHLocation");
                w.removeJavascriptInterface("MHToken");
                w.removeJavascriptInterface("MHTheme");
                w.removeJavascriptInterface("MHNotify");
                w.removeJavascriptInterface("MHPlayer");
                w.loadUrl("about:blank");
                if (w.getParent() instanceof ViewGroup) ((ViewGroup) w.getParent()).removeView(w);
                w.destroy();
            }
        } catch (Throwable t) { say("destroy: " + t); }
        web = null;
        super.onDestroy();
    }

    /** the video and photo viewer: the page asks for the screen, the shell gives it and takes it back */
    /**
     * المواعيد والتذكيرات من ناحية الصفحة: الحفظ بقى على الفون الأول.
     * الصفحة بتحفظ محليًا (البرنامج شغال أو مقفول، فيه نت أو مفيش) والمنبّه بيتحجز في نفس اللحظة،
     * وبعدين بيتبعت للسيرفر في أول لفة تنجح.
     */
    /** إعادة حجز المنبّهات من القايمة المدمجة: آخر قايمة من السيرفر + اللي على الفون + مواقيت الصلاة */
    private void bookNow() {
        try { AlarmScheduler.schedule(this, new JSONArray(AlarmScheduler.cached(this))); }
        catch (Throwable t) { Crash.note(this, "bookNow: " + t); }
    }

    private class Alarms {
        @JavascriptInterface public boolean supported() { return true; }

        /**
         * يحفظ/يعدّل موعد أو تذكير على الفون ويرجّع المعرّف (بيبدأ بـlocal- لو لسه مرفوعش).
         * queue=true لما الحفظ يحصل والسيرفر مش راد (بيتحفظ في طابور الرفع)،
         * وfalse لما السيرفر يكون حفظه خلاص (بنحفظ نسخة محلية للمنبّه بس، من غير طابور).
         */
        @JavascriptInterface public String save(final String kind, final String json, final boolean queue) {
            try {
                JSONObject f = new JSONObject(json == null ? "{}" : json);
                String id = f.optString("id", "");
                JSONObject row = LocalStore.save(MainActivity.this, kind, id, f, queue);
                bookNow();
                return row.optString("id", "");
            } catch (Throwable t) { say("alarms save: " + t); return ""; }
        }

        @JavascriptInterface public void remove(final String kind, final String id, final boolean queue) {
            try { LocalStore.remove(MainActivity.this, kind, id, queue); bookNow(); }
            catch (Throwable t) { say("alarms remove: " + t); }
        }

        /** اللي على الفون، عشان الشاشة ترسم من غير ما تستنى السيرفر */
        @JavascriptInterface public String list(final String kind) {
            try { return LocalStore.list(MainActivity.this, kind).toString(); } catch (Throwable t) { return "[]"; }
        }

        @JavascriptInterface public int pending() { return LocalStore.pending(MainActivity.this); }
        @JavascriptInterface public int lost() { return LocalStore.lostCount(MainActivity.this); }

        /** مزامنة فورية بعد أي حفظ: لو النت موجود بترفع على طول بدل ما تستنى اللفة الجاية */
        @JavascriptInterface public void syncNow() {
            final android.content.Context app = getApplicationContext();
            new Thread(() -> {
                try {
                    String base = Prefs.of(app).getString("base", "");
                    String token = Prefs.of(app).getString("token", "");
                    Sync.round(app, base, token);
                    bookNow();
                } catch (Throwable t) { Crash.note(app, "syncNow: " + t); }
            }).start();
        }
    }

    /** «افحص الودجت»: الشاشة بتطلب الفحص، والشل بيرجّع النتيجة نص JSON بيتعرض على الشاشة */
    private class WidgetBridge {
        @JavascriptInterface public String probe() {
            try { return WidgetProbe.run(MainActivity.this); }
            catch (Throwable t) { return "{\"ok\":false,\"lines\":[\"الفحص وقع: " + t.getClass().getName() + "\"]}"; }
        }
    }

    private class Player {
        /**
         * المشغّل الأصلي: الصفحة بتادي الرابط الموقّع والاسم، وVLC بيفتح الفيلم بدل <video>.
         * بيرجع true لو الشل فتحه، فالصفحة تعرف إنها مش محتاجة تشغّل حاجة بنفسها.
         */
        @JavascriptInterface public boolean play(final String streamUrl, final String title, final long startMs) {
            if (streamUrl == null || streamUrl.isEmpty()) return false;
            runOnUiThread(() -> {
                if (dead) return;
                try {
                    Intent i = new Intent(MainActivity.this, PlayerActivity.class);
                    i.putExtra(PlayerActivity.EXTRA_URL, streamUrl.startsWith("http") ? streamUrl : base + streamUrl);
                    i.putExtra(PlayerActivity.EXTRA_TITLE, title == null ? "" : title);
                    i.putExtra(PlayerActivity.EXTRA_START, startMs);
                    i.putExtra(PlayerActivity.EXTRA_NEXT, nextStream);
                    startActivity(i);
                } catch (Throwable t) { say("player: " + t); }
            });
            return true;
        }

        /** الصفحة بتقول مين الملف اللي بعده في نفس الفولدر، عشان المشغّل يكمّل لوحده */
        @JavascriptInterface public void queue(final String streamUrl) { nextStream = streamUrl == null ? "" : streamUrl; }

        @JavascriptInterface public void enter() { runOnUiThread(() -> applyFullscreen(true)); }
        @JavascriptInterface public void exit() { runOnUiThread(() -> applyFullscreen(false)); }
        @JavascriptInterface public boolean fullscreen() { return fullscreen; }

        /** a vertical swipe on the right half of the picture: brightness, in the usual player way */
        @JavascriptInterface public void brightness(final float delta) {
            runOnUiThread(() -> {
                try {
                    WindowManager.LayoutParams lp = getWindow().getAttributes();
                    lp.screenBrightness = Math.max(0.02f, Math.min(1f, (lp.screenBrightness < 0 ? 0.5f : lp.screenBrightness) + delta));
                    getWindow().setAttributes(lp);
                } catch (Throwable t) { say("brightness: " + t); }
            });
        }

        /** and on the left half: the phone's own media volume */
        @JavascriptInterface public void volume(final int steps) {
            runOnUiThread(() -> {
                try {
                    AudioManager am = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
                    if (am != null) am.adjustStreamVolume(AudioManager.STREAM_MUSIC, steps > 0 ? AudioManager.ADJUST_RAISE : AudioManager.ADJUST_LOWER, AudioManager.FLAG_SHOW_UI);
                } catch (Throwable t) { say("volume: " + t); }
            });
        }
    }

    /**
     * Notifications in the shell. A WebView has no Notification API at all, so the page used to decide
     * it was in an unsupported browser and the card said so. Here the page asks the shell instead, and
     * the reminders come from ReminderService the way Android delivers them, not from web push.
     */
    private class Notify {
        @JavascriptInterface public boolean supported() { return true; }
        /** "on" only when the switch is on AND Android itself will let a notification through */
        @JavascriptInterface public String state() {
            if (!Prefs.of(MainActivity.this).getBoolean("notify_on", false)) return "off";
            if (!notificationsAllowed()) return "blocked";
            // "on" used to mean "the switch is on and Android would allow it", which stayed true while
            // the service itself was dead and nothing was ever asked of the server
            return ReminderService.RUNNING ? "on" : "stalled";
        }

        /** the whole chain in one line for the التنبيهات card: service, permission, last round, answer */
        @JavascriptInterface public String diag() {
            try {
                SharedPreferences p = Prefs.of(MainActivity.this);
                boolean live = ReminderService.LAST_AT > 0;
                JSONObject o = new JSONObject();
                o.put("run", ReminderService.RUNNING);
                o.put("perm", hasNotifPermission());
                o.put("allowed", notificationsAllowed());
                o.put("on", p.getBoolean("notify_on", false));
                o.put("start", live ? ReminderService.STARTED_AT : 0);
                o.put("at", live ? ReminderService.LAST_AT : p.getLong("poll_at", 0));
                o.put("ok", live && ReminderService.LAST_OK > 0 ? ReminderService.LAST_OK : p.getLong("poll_ok", 0));
                o.put("code", live ? ReminderService.LAST_CODE : p.getInt("poll_code", 0));
                o.put("n", live ? ReminderService.LAST_N : p.getInt("poll_n", 0));
                o.put("err", live ? ReminderService.LAST_ERR : p.getString("poll_err", ""));
                o.put("base", live ? ReminderService.LAST_BASE : p.getString("poll_base", ""));
                o.put("fails", live ? ReminderService.LAST_FAILS : p.getInt("poll_fails", 0));
                // ليه وقفت: توكن مرفوض (وبأي سبب) / حساب مقفول / جهاز اتشال — الكارت بيقولها بالعربي
                o.put("reason", live ? ReminderService.LAST_REASON : p.getString("poll_reason", ""));
                o.put("auth", live ? ReminderService.STOPPED : p.getString("poll_stopped", ""));
                o.put("mint", live ? ReminderService.LAST_MINT : p.getString("poll_mint", ""));
                // أي عنوان اتجرب ونتيجته، والموبايل على شبكة ولا لأ — عشان «مفيش نت» ما تتقالش غلط
                o.put("tries", live ? ReminderService.LAST_TRIES : p.getString("poll_tries", ""));
                o.put("net", live ? ReminderService.LAST_NET : p.getBoolean("poll_net", true));
                // قناة التذكيرات نفسها: أهميتها من أندرويد، مش من عندنا
                int imp = -1;
                try {
                    NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
                    if (nm != null && Build.VERSION.SDK_INT >= 26) {
                        NotificationChannel ch = nm.getNotificationChannel(ReminderService.CHANNEL);
                        imp = ch == null ? 99 : ch.getImportance();
                    }
                } catch (Throwable ignored) { }
                o.put("ch", imp);
                // سجل آخر المنبّهات: المحجوز ووقت وصوله الفعلي — ده اللي بيخلي «وصل متأخر»
                // يتقاس بالدقيقة بدل التخمين
                try { o.put("fires", new JSONArray(p.getString("fire_log", "[]"))); }
                catch (Throwable ignored) { o.put("fires", new JSONArray()); }
                // التنبيه قبل الأذان بكام دقيقة: الكارت بيقولها جنب وقت المنبّه عشان «١١:٤٨»
                // ماتتقراش كأنها وقت الصلاة
                try { o.put("prayer_lead", p.getInt("prayer_lead", 0)); o.put("prayer_remind", p.getBoolean("prayer_remind", false)); } catch (Throwable ignored) { }
                try { o.put("alarms", new JSONObject(AlarmScheduler.state(MainActivity.this))); }
                catch (Throwable ignored) { }
                o.put("exact", AlarmScheduler.exactAllowed(MainActivity.this));
                o.put("batt", ReminderService.batteryOk(MainActivity.this));
                // الشركة المصنّعة بتحدد خطوات إعدادات البطارية والتشغيل التلقائي في دليل أول تشغيل
                String mfr = Build.MANUFACTURER == null ? "" : Build.MANUFACTURER.toLowerCase();
                o.put("mfr", mfr);
                // الدليل بيتعرض لوحده مرة واحدة بعد التركيب لحد ما يقفله
                o.put("guide", !p.getBoolean("guide_done", false));
                return o.toString();
            } catch (Throwable t) { say("diag: " + t); return "{}"; }
        }
        /** اتقفل دليل أول تشغيل: مش هيتعرض لوحده تاني، بس زرار «دليل التشغيل» في الكارت لسه بيفتحه */
        @JavascriptInterface public void guideDone() {
            try { Prefs.of(MainActivity.this).edit().putBoolean("guide_done", true).apply(); }
            catch (Throwable ignored) { }
        }

        /** فتح شاشة الإعدادات الصح للعطل اللي على الكارت: إذن الإشعارات، البطارية، أو التطبيق نفسه */
        @JavascriptInterface public void settings(String kind) {
            runOnUiThread(() -> {
                try {
                    Intent i;
                    String k = kind == null ? "app" : kind;
                    if (k.equals("notif")) {
                        i = new Intent(android.provider.Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                            .putExtra(android.provider.Settings.EXTRA_APP_PACKAGE, getPackageName());
                        if (Build.VERSION.SDK_INT >= 26) i.putExtra("android.provider.extra.APP_PACKAGE", getPackageName());
                    } else if (k.equals("channel")) {
                        // قناة التذكيرات نفسها: لو أندرويد كتمها، ده المكان اللي بيتفتح منها
                        if (Build.VERSION.SDK_INT >= 26) {
                            i = new Intent(android.provider.Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS)
                                .putExtra(android.provider.Settings.EXTRA_APP_PACKAGE, getPackageName())
                                .putExtra(android.provider.Settings.EXTRA_CHANNEL_ID, ReminderService.CHANNEL);
                        } else {
                            i = new Intent(android.provider.Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                                .putExtra(android.provider.Settings.EXTRA_APP_PACKAGE, getPackageName());
                        }
                    } else if (k.equals("battery")) {
                        i = new Intent(android.provider.Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS);
                    } else {
                        i = new Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                            android.net.Uri.parse("package:" + getPackageName()));
                    }
                    i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    startActivity(i);
                } catch (Throwable t) { say("settings refused: " + t); }
            });
        }

        @JavascriptInterface public void enable() {
            runOnUiThread(() -> {
                Prefs.of(MainActivity.this).edit().putBoolean("notify_on", true).putBoolean("notify_decided", true).apply();
                if (!hasNotifPermission()) {
                    // Android 13 and later: without this the notification is dropped without a word
                    if (Build.VERSION.SDK_INT >= 33) requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, 10);
                }
                startReminders();
            });
        }
        @JavascriptInterface public void disable() {
            runOnUiThread(() -> {
                Prefs.of(MainActivity.this).edit().putBoolean("notify_on", false).putBoolean("notify_decided", true).apply();
                try { stopService(new Intent(MainActivity.this, ReminderService.class)); } catch (Throwable t) { say("notify disable: " + t); }
            });
        }
        /** المنبّهات: كام محجوز، وأول واحد إمتى، وهل دقيق، والبطرية مسموحة ولا لأ */
        @JavascriptInterface public String alarms() { return AlarmScheduler.state(MainActivity.this); }

        /** قفل البصمة: متاح؟ شغال؟ — والتبديل من شاشة الحساب */
        @JavascriptInterface public boolean bioSupported() { return BiometricGate.supported(MainActivity.this); }
        @JavascriptInterface public boolean bioOn() { return BiometricGate.enabled(MainActivity.this); }
        @JavascriptInterface public void bioSet(final boolean on) {
            runOnUiThread(() -> {
                if (on) {
                    // أول ما يفعّله: بصمة واحدة عشان يتأكد إنها شغالة، وبعدها بيتسجل
                    BiometricGate.prompt(MainActivity.this, getString(R.string.lock_title), getString(R.string.lock_setting_sub),
                        () -> runOnUiThread(() -> { Prefs.of(MainActivity.this).edit().putBoolean(BiometricGate.PREF, true).apply(); unlocked = true; say("bio on"); }),
                        () -> runOnUiThread(() -> say("bio enable cancelled")));
                } else {
                    Prefs.of(MainActivity.this).edit().putBoolean(BiometricGate.PREF, false).apply();
                    unlocked = true;
                    if (lockView != null) { try { root.removeView(lockView); } catch (Throwable ignored) { } lockView = null; }
                }
            });
        }

        /** إذن المنبّهات الدقيقة (أندرويد ١٢+): من غيره المنبّه بييجي متأخر دقايق */
        @JavascriptInterface public void askExact() {
            runOnUiThread(() -> {
                if (Build.VERSION.SDK_INT < 31) return;
                try {
                    startActivity(new Intent(android.provider.Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM,
                        android.net.Uri.parse("package:" + getPackageName())));
                } catch (Throwable t) { say("askExact: " + t); }
            });
        }

        /** البطارية: يستثني البرنامج من تحسين البطارية، وإلا أندرويد بيقفل الخدمة في صمت */
        @JavascriptInterface public void askBattery() {
            runOnUiThread(() -> {
                try {
                    Intent i = new Intent(android.provider.Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
                        android.net.Uri.parse("package:" + getPackageName()));
                    startActivity(i);
                } catch (Throwable t) { say("askBattery: " + t); }
            });
        }

        /** إعادة حجز المنبّهات من آخر قايمة، عشان فتح البرنامج يصلّح أي حاجة ضاعت */
        @JavascriptInterface public void reschedule() {
            final Context app = MainActivity.this.getApplicationContext();
            new Thread(() -> { AlarmScheduler.reschedule(app); say("alarms: " + AlarmScheduler.state(app)); }).start();
        }

        /** answers with what actually happened, so the page never claims a notification it did not send */
        @JavascriptInterface public String test() {
            // called on the bridge thread and answered there: posting to the UI thread would return
            // before the notification was even attempted, and the page would get a guess instead
            return notifyTest();
        }
    }

    private boolean hasNotifPermission() {
        return Build.VERSION.SDK_INT < 33 || checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED;
    }

    /** Android's own answer, not ours: the app switch, the system switch, and the channel's importance */
    private boolean notificationsAllowed() {
        try {
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return false;
            if (!hasNotifPermission()) return false;
            if (!nm.areNotificationsEnabled()) return false;
            if (Build.VERSION.SDK_INT >= 26) {
                NotificationChannel ch = nm.getNotificationChannel(ReminderService.CHANNEL);
                return ch == null || ch.getImportance() != NotificationManager.IMPORTANCE_NONE;
            }
            return true;
        } catch (Throwable t) { say("notify allowed: " + t); return false; }
    }

    /**
     * تجربة الإشعار: بيتحجز منبّه بعد ٥ ثواني، والمنبّه بينزّل إشعار من نفس القناة اللي التذكيرات
     * بتستخدمها. ليه ٥ ثواني ومش على طول؟ عشان يقدر يقفل البرنامج ويشوفه وهو مقفول — التجربة
     * الفورية بتنجح حتى لو المنبّهات مكسورة، فمابتفرّقش بين عطل القناة وعطل السلسلة.
     */
    private String notifyTest() {
        try {
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return "no_service";
            if (!hasNotifPermission()) return "no_perm";
            if (!nm.areNotificationsEnabled()) return "blocked";
            if (Build.VERSION.SDK_INT >= 26) {
                NotificationChannel ch = new NotificationChannel(ReminderService.CHANNEL, getString(R.string.rem_channel), NotificationManager.IMPORTANCE_HIGH);
                ch.setShowBadge(true);
                nm.createNotificationChannel(ch);
                NotificationChannel existing = nm.getNotificationChannel(ReminderService.CHANNEL);
                if (existing != null && existing.getImportance() == NotificationManager.IMPORTANCE_NONE) return "channel_off";
            }
            long when = System.currentTimeMillis() + 5000;
            Intent fire = new Intent(this, AlarmReceiver.class).setAction(AlarmReceiver.ACTION)
                .putExtra("key", "test:" + when)
                .putExtra("title", "Megahed's Home")
                .putExtra("body", "تجربة: التنبيهات شغالة")
                .putExtra("url", "/#/account")
                .putExtra("at", when);
            PendingIntent pi = PendingIntent.getBroadcast(this, 4713, fire,
                PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0));
            AlarmManager am = (AlarmManager) getSystemService(Context.ALARM_SERVICE);
            if (am == null) return "no_service";
            try {
                if (AlarmScheduler.exactAllowed(this)) am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, when, pi);
                else am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, when, pi);
            } catch (SecurityException e) {
                am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, when, pi);
            }
            say("notify test scheduled +5s");
            return "sent";
        } catch (Throwable t) { say("notify test: " + t); return "error"; }
    }

    /** The page says which theme is showing, so the shell's own bands follow it. */
    private class Theme {
        @JavascriptInterface public void set(final String mode) {
            final boolean d = "dark".equals(mode);
            runOnUiThread(() -> { if (d != dark) applyTheme(d); });
        }
        @JavascriptInterface public String get() { return dark ? "dark" : "light"; }
    }

    /** The web app hands over its device token once, so the reminder service can ask without a browser. */

    /** العنوان اللي التطبيق واقف عليه دلوقتي، وحالة كل عنوان — بتتعرض في الإعدادات */
    private class ShellInfo {
        @JavascriptInterface public String origin() { return base == null ? "" : base; }
        @JavascriptInterface public String codes() { return lastCodes == null ? "" : lastCodes; }
        /** أنهي نسخة من التطبيق شغالة دلوقتي: رقم البناء والكوميت — عشان أي شكوى تبقى على نسخة معروفة */
        @JavascriptInterface public String build() { return BuildInfo.CODE + " · " + BuildInfo.ID; }
    }

    /**
     * تنزيل ملف من البرنامج على تليفونه: DownloadManager بتاع أندرويد، مش blob في الـWebView.
     * الملفات محمية بتوكن الجهاز، والـDownloadManager مالوش علاقة بكوكيز الويب ڤيو، فبنبعت
     * نفس التوكن في الهيدر. التنزيل بيكمل والبرنامج مقفول، وبيبان في شريط الإشعارات وفي مجلد
     * التنزيلات — وده اللي كان ناقص لما حب ينزّل فيديو على تليفونه.
     */
    private class Download {
        @JavascriptInterface public boolean supported() { return true; }

        @JavascriptInterface public String save(String url, String name) {
            try {
                if (url == null || url.isEmpty()) return "error:مفيش رابط";
                String abs = url.startsWith("http") ? url : base + url;
                String file = safeName(name, abs);
                DownloadManager.Request r = new DownloadManager.Request(Uri.parse(abs));
                String tok = Prefs.of(MainActivity.this).getString("token", "");
                if (!tok.isEmpty()) r.addRequestHeader("Authorization", "Bearer " + tok);
                r.setTitle(file);
                r.setDescription("من Megahed's Home");
                r.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
                r.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, file);
                r.setAllowedOverMetered(true);
                DownloadManager dm = (DownloadManager) getSystemService(Context.DOWNLOAD_SERVICE);
                if (dm == null) return "error:مفيش مدير تنزيل";
                long id = dm.enqueue(r);
                return "queued:" + id;
            } catch (Throwable t) { return "error:" + t; }
        }

        /** اسم نضيف: مفيش مسارات ولا حروف تكسر اسم الملف، ولو الاسم فاضي بناخده من الرابط */
        private String safeName(String name, String url) {
            String n = name == null ? "" : name.trim().replaceAll("[\\\\/:*?\"<>|]", "_");
            if (n.isEmpty()) {
                String tail = url.substring(url.lastIndexOf('/') + 1);
                n = tail.isEmpty() ? "download" : tail;
            }
            return n.length() > 80 ? n.substring(n.length() - 80) : n;
        }
    }

    private class Token {
        @JavascriptInterface public String get() { return Prefs.of(MainActivity.this).getString("token", ""); }
        /** the page signed out: the phone forgets the token and the reminders stop asking with it */
        @JavascriptInterface public void clear() {
            runOnUiThread(() -> {
                Prefs.of(MainActivity.this).edit().remove("token").apply();
                try { stopService(new Intent(MainActivity.this, ReminderService.class)); } catch (Throwable t) { say("token clear: " + t); }
            });
        }
        @JavascriptInterface public void set(final String t) {
            if (t == null || t.isEmpty()) return;
            runOnUiThread(() -> {
                SharedPreferences p = Prefs.of(MainActivity.this);
                p.edit().putString("token", t).putString("base", base).apply();
                autoEnableOnFirstSignIn();
                startReminders();
            });
        }
    }

    /**
     * التحديث من جوّه التطبيق. الشاشة بتقرا الحالة (رقم البناء الحالي واللي على السيرفر)، ولو فيه
     * أحدث بتضغط زرار، والشل بينزّل الملف ويسلّمه لمسطّب أندرويد.
     */
    private class UpdaterBridge {
        @JavascriptInterface public String state() { return Updater.state(); }
        @JavascriptInterface public String check() {
            new Thread(() -> { Updater.check(MainActivity.this.getApplicationContext()); say("update: " + Updater.state()); }).start();
            return Updater.state();
        }
        @JavascriptInterface public String install() {
            final String r = Updater.install(MainActivity.this);
            say("update install: " + r);
            return r;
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
