package eg.megahed.home;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.content.res.ColorStateList;
import android.content.SharedPreferences;
import android.content.pm.ActivityInfo;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.Gravity;
import android.view.SurfaceHolder;
import android.view.SurfaceView;
import android.view.View;
import android.view.WindowManager;
import android.view.WindowInsetsController;
import android.widget.FrameLayout;
import android.widget.ImageButton;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.SeekBar;
import android.widget.TextView;

import org.videolan.libvlc.LibVLC;
import org.videolan.libvlc.Media;
import org.videolan.libvlc.MediaPlayer;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/**
 * المشغّل الأصلي: فيلم أو أغنية من MiniDLNA بيتفتح في VLC جوه التطبيق، مش في <video> الويب فيو
 * اللي بيرفض mkv وكل حاجة مش h264.
 *
 * الرابط اللي بيوصله رابط ستريم موقّع (/api/media/stream/:id?t=...) — مالوش علاقة بالكوكي، لأن
 * libVLC مالوش جرة كوكيز. الرابط ده بيتبعت من الصفحة عبر MHPlayer.play().
 *
 * اللي بيعمله: صورة كاملة، أفقي للفيديو، تشغيل/إيقاف، تقديم وتأخير ١٠ ثواني، شريط تقدّم، سرعة،
 * صوت وترجمة، سطوع بالسحب يمين/شمال، الشاشة مابتقفلش، وموقع كل ملف محفوظ عشان يكمّل من مكانه.
 */
public class PlayerActivity extends Activity {
    static final String EXTRA_URL = "url", EXTRA_TITLE = "title", EXTRA_START = "start", EXTRA_NEXT = "next";
    private LibVLC libvlc;
    private MediaPlayer player;
    private SurfaceView surface;
    private View controls, topBar;
    private TextView title, clock, btnSpeed;
    private ImageButton btnPlay;
    private SeekBar bar;
    private boolean seeking = false;
    private long seekStart = 0, seekTo = 0, lastTap = 0;
    private TextView hint;
    private FrameLayout root;
    private android.os.Handler hideHandler;
    private Runnable hintRunnable, hideRunnable;
    private boolean playing = true, audioOnly = false, controlsShown = true;
    private String url = "", name = "", next = "";
    private long startMs = 0;
    private float brightnessBase = -1f;
    private float downX = 0, downY = 0;
    private long downAt = 0;

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        Intent i = getIntent();
        url = i.getStringExtra(EXTRA_URL);
        name = i.getStringExtra(EXTRA_TITLE);
        next = i.getStringExtra(EXTRA_NEXT);
        startMs = i.getLongExtra(EXTRA_START, 0);
        if (url == null || url.isEmpty()) { finish(); return; }

        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        if (Build.VERSION.SDK_INT >= 27) setTurnScreenOn(true);
        // ملء الشاشة الحقيقي: الشرائط تختفي، والنافذة تتمدد جوه منطقة النوتش
        try {
            if (Build.VERSION.SDK_INT >= 30) {
                getWindow().setDecorFitsSystemWindows(false);
                WindowInsetsController c = getWindow().getInsetsController();
                if (c != null) { c.hide(android.view.WindowInsets.Type.systemBars()); c.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE); }
            } else {
                getWindow().getDecorView().setSystemUiVisibility(android.view.View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                    | android.view.View.SYSTEM_UI_FLAG_FULLSCREEN | android.view.View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | android.view.View.SYSTEM_UI_FLAG_LAYOUT_STABLE);
            }
            if (Build.VERSION.SDK_INT >= 28) {
                WindowManager.LayoutParams lp = getWindow().getAttributes();
                lp.layoutInDisplayCutoutMode = Build.VERSION.SDK_INT >= 30
                    ? WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS
                    : WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
                getWindow().setAttributes(lp);
            }
        } catch (Throwable ignored) { }

        // الأساس: VLC في نص الشاشة، والأزرار فوقه، والخلفية سودا
        root = new FrameLayout(this);
        root.setBackgroundColor(Color.BLACK);
        surface = new SurfaceView(this);
        surface.getHolder().addCallback(new SurfaceHolder.Callback() {
            @Override public void surfaceCreated(SurfaceHolder h) { if (player != null) player.getVLCVout().setVideoSurface(h.getSurface(), h); }
            @Override public void surfaceChanged(SurfaceHolder h, int f, int w, int hh) { if (player != null) player.getVLCVout().setWindowSize(w, hh); }
            @Override public void surfaceDestroyed(SurfaceHolder h) { if (player != null) player.getVLCVout().detachViews(); }
        });
        root.addView(surface, new FrameLayout.LayoutParams(-1, -1));

        // الشريط فوق: الاسم والساعة والسرعة، بزجاج أزرق مناسب للفيديو الأسود.
        LinearLayout topRow = new LinearLayout(this);
        topRow.setOrientation(LinearLayout.HORIZONTAL);
        topRow.setGravity(Gravity.CENTER_VERTICAL);
        topRow.setPadding(dp(16), dp(28), dp(16), dp(10));
        title = new TextView(this);
        title.setText(name == null ? "" : name);
        title.setTextColor(Color.WHITE);
        title.setTextSize(16f);
        title.setSingleLine(true);
        title.setLayoutParams(new LinearLayout.LayoutParams(0, -2, 1f));
        clock = new TextView(this);
        clock.setTextColor(Color.WHITE);
        clock.setTextSize(13f);
        clock.setGravity(Gravity.CENTER_VERTICAL);
        btnSpeed = new TextView(this);
        btnSpeed.setText("١×");
        btnSpeed.setTextColor(Color.WHITE);
        btnSpeed.setTextSize(12f);
        btnSpeed.setGravity(Gravity.CENTER);
        btnSpeed.setBackgroundResource(R.drawable.pbtn);
        btnSpeed.setLayoutParams(buttonLayoutParams());
        btnSpeed.setOnClickListener(v -> speedMenu());
        topRow.addView(title);
        topRow.addView(clock);
        topRow.addView(btnSpeed);
        topBar = glassBar(topRow);
        root.addView(topBar, new FrameLayout.LayoutParams(-1, -2, Gravity.TOP));
        watchAutoHide(title);
        watchAutoHide(clock);
        watchAutoHide(btnSpeed);

        // الشريط تحت: ٥ أزرار موحّدة، تقدّم رفيع، ووقت الميديا فوق.
        LinearLayout bar2 = new LinearLayout(this);
        bar2.setOrientation(LinearLayout.HORIZONTAL);
        bar2.setGravity(Gravity.CENTER_VERTICAL);
        bar2.setPadding(dp(8), dp(4), dp(8), dp(16));
        LinearLayout back10 = skipButton(R.drawable.ic_p_caret_double_left, "١٠", "رجوع ١٠ ثواني", -10000);
        btnPlay = iconButton(R.drawable.ic_p_pause, "إيقاف مؤقت", v -> toggle());
        LinearLayout fwd10 = skipButton(R.drawable.ic_p_caret_double_right, "١٠", "تقديم ١٠ ثواني", 10000);
        bar = new SeekBar(this);
        bar.setLayoutParams(new LinearLayout.LayoutParams(0, -2, 1f));
        bar.setMinimumWidth(dp(48));
        bar.setMinimumHeight(dp(24));
        bar.setPadding(dp(6), 0, dp(6), 0);
        bar.setThumbOffset(dp(6));
        bar.setProgressDrawable(getDrawable(R.drawable.pseek_track));
        bar.setThumb(getDrawable(R.drawable.pseek_thumb));
        ImageButton tracks = iconButton(R.drawable.ic_p_subtitles, "اختيار الصوت والترجمة", v -> tracksMenu());
        ImageButton exit = iconButton(R.drawable.ic_p_x, "خروج من المشغّل", v -> finish());
        bar2.addView(back10);
        bar2.addView(btnPlay);
        bar2.addView(fwd10);
        bar2.addView(bar);
        bar2.addView(tracks);
        bar2.addView(exit);
        controls = glassBar(bar2);
        root.addView(controls, new FrameLayout.LayoutParams(-1, -2, Gravity.BOTTOM));
        watchAutoHide(bar);

        setContentView(root);

        // اللمس: سحب أفقي = تقديم/تأخير، سحب رأسي (يمين الشاشة) = صوت، (شمالها) = سطوع،
        // لمسة واحدة = إظهار/إخفاء الشريط، ولمستين ورا بعض = تشغيل/إيقاف.
        surface.setOnTouchListener((v, e) -> {
            switch (e.getAction()) {
                case android.view.MotionEvent.ACTION_DOWN:
                    downX = e.getX(); downY = e.getY(); downAt = System.currentTimeMillis();
                    if (controlsShown) armHide();
                    brightnessBase = windowBrightness();
                    seeking = false; seekTo = 0;
                    try { seekStart = player == null ? 0 : player.getTime(); } catch (Throwable ignored) { seekStart = 0; }
                    return true;
                case android.view.MotionEvent.ACTION_MOVE: {
                    float dx = e.getX() - downX, dy = e.getY() - downY;
                    if (controlsShown) armHide();
                    int w = getResources().getDisplayMetrics().widthPixels;
                    if (Math.abs(dx) > dp(20) && Math.abs(dx) > Math.abs(dy)) {
                        // سحب أفقي: الشاشة كلها = دقيقتين تقديم/تأخير
                        seeking = true;
                        seekTo = Math.max(0, seekStart + (long) (dx / (float) w * 120000));
                        if (clock != null) clock.setText(fmt(seekTo));
                        long diff = seekTo - seekStart;
                        flash((diff >= 0 ? "+" : "−") + fmt(Math.abs(diff)) + "  ·  " + fmt(seekTo),
                            diff >= 0 ? R.drawable.ic_p_caret_double_right : R.drawable.ic_p_caret_double_left);
                        return true;
                    }
                    if (Math.abs(dy) > dp(20)) {
                        if (e.getX() > w / 2f) volumeBy(-dy / (float) getResources().getDisplayMetrics().heightPixels);
                        else setBrightness(brightnessBase + (-dy / (float) getResources().getDisplayMetrics().heightPixels));
                        return true;
                    }
                    return true;
                }
                case android.view.MotionEvent.ACTION_UP: {
                    boolean quick = System.currentTimeMillis() - downAt < 260;
                    boolean still = Math.abs(e.getX() - downX) < dp(12) && Math.abs(e.getY() - downY) < dp(12);
                    if (seeking) { try { if (player != null) player.setTime(seekTo); } catch (Throwable ignored) { } seeking = false; return true; }
                    if (quick && still) {
                        long now = System.currentTimeMillis();
                        if (now - lastTap < 300) { lastTap = 0; toggle(); }   // دبل كليك = تشغيل/إيقاف
                        else { lastTap = now; toggleControls(); }
                    }
                    return true;
                }
            }
            return false;
        });

        try {
            List<String> args = new ArrayList<>();
            args.add("--no-drop-late-frames"); args.add("--no-skip-frames");
            args.add("-vvv"); // لوج أقل: مش محتاجين تفاصيل كل فريم
            libvlc = new LibVLC(this, args);
            player = new MediaPlayer(libvlc);
        } catch (Throwable t) {
            android.util.Log.w("mh-vlc", "init failed", t);
            finish();
            return;
        }

        player.setEventListener(ev -> runOnUiThread(() -> {
            if (ev.type == MediaPlayer.Event.TimeChanged) {
                int total = (int) player.getLength(), cur = (int) player.getTime();
                if (total > 0) { bar.setMax(total); bar.setProgress(cur); }
                clock.setText(fmt(cur) + " / " + fmt(total));
            } else if (ev.type == MediaPlayer.Event.LengthChanged) {
                audioOnly = player.getVideoTrack() < 0;
                setRequestedOrientation(audioOnly ? ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED : ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE);
            } else if (ev.type == MediaPlayer.Event.EndReached) {
                savePos(0);
                if (next != null && !next.isEmpty()) { playNext(); } else { finish(); }
            } else if (ev.type == MediaPlayer.Event.EncounteredError) {
                android.util.Log.w("mh-vlc", "playback error: " + name);
                finish();
            }
        }));

        bar.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener() {
            @Override public void onProgressChanged(SeekBar s, int p, boolean fromUser) { if (fromUser && player != null) player.setTime(p); }
            @Override public void onStartTrackingTouch(SeekBar s) { }
            @Override public void onStopTrackingTouch(SeekBar s) { }
        });

        wireTimers();
        armHide();
        play(url, startMs);
    }

    private void play(String u, long at) {
        if (player == null) return;
        Media m = new Media(libvlc, Uri.parse(u));
        m.setHWDecoderEnabled(true, false);
        player.setMedia(m);
        m.release();
        player.getVLCVout().attachViews();
        player.play();
        if (at > 0) player.setTime(at);
        playing = true;
        if (btnPlay != null) setPlayIcon(true);
    }

    private void playNext() {
        String u = next;
        next = "";
        if (u == null || u.isEmpty()) { finish(); return; }
        wireTimers();
        armHide();
        play(u, 0);
    }

    private void toggle() {
        if (player == null) return;
        if (player.isPlaying()) { player.pause(); playing = false; setPlayIcon(false); }
        else { player.play(); playing = true; setPlayIcon(true); }
    }

    /** يظبط المؤقتات مرة واحدة بعد ما الأزرار تتبني */
    private void wireTimers() {
        if (hideHandler != null) {
            if (hintRunnable != null) hideHandler.removeCallbacks(hintRunnable);
            if (hideRunnable != null) hideHandler.removeCallbacks(hideRunnable);
        }
        hintRunnable = () -> {
            try { if (hint != null) hint.setVisibility(View.GONE); } catch (Throwable ignored) { }
        };
        hideRunnable = () -> {
            try {
                controlsShown = false;
                controls.setVisibility(View.GONE);
                topBar.setVisibility(View.GONE);
            } catch (Throwable ignored) { }
        };
    }

    private void toggleControls() {
        controlsShown = !controlsShown;
        controls.setVisibility(controlsShown ? View.VISIBLE : View.GONE);
        topBar.setVisibility(controlsShown ? View.VISIBLE : View.GONE);
        if (controlsShown) armHide();
        else if (hideHandler != null) hideHandler.removeCallbacks(hideRunnable);
    }

    /** الشريط يختفي لوحده بعد ٣ ثواني من غير لمس (زي أي مشغّل) */
    private void armHide() {
        try {
            if (hideRunnable == null) return;
            if (hideHandler == null) hideHandler = new android.os.Handler(android.os.Looper.getMainLooper());
            hideHandler.removeCallbacks(hideRunnable);
            hideHandler.postDelayed(hideRunnable, 3000);
        } catch (Throwable ignored) { }
    }

    /** زر موحّد، 36×36dp، بأيقونة Phosphor بدل الإيموجي. */
    private ImageButton iconButton(int icon, String description, View.OnClickListener action) {
        ImageButton button = new ImageButton(this);
        button.setImageResource(icon);
        button.setImageTintList(ColorStateList.valueOf(Color.WHITE));
        button.setScaleType(ImageView.ScaleType.CENTER);
        button.setBackgroundResource(R.drawable.pbtn);
        button.setPadding(0, 0, 0, 0);
        button.setContentDescription(description);
        button.setLayoutParams(buttonLayoutParams());
        button.setOnClickListener(action);
        watchAutoHide(button);
        return button;
    }

    private LinearLayout skipButton(int icon, String seconds, String description, long ms) {
        LinearLayout button = new LinearLayout(this);
        button.setOrientation(LinearLayout.VERTICAL);
        button.setGravity(Gravity.CENTER);
        button.setBackgroundResource(R.drawable.pbtn);
        button.setPadding(0, 0, 0, 0);
        button.setLayoutParams(buttonLayoutParams());
        button.setContentDescription(description);
        ImageView image = new ImageView(this);
        image.setImageResource(icon);
        image.setImageTintList(ColorStateList.valueOf(Color.WHITE));
        image.setScaleType(ImageView.ScaleType.CENTER);
        button.addView(image, new LinearLayout.LayoutParams(dp(24), dp(24)));
        TextView label = new TextView(this);
        label.setText(seconds);
        label.setTextColor(Color.WHITE);
        label.setTextSize(8f);
        label.setIncludeFontPadding(false);
        label.setGravity(Gravity.CENTER);
        button.addView(label, new LinearLayout.LayoutParams(-1, dp(12)));
        button.setOnClickListener(v -> skip(ms));
        watchAutoHide(button);
        return button;
    }

    private LinearLayout.LayoutParams buttonLayoutParams() {
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(dp(36), dp(36));
        lp.setMargins(dp(3), 0, dp(3), 0);
        return lp;
    }

    /** الشريطين فوق وتحت: خلفية زرقاء شفافة وخط أبيض رفيع من الحافة العليا. */
    private FrameLayout glassBar(View content) {
        content.setBackgroundResource(R.drawable.pbar_glass);
        FrameLayout wrap = new FrameLayout(this);
        wrap.addView(content, new FrameLayout.LayoutParams(-1, -2, Gravity.TOP));
        View topLine = new View(this);
        topLine.setBackgroundColor(Color.argb(89, 255, 255, 255));
        FrameLayout.LayoutParams lineLp = new FrameLayout.LayoutParams(-1, dp(1), Gravity.TOP);
        lineLp.leftMargin = dp(18);
        lineLp.rightMargin = dp(18);
        wrap.addView(topLine, lineLp);
        return wrap;
    }

    /** أي لمسة على الأدوات تعيد عدّ الثلاث ثواني، من غير ما تمنع الـclick أو سحب الشريط. */
    private void watchAutoHide(View view) {
        view.setOnTouchListener((v, event) -> {
            int action = event.getActionMasked();
            if (action == android.view.MotionEvent.ACTION_DOWN || action == android.view.MotionEvent.ACTION_MOVE
                || action == android.view.MotionEvent.ACTION_UP) armHide();
            return false;
        });
    }

    private void setPlayIcon(boolean isPlaying) {
        if (btnPlay == null) return;
        btnPlay.setImageResource(isPlaying ? R.drawable.ic_p_pause : R.drawable.ic_p_play);
        btnPlay.setContentDescription(isPlaying ? "إيقاف مؤقت" : "تشغيل");
    }

    /** مؤشر السحب: بيبان نص ثانية ويقول إنت فين */
    private void flash(String text) { flash(text, 0); }

    private void flash(String text, int icon) {
        try {
            if (hint == null) {
                hint = new TextView(this);
                hint.setTextColor(Color.WHITE);
                hint.setTextSize(16f);
                hint.setGravity(Gravity.CENTER);
                hint.setBackgroundResource(R.drawable.pchip);
                hint.setPadding(dp(18), dp(10), dp(18), dp(10));
                hint.setElevation(dp(8));
                FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(-2, -2, Gravity.CENTER);
                root.addView(hint, lp);
            }
            hint.setText(text);
            hint.setCompoundDrawablesRelativeWithIntrinsicBounds(icon, 0, 0, 0);
            hint.setCompoundDrawablePadding(dp(8));
            hint.setVisibility(View.VISIBLE);
            if (hideHandler == null) hideHandler = new android.os.Handler(android.os.Looper.getMainLooper());
            if (hintRunnable != null) hideHandler.removeCallbacks(hintRunnable);
            hideHandler.postDelayed(hintRunnable, 700);
        } catch (Throwable ignored) { }
    }

    private void skip(long ms) {
        try { if (player != null) player.setTime(Math.max(0, player.getTime() + ms)); } catch (Throwable ignored) { }
    }

    /** السرعة: من ٠٫٥ لـ٢ — مفيدة للمحاضرات وللفيديو الطويل */
    private void speedMenu() {
        final float[] rates = {0.5f, 0.75f, 1f, 1.25f, 1.5f, 2f};
        String[] labels = {"٠٫٥×", "٠٫٧٥×", "١×", "١٫٢٥×", "١٫٥×", "٢×"};
        new AlertDialog.Builder(this).setTitle("السرعة").setItems(labels, (d, w) -> {
            if (player != null) player.setRate(rates[w]);
            btnSpeed.setText(labels[w]);
        }).show();
    }

    /** الصوت والترجمة: من المسارات اللي الملف فيه فعلًا، مش قايمة مخترعة */
    private void tracksMenu() {
        if (player == null) return;
        MediaPlayer.TrackDescription[] audio = player.getAudioTracks();
        MediaPlayer.TrackDescription[] subs = player.getSpuTracks();
        List<String> labels = new ArrayList<>();
        List<Runnable> actions = new ArrayList<>();
        if (audio != null) for (MediaPlayer.TrackDescription t : audio) {
            labels.add("صوت: " + (t.name == null ? "مسار " + t.id : t.name));
            final int id = t.id; actions.add(() -> player.setAudioTrack(id));
        }
        if (subs != null) for (MediaPlayer.TrackDescription t : subs) {
            labels.add("ترجمة: " + (t.name == null ? "مسار " + t.id : t.name));
            final int id = t.id; actions.add(() -> player.setSpuTrack(id));
        }
        labels.add("من غير ترجمة"); actions.add(() -> player.setSpuTrack(-1));
        if (labels.isEmpty()) { new AlertDialog.Builder(this).setMessage("الملف ده مالوش مسارات تانية").show(); return; }
        new AlertDialog.Builder(this).setTitle("الصوت والترجمة")
            .setItems(labels.toArray(new String[0]), (d, w) -> actions.get(w).run()).show();
    }

    // ---------- السطوع والصوت ----------
    private float windowBrightness() {
        float v = getWindow().getAttributes().screenBrightness;
        return v < 0 ? 0.5f : v;
    }
    private void setBrightness(float v) {
        float b = Math.max(0.05f, Math.min(1f, v));
        WindowManager.LayoutParams lp = getWindow().getAttributes();
        lp.screenBrightness = b;
        getWindow().setAttributes(lp);
        flash("سطوع " + Math.round(b * 100) + "٪", R.drawable.ic_p_sun);
    }
    private void volumeBy(float delta) {
        android.media.AudioManager am = (android.media.AudioManager) getSystemService(AUDIO_SERVICE);
        if (am == null) return;
        int max = am.getStreamMaxVolume(android.media.AudioManager.STREAM_MUSIC);
        int now = am.getStreamVolume(android.media.AudioManager.STREAM_MUSIC);
        int target = Math.max(0, Math.min(max, now + Math.round(delta * max)));
        am.setStreamVolume(android.media.AudioManager.STREAM_MUSIC, target, 0);
        flash("صوت " + (max <= 0 ? 0 : Math.round(target * 100f / max)) + "٪", R.drawable.ic_p_speaker_high);
    }

    // ---------- الموقع: كل ملف بيكمّل من مكانه ----------
    private String posKey() { return "pos:" + (url == null ? "" : Integer.toHexString(url.hashCode())); }
    private void savePos(long at) {
        try {
            SharedPreferences p = Prefs.of(this);
            if (at <= 0) p.edit().remove(posKey()).apply();
            else p.edit().putLong(posKey(), at).apply();
        } catch (Throwable ignored) { }
    }

    @Override protected void onPause() {
        if (player != null && player.isPlaying()) { player.pause(); playing = false; setPlayIcon(false); }
        if (player != null) savePos(player.getTime());
        super.onPause();
    }

    @Override protected void onDestroy() {
        if (hideHandler != null) {
            if (hintRunnable != null) hideHandler.removeCallbacks(hintRunnable);
            if (hideRunnable != null) hideHandler.removeCallbacks(hideRunnable);
        }
        try { if (player != null) { player.stop(); player.getVLCVout().detachViews(); player.release(); } } catch (Throwable ignored) { }
        try { if (libvlc != null) libvlc.release(); } catch (Throwable ignored) { }
        super.onDestroy();
    }

    private static String fmt(long ms) {
        long s = Math.max(0, ms / 1000), m = s / 60, h = m / 60;
        if (h > 0) return String.format(Locale.US, "%d:%02d:%02d", h, m % 60, s % 60);
        return String.format(Locale.US, "%d:%02d", m, s % 60);
    }
    private int dp(int v) { return Math.round(v * getResources().getDisplayMetrics().density); }
}
