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
    // نفس معادلات lib/prayer.js بالحرف (Meeus/NOAA): من غير أي هامش مضاف، والنتيجة أقرب دقيقة.
    private static final double J2000 = 2451545.0;

    private static String[] times(String iso) {
        String[] p = iso.split("-");
        int y = Integer.parseInt(p[0]), m = Integer.parseInt(p[1]), d = Integer.parseInt(p[2]);
        Calendar utcDay = new GregorianCalendar(UTC, Locale.US);
        utcDay.clear(); utcDay.set(y, m - 1, d);
        long baseMs = utcDay.getTimeInMillis();
        double jd0 = baseMs / 86400000.0 + 2440587.5;
        double c = century(jd0 + 0.5);
        double asrAltitude = 90 - atan(1.0 / (1.0 + tan(Math.abs(LAT - declAt(c)))));
        double dhuhrMinutes = 720 - LON * 4 - eqOfTime(c);
        String fajr = atMinutes(baseMs, eventUTC(jd0, 90 + FAJR_ANGLE, true));
        String sunrise = atMinutes(baseMs, eventUTC(jd0, 90.833, true));
        String dhuhr = atMinutes(baseMs, dhuhrMinutes);
        String asr = atMinutes(baseMs, eventUTC(jd0, asrAltitude, false));
        String maghrib = atMinutes(baseMs, eventUTC(jd0, 90.833, false));
        String isha = atMinutes(baseMs, eventUTC(jd0, 90 + ISHA_ANGLE, false));
        if (fajr == null || sunrise == null || dhuhr == null || asr == null || maghrib == null || isha == null) return null;
        return new String[]{fajr, dhuhr, asr, maghrib, isha, sunrise};
    }

    private static double century(double jd) { return (jd - J2000) / 36525.0; }
    private static double l0(double c) { return norm(280.46646 + c * (36000.76983 + 0.0003032 * c)); }
    private static double meanAnomaly(double c) { return 357.52911 + c * (35999.05029 - 0.0001537 * c); }
    private static double eccEarth(double c) { return 0.016708634 - c * (0.000042037 + 0.0000001267 * c); }
    private static double eqCenter(double c) {
        double m = meanAnomaly(c);
        return sin(m) * (1.914602 - c * (0.004817 + 0.000014 * c))
            + sin(2 * m) * (0.019993 - 0.000101 * c) + sin(3 * m) * 0.000289;
    }
    private static double appLong(double c) { return l0(c) + eqCenter(c) - 0.00569 - 0.00478 * sin(125.04 - 1934.136 * c); }
    private static double obliquity(double c) {
        double sec = 21.448 - c * (46.815 + c * (0.00059 - c * 0.001813));
        return 23 + (26 + sec / 60) / 60 + 0.00256 * cos(125.04 - 1934.136 * c);
    }
    private static double declAt(double c) { return asin(sin(obliquity(c)) * sin(appLong(c))); }
    /** معادلة الزمن بالدقايق: سالبة معناها الظهر بييجي بعد ١٢:٠٠ */
    private static double eqOfTime(double c) {
        double l = l0(c), e = eccEarth(c), m = meanAnomaly(c);
        double y = Math.pow(tan(obliquity(c) / 2), 2);
        double e0 = y * sin(2 * l) - 2 * e * sin(m) + 4 * e * y * sin(m) * cos(2 * l)
            - 0.5 * y * y * sin(4 * l) - 1.25 * e * e * sin(2 * m);
        return (e0 / (Math.PI / 180)) * 4;
    }
    /** الدقايق من ٠٠:٠٠ UT لوقت صلاة بارتفاع معين (zenith بالدرجات) */
    private static double eventUTC(double jd0, double zenith, boolean rising) {
        double adjust = 0, minutes = 0;
        for (int i = 0; i < 2; i++) {
            double c = century(jd0 + adjust);
            double h = acos((cos(zenith) - sin(LAT) * sin(declAt(c))) / (cos(LAT) * cos(declAt(c))));
            if (!rising) h = -h;
            double delta = -LON - h;
            double off = delta * 4 - eqOfTime(c);
            if (off < -720) off += 1440;
            minutes = 720 + off;
            adjust = minutes / 1440;
        }
        return minutes;
    }
    /** أقرب دقيقة، زي التقويمات — والوقت نفسه بيتعرض بتوقيت القاهرة (بالتوقيت الصيفي) */
    private static String atMinutes(long baseMs, double minutes) {
        return clock(new Date(baseMs + Math.round(minutes * 60000) + 30000), 0);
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
