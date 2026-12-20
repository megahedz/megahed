package eg.megahed.home;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.os.Build;
import android.os.Bundle;
import android.content.pm.ServiceInfo;
import android.os.IBinder;

/**
 * Shares the phone's own position, and only while the person holding it has switched sharing on.
 * Android shows a permanent notification the whole time; that is the price of a position that keeps
 * updating with the app in the background, and he accepted it.
 *
 * Nothing here sends a position to another account: the service keeps the latest fix, and the
 * sharing screens (a separate piece of work) decide who may read it.
 */
public class LocationService extends Service implements LocationListener {
    static final String CHANNEL = "mh-location";
    static final int NOTIFICATION_ID = 4711;
    private static Location last;
    private LocationManager lm;

    static Location lastFix() { return last; }

    @Override public void onCreate() {
        super.onCreate();
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel ch = new NotificationChannel(CHANNEL, getString(R.string.loc_channel), NotificationManager.IMPORTANCE_LOW);
            ch.setShowBadge(false);
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) nm.createNotificationChannel(ch);
        }
        try {
            if (Build.VERSION.SDK_INT >= 29) startForeground(NOTIFICATION_ID, notification(), ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION);
            else startForeground(NOTIFICATION_ID, notification());
        } catch (Throwable t) {
            stopSelf();
            return;
        }
        lm = (LocationManager) getSystemService(Context.LOCATION_SERVICE);
        try {
            if (lm != null && lm.isProviderEnabled(LocationManager.GPS_PROVIDER))
                lm.requestLocationUpdates(LocationManager.GPS_PROVIDER, 30000L, 25f, this);
            if (lm != null && lm.isProviderEnabled(LocationManager.NETWORK_PROVIDER))
                lm.requestLocationUpdates(LocationManager.NETWORK_PROVIDER, 60000L, 50f, this);
        } catch (SecurityException ignored) {
            // the person has not granted location yet; the notification stays honest about it
        }
    }

    private Notification notification() {
        Notification.Builder b = (Build.VERSION.SDK_INT >= 26)
            ? new Notification.Builder(this, CHANNEL)
            : new Notification.Builder(this);
        return b.setContentTitle(getString(R.string.loc_title))
            .setContentText(getString(R.string.loc_text))
            .setSmallIcon(R.drawable.ic_stat_reminder)   // نفس أيقونة البرنامج، مش أيقونة النظام القديمة
            .setOngoing(true)
            .build();
    }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && "stop".equals(intent.getAction())) { stopSelf(); return START_NOT_STICKY; }
        return START_STICKY;
    }

    @Override public void onLocationChanged(Location l) { last = l; }

    @Override public void onProviderEnabled(String p) {}
    @Override public void onProviderDisabled(String p) {}
    @Override public void onStatusChanged(String p, int s, Bundle b) {}

    @Override public void onDestroy() {
        if (lm != null) { try { lm.removeUpdates(this); } catch (Exception ignored) {} }
        super.onDestroy();
    }

    @Override public IBinder onBind(Intent intent) { return null; }
}
