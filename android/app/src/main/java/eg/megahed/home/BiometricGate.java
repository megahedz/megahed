package eg.megahed.home;

import android.app.Activity;
import android.app.KeyguardManager;
import android.content.Context;
import android.hardware.biometrics.BiometricPrompt;
import android.os.Build;
import android.os.CancellationSignal;
import android.os.Handler;
import android.os.Looper;

/**
 * قفل البرنامج بالبصمة. ده قفل محلي بس: بيحرس إن اللي ماسك الموبايل هو صاحبه قبل ما البرنامج
 * يتفتح. مابيخزّنش أي سر جديد — التوكن اللي البرنامج شايفه هو هو، والبصمة مابتتشيّرش ومابتتبعتش
 * للسيرفر. لو البصمة مش متاحة أو فشلت، الرجوع لباسورد الحساب (نفس الجلسة اللي السيرفر بيدّيها).
 *
 * من غير androidx (الشل بيتبني بـjavac على android.jar مباشرة)، فبنستخدم BiometricPrompt بتاع
 * أندرويد نفسه من API 28، وعلى الأقدم بنسيب القفل مقفول ومابنعرضش حاجة.
 */
final class BiometricGate {
    static final String PREF = "bio_lock";   // المفتاح اللي في الإعدادات: القفل شغال ولا لأ
    private static final Handler MAIN = new Handler(Looper.getMainLooper());

    private BiometricGate() {}

    static boolean supported(Context c) {
        if (Build.VERSION.SDK_INT < 28) return false;
        try {
            KeyguardManager km = (KeyguardManager) c.getSystemService(Context.KEYGUARD_SERVICE);
            return km != null && km.isDeviceSecure();   // لازم يكون فيه قفل شاشة أصلاً
        } catch (Throwable t) { return false; }
    }

    static boolean enabled(Context c) {
        return supported(c) && Prefs.of(c).getBoolean(PREF, false);
    }

    /** بيسأل البصمة؛ النتيجة بترجع على الـmain thread */
    static void prompt(Activity act, String title, String sub, Runnable ok, Runnable fail) {
        if (!supported(act)) { MAIN.post(fail); return; }
        try {
            BiometricPrompt.Builder b = new BiometricPrompt.Builder(act)
                .setTitle(title)
                .setSubtitle(sub)
                .setNegativeButton(act.getString(R.string.lock_cancel), act.getMainExecutor(),
                    (dialog, which) -> MAIN.post(fail));
            BiometricPrompt p = b.build();
            p.authenticate(new CancellationSignal(), act.getMainExecutor(),
                new BiometricPrompt.AuthenticationCallback() {
                    @Override public void onAuthenticationSucceeded(BiometricPrompt.AuthenticationResult result) { MAIN.post(ok); }
                    @Override public void onAuthenticationError(int code, CharSequence msg) { MAIN.post(fail); }
                    @Override public void onAuthenticationFailed() { /* مستمرة: المستخدم يقدر يعيد */ }
                });
        } catch (Throwable t) { MAIN.post(fail); }
    }
}
