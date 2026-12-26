package eg.megahed.home;

import org.json.JSONArray;
import org.json.JSONObject;

import java.text.SimpleDateFormat;
import java.util.Calendar;
import java.util.Date;
import java.util.GregorianCalendar;
import java.util.Locale;
import java.util.TimeZone;

/** Offline Alexandria prayer and adhkar alarms, kept in step with lib/prayer.js and lib/solar.js. */
final class LocalPrayerTimes {
    private static final double LAT = 31.2001;
    private static final double LON = 29.9187;
    private static final double FAJR_ANGLE = 19.5;
    private static final double ISHA_ANGLE = 17.5;
    private static final String[] KEYS = {"fajr", "dhuhr", "asr", "maghrib", "isha"};
    private static final String[] NAMES = {"الفجر", "الظهر", "العصر", "المغرب", "العشاء"};
    private static final TimeZone CAIRO = TimeZone.getTimeZone("Africa/Cairo");
    private static final TimeZone UTC = TimeZone.getTimeZone("UTC");

    private LocalPrayerTimes() {}

    static JSONArray upcoming(long now, boolean prayerOn, int lead) {
        JSONArray out = new JSONArray();
        Calendar day = Calendar.getInstance(CAIRO, Locale.US);
        day.setTimeInMillis(now);
        // أسبوع كامل مش يومين: قبل كده الأفق كان النهارده وبكرة بس، فلو البرنامج ما اتفتحش
        // يومين (أو أندرويد وقّف خدمة التذكيرات) مبقى فيه أي منبّه محجوز — والتذكيرات بتختفي
        // للابد من غير أي رسالة. أسبوع بيغطي أي غياب، وكل منبّه بيرجع يحجز اللي بعده.
        for (int offset = 0; offset <= 7; offset++) {
            String date = date(day.getTime());
            String[] t = times(date);
            if (t == null) continue;
            add(out, "adhkar:morning:" + date, epoch(date, shift(t[5], -30)), "أذكار الصباح", "وقتها " + shift(t[5], -30), "/#/adhkar?part=morning");
            add(out, "adhkar:evening:" + date, epoch(date, shift(t[3], -30)), "أذكار المساء", "وقتها " + shift(t[3], -30), "/#/adhkar?part=evening");
            if (prayerOn) {
                for (int i = 0; i < KEYS.length; i++) {
                    String at = shift(t[i], -Math.max(0, Math.min(30, lead)));
                    add(out, "prayer:" + KEYS[i] + ":" + date, epoch(date, at), "صلاة " + NAMES[i], NAMES[i] + " · " + t[i], "/#/prayer");
                }
            }
            day.add(Calendar.DAY_OF_MONTH, 1);
        }
        return out;
    }

    // Output order: fajr, dhuhr, asr, maghrib, isha, sunrise.
    private static String[] times(String iso) {
        String[] p = iso.split("-");
        int y = Integer.parseInt(p[0]), m = Integer.parseInt(p[1]), d = Integer.parseInt(p[2]);
        Calendar utcDay = new GregorianCalendar(UTC, Locale.US);
        utcDay.clear(); utcDay.set(y, m - 1, d);
        long julian0 = (long) Math.floor(utcDay.getTimeInMillis() / 86400000.0) + 2440588L;
        double n = julian0 - 2451545 + 0.0008;
        double jStar = n - LON / 360.0;
        double mean = norm(357.5291 + 0.98560028 * jStar);
        double c = 1.9148 * sin(mean) + 0.02 * sin(2 * mean) + 0.0003 * sin(3 * mean);
        double lambda = norm(mean + c + 180 + 102.9372);
        double transit = 2451545 + jStar + 0.0053 * sin(mean) - 0.0069 * sin(2 * lambda);
        double dec = asin(sin(lambda) * sin(23.44));
        String fajr = at(transit, dec, -FAJR_ANGLE, -1, 1);
        String sunrise = at(transit, dec, -0.833, -1, 0);
        String dhuhr = clock(toDate(transit), 1);
        String asr = atAsr(transit, dec);
        String maghrib = at(transit, dec, -0.833, 1, 1);
        String isha = at(transit, dec, -ISHA_ANGLE, 1, 1);
        if (fajr == null || sunrise == null || dhuhr == null || asr == null || maghrib == null || isha == null) return null;
        return new String[]{fajr, dhuhr, asr, maghrib, isha, sunrise};
    }

    private static String at(double transit, double dec, double altitude, int sign, int extra) {
        double currentDec = dec;
        double jd = transit;
        for (int i = 0; i < 2; i++) {
            double h = hourAngle(altitude, currentDec);
            if (Double.isNaN(h)) return null;
            jd = transit + sign * h / 360.0;
            currentDec = declinationAt(jd);
        }
        return clock(toDate(jd), extra);
    }

    private static String atAsr(double transit, double dec) {
        double currentDec = dec;
        double jd = transit;
        for (int i = 0; i < 2; i++) {
            double altitude = atan(1.0 / (1.0 + tan(Math.abs(LAT - currentDec))));
            double h = hourAngle(altitude, currentDec);
            if (Double.isNaN(h)) return null;
            jd = transit + h / 360.0;
            currentDec = declinationAt(jd);
        }
        return clock(toDate(jd), 1);
    }

    private static double declinationAt(double jd) {
        double n = jd - 2451545 + 0.0008;
        double jStar = n - LON / 360.0;
        double mean = norm(357.5291 + 0.98560028 * jStar);
        double c = 1.9148 * sin(mean) + 0.02 * sin(2 * mean) + 0.0003 * sin(3 * mean);
        double lambda = norm(mean + c + 180 + 102.9372);
        return asin(sin(lambda) * sin(23.44));
    }

    private static double hourAngle(double altitude, double dec) {
        double v = (sin(altitude) - sin(LAT) * sin(dec)) / (cos(LAT) * cos(dec));
        if (v > 1 || v < -1) return Double.NaN;
        return acos(v);
    }

    private static void add(JSONArray out, String key, long at, String title, String body, String url) {
        if (at <= System.currentTimeMillis() + 5000) return;
        JSONObject item = new JSONObject();
        try {
            item.put("key", key); item.put("at_ms", at); item.put("title", title);
            item.put("body", body); item.put("url", url);
            out.put(item);
        } catch (Exception ignored) { }
    }

    private static String date(Date date) {
        SimpleDateFormat f = new SimpleDateFormat("yyyy-MM-dd", Locale.US);
        f.setTimeZone(CAIRO);
        return f.format(date);
    }

    private static long epoch(String date, String hhmm) {
        SimpleDateFormat f = new SimpleDateFormat("yyyy-MM-dd HH:mm", Locale.US);
        f.setTimeZone(CAIRO);
        try { return f.parse(date + " " + hhmm).getTime(); }
        catch (Exception e) { return 0; }
    }

    private static String clock(Date date, int extra) {
        SimpleDateFormat f = new SimpleDateFormat("HH:mm", Locale.US);
        f.setTimeZone(CAIRO);
        return f.format(new Date(date.getTime() + extra * 60_000L));
    }

    private static String shift(String hhmm, int minutes) {
        int total = (Integer.parseInt(hhmm.substring(0, 2)) * 60 + Integer.parseInt(hhmm.substring(3, 5)) + minutes + 1440) % 1440;
        return String.format(Locale.US, "%02d:%02d", total / 60, total % 60);
    }

    private static Date toDate(double jd) { return new Date((long) ((jd - 2440587.5) * 86400000.0)); }
    private static double norm(double d) { return (d % 360 + 360) % 360; }
    private static double sin(double d) { return Math.sin(Math.toRadians(d)); }
    private static double cos(double d) { return Math.cos(Math.toRadians(d)); }
    private static double tan(double d) { return Math.tan(Math.toRadians(d)); }
    private static double asin(double d) { return Math.toDegrees(Math.asin(d)); }
    private static double acos(double d) { return Math.toDegrees(Math.acos(d)); }
    private static double atan(double d) { return Math.toDegrees(Math.atan(d)); }
}
