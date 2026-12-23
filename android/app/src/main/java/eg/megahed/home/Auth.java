package eg.megahed.home;

/**
 * قرار واحد لما توكن الجهاز يترفض (401): نصك توكن جديد ولا نقف؟
 *
 * السبب بيجي من السيرفر في جسم الرد (`reason`)، وكل سبب ليه قرار مختلف:
 *   password_changed → الباسورد اتغيّر فكل التوكنات اتشالت، والجلسة نفسها لسه صالحة:
 *                      نصك توكن جديد بكوكي الجلسة ونكمّل. ده اللي كان بيخلي الإشعارات
 *                      تقف ساكتة للأبد بعد أي تغيير باسورد.
 *   revoked          → هو شال الجهاز بإيده من شاشة الأجهزة: مابنرجّعوش لوحده.
 *   locked           → الحساب مقفول: مفيش حاجة نصكها، ونقول السبب.
 *   expired/logout   → زي revoked: وقفة، والسبب على الشاشة.
 *
 * الكلاس ده مافيهوش أي حاجة من أندرويد عن قصد، عشان يتست على JVM من غير جهاز.
 */
public final class Auth {
    static final String RENEW = "renew";
    static final String STOP = "stop";

    private Auth() { }

    /** يتصك توكن جديد ولا لأ. */
    static boolean renew(String reason) {
        return "password_changed".equals(reason);
    }

    /** الرسالة اللي تتعرض على الكارت لما نقف — بالعربي، ومتكررة على السبب. */
    static String message(int code, String reason) {
        if (code != 401) return code == 0 ? "مفيش نت — مفيش رد من السيرفر" : "السيرفر رد " + code;
        if ("locked".equals(reason)) return "الحساب مقفول — التنبيهات واقفة لحد ما يتفتح";
        if ("revoked".equals(reason)) return "الجهاز اتشال من شاشة الأجهزة — دخّل من جديد لو عايزه";
        if ("logout".equals(reason)) return "الجهاز خرج من الحساب — دخّل من جديد";
        if ("expired".equals(reason)) return "توكن الجهاز انتهت مدته — دخّل من جديد";
        return "السيرفر رفض توكن الجهاز — دخّل من جديد";
    }
}
