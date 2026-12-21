package eg.megahed.home;

/**
 * The two decisions that used to crash the shell, run on a plain JVM: no device, no Android.
 *
 *   export ANDROID_SDK_ROOT=... VLC_HOME=...
 *   bash android/build.sh                      # once, so build/classes exists
 *   javac -encoding UTF-8 -cp "android/build/classes:$ANDROID_SDK_ROOT/platforms/android-34/android.jar:$VLC_HOME/classes.jar" \
 *         -d /tmp/mv android/test/MoveTest.java
 *   java -cp "/tmp/mv:android/build/classes:$ANDROID_SDK_ROOT/platforms/android-34/android.jar:$VLC_HOME/classes.jar" \
 *        eg.megahed.home.MoveTest
 */
public class MoveTest {
    static int n = 0, bad = 0;
    static void ok(String what, boolean cond) {
        n++;
        if (!cond) { bad++; System.out.println("FAIL " + what); } else System.out.println("ok " + what);
    }
    public static void main(String[] a) {
        // 1) the barrier: a dead activity never touches the view, and neither does a missing one
        ok("ميت + مفيش WebView = ممنوع", !MainActivity.canTouch(true, null));
        ok("ميت + WebView موجود = ممنوع", !MainActivity.canTouch(true, new Object()));
        ok("عايش + مفيش WebView = ممنوع", !MainActivity.canTouch(false, null));
        ok("عايش + WebView موجود = مسموح", MainActivity.canTouch(false, new Object()));

        // 2) the move decision, decided without the view
        String was = "http://192.168.100.8:8090", now = "https://megahed.tail6c6fc1.ts.net:8443";
        ok("نفس العنوان = مفيش نقل", MainActivity.planMove(was, was, "tok", "/#/chat") == null);
        ok("عنوان فاضي = مفيش نقل", MainActivity.planMove(was, "", "tok", "/") == null);
        ok("عنوان null = مفيش نقل", MainActivity.planMove(was, null, "tok", "/") == null);

        MainActivity.Move m = MainActivity.planMove(was, now, "tok-123", "/#/chat");
        ok("عنوان جديد + توكن = post", m != null && m.post);
        ok("post على /auth/device", m != null && m.url.equals(now + "/auth/device"));
        ok("التوكن بيتنقل زي ما هو", m != null && m.token.equals("tok-123"));
        ok("الشاشة اللي كان عليها بتفضل", m != null && m.path.equals("/#/chat"));
        ok("ولو الـpost فشل: فتح عادي", m != null && m.fallbackUrl.equals(now + "/#/chat"));
        ok("العنوان الجديد هو اللي بيتحفظ", m != null && m.origin.equals(now));

        MainActivity.Move plain = MainActivity.planMove(was, now, "", "/");
        ok("عنوان جديد من غير توكن = فتح عادي", plain != null && !plain.post && plain.url.equals(now + "/"));
        MainActivity.Move emptyPath = MainActivity.planMove(was, now, "t", "");
        ok("مسار فاضي = /", emptyPath != null && emptyPath.url.equals(now + "/auth/device") && emptyPath.path.equals("/"));

        // 3) the crash sequence itself: the network moved, the activity died before the UI callback
        MainActivity.Move inflight = MainActivity.planMove(was, now, "tok-123", "/");
        boolean touched = MainActivity.canTouch(true, null);   // the UI callback finds a dead activity
        ok("لو النشاط مات في النص: مفيش لمسة للشاشة", !touched);
        ok("ومع ذلك العنوان الجديد هو اللي بيتحفظ للفتحة الجاية", inflight != null && inflight.origin.equals(now));
        ok("والتوكن لسه معانا، فالجلسة هتتبني عليه", inflight != null && inflight.token.equals("tok-123"));

        System.out.println(bad == 0 ? ("all " + n + " checks passed") : (bad + " of " + n + " failed"));
        if (bad != 0) System.exit(1);
    }
}
