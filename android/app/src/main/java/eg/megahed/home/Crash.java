package eg.megahed.home;

import android.content.Context;

import java.io.PrintWriter;
import java.io.StringWriter;

/**
 * If the app dies, the reason is written down before it goes and shown at the next launch.
 * No adb, no dev machine: one screenshot tells us the exception and the line.
 */
final class Crash {
    private Crash() {}

    static void install(final Context context) {
        final Context app = context.getApplicationContext();
        final Thread.UncaughtExceptionHandler previous = Thread.getDefaultUncaughtExceptionHandler();
        Thread.setDefaultUncaughtExceptionHandler((thread, error) -> {
            try {
                StringWriter out = new StringWriter();
                error.printStackTrace(new PrintWriter(out));
                String trace = out.toString();
                if (trace.length() > 5000) trace = trace.substring(0, 5000);
                Prefs.of(app).edit()
                    .putString("crash", "shell " + BuildInfo.ID + " | thread " + thread.getName() + "\n" + trace)
                    .commit();                      // commit, not apply: the process is about to die
            } catch (Throwable ignored) { /* nothing left to do */ }
            if (previous != null) previous.uncaughtException(thread, error);
        });
    }
}
