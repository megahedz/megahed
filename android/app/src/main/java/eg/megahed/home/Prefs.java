package eg.megahed.home;

import android.content.Context;
import android.content.SharedPreferences;

/** What the shell remembers between launches: which address answered, and the device token. */
final class Prefs {
    private Prefs() {}
    static SharedPreferences of(Context c) { return c.getSharedPreferences("mh-shell", Context.MODE_PRIVATE); }
}
