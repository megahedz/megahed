package eg.megahed.home;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import android.os.Handler;
import android.content.pm.ServiceInfo;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.HashSet;
import java.util.Set;

/**
 * The reminders, delivered by Android itself instead of the browser's push, which a WebView does
 * not have. It asks the server what is due, raises one notification per item, and remembers what it
 * already showed today so nothing fires twice. Tapping a notification opens the app on the screen
 * that reminder is about, using the same links the web app already understands.
 */
public class ReminderService extends Service {
    static final String CHANNEL = "mh-reminders";        // the reminders themselves: high, so they arrive
    static final String QUIET = "mh-service";             // the line that keeps the service alive: silent and small
    static final int FOREGROUND_ID = 4712;
    private static final long EVERY_MS = 60_000L;
    private Handler handler;
    private final Runnable tick = new Runnable() { @Override public void run() { poll(); handler.postDelayed(this, EVERY_MS); } };

    @Override public void onCreate() {
        super.onCreate();
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel ch = new NotificationChannel(CHANNEL, getString(R.string.rem_channel), NotificationManager.IMPORTANCE_HIGH);
            ch.setShowBadge(true);
            NotificationChannel quiet = new NotificationChannel(QUIET, getString(R.string.rem_channel), NotificationManager.IMPORTANCE_MIN);
            quiet.setShowBadge(false);
            quiet.setSound(null, null);
            quiet.enableVibration(false);
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) { nm.createNotificationChannel(ch); nm.createNotificationChannel(quiet); }
        }
        // Android 14 refuses a foreground service that does not name its type, and a throw here
        // would take the whole app down the moment the page hands over its token
        try {
            if (Build.VERSION.SDK_INT >= 29) startForeground(FOREGROUND_ID, quiet(), ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC);
            else startForeground(FOREGROUND_ID, quiet());
        } catch (Throwable t) {
            stopSelf();                       // no reminders rather than a dead app
            return;
        }
        handler = new Handler(Looper.getMainLooper());
        handler.post(tick);
    }

    /** the permanent line that keeps the service alive; the real reminders come through separately */
    private Notification quiet() {
        Notification.Builder b = (Build.VERSION.SDK_INT >= 26) ? new Notification.Builder(this, QUIET) : new Notification.Builder(this);
        return b.setContentTitle(getString(R.string.rem_title)).setContentText(getString(R.string.rem_text))
            .setSmallIcon(android.R.drawable.ic_popup_reminder).setOngoing(true)
            .setPriority(Notification.PRIORITY_MIN).build();
    }

    private void poll() {
        try {
            SharedPreferences p = Prefs.of(this);
            String token = p.getString("token", "");
            if (token.isEmpty()) return;                       // the app has not signed in on this phone yet
            String base = p.getString("base", Shell.OUT);
            JSONArray items = fetch(base, token);
            if (items == null && !Shell.OUT.equals(base)) items = fetch(Shell.OUT, token);
            if (items == null) return;
            String day = p.getString("day", "");
            Set<String> shown = new HashSet<>(p.getStringSet("shown", new HashSet<>()));
            boolean changed = false;
            for (int i = 0; i < items.length(); i++) {
                JSONObject it = items.getJSONObject(i);
                String key = it.optString("key"); String d = it.optString("day");
                if (key.isEmpty()) continue;
                if (!d.equals(day)) { shown.clear(); day = d; changed = true; }   // a new day starts clean
                String mark = key + "@" + d;
                if (shown.contains(mark)) continue;                                // already shown today
                show(it.optString("title"), it.optString("body"), it.optString("url", "/"));
                shown.add(mark); changed = true;
            }
            if (changed) p.edit().putStringSet("shown", shown).putString("day", day).apply();
        } catch (Exception ignored) {
            // offline, or the server is not up: the next minute tries again
        }
    }

    private JSONArray fetch(String base, String token) {
        HttpURLConnection c = null;
        try {
            c = (HttpURLConnection) new URL(base + "/api/reminders/due").openConnection();
            c.setConnectTimeout(4000); c.setReadTimeout(4000);
            c.setRequestProperty("Authorization", "Bearer " + token);
            if (c.getResponseCode() != 200) return null;
            InputStream in = c.getInputStream(); ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[4096]; int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            in.close();
            return new JSONObject(new String(out.toByteArray(), "UTF-8")).optJSONArray("items");
        } catch (Exception e) {
            return null;
        } finally {
            if (c != null) c.disconnect();
        }
    }

    private void show(String title, String body, String url) {
        Intent open = new Intent(this, MainActivity.class);
        open.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        open.putExtra("url", url);
        PendingIntent pi = PendingIntent.getActivity(this, (title + url).hashCode(), open,
            PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0));
        Notification.Builder b = (Build.VERSION.SDK_INT >= 26) ? new Notification.Builder(this, CHANNEL) : new Notification.Builder(this);
        b.setContentTitle(title).setContentText(body).setStyle(new Notification.BigTextStyle().bigText(body))
            .setSmallIcon(android.R.drawable.ic_popup_reminder).setAutoCancel(true)
            .setContentIntent(pi).setPriority(Notification.PRIORITY_HIGH);
        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null) nm.notify((title + url).hashCode(), b.build());
    }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && "stop".equals(intent.getAction())) { stopSelf(); return START_NOT_STICKY; }
        return START_STICKY;
    }
    @Override public void onDestroy() { if (handler != null) handler.removeCallbacks(tick); super.onDestroy(); }
    @Override public IBinder onBind(Intent intent) { return null; }
}
