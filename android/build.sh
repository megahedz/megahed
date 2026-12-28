#!/usr/bin/env bash
# Builds the APK with the Android SDK tools only: no Gradle, no Android Studio, no Play Store.
# Runs the same way inside the Docker image and on a machine that already has the SDK.
set -euo pipefail
cd "$(dirname "$0")"
SDK="${ANDROID_SDK_ROOT:-/opt/android-sdk}"
BT="$SDK/build-tools/34.0.0"
PLATFORM="$SDK/platforms/android-34/android.jar"
# libVLC: الصورة بتحمّله (deploy/android/Dockerfile) في $VLC_HOME. من غيره المشغّل الأصلي مش هيتبني.
VLC="${VLC_HOME:-/opt/vlc}"
VLC_JAR="$VLC/classes.jar"
VLC_LIB="$VLC/lib/arm64-v8a"
OUT=build

# كل أداة السكربت بيستخدمها، ولو واحدة ناقصة نقول اسمها بدري بدل ما نقع في نص الطريق
missing=""
for t in "$BT/aapt2" "$BT/d8" "$BT/zipalign" "$BT/apksigner" "$PLATFORM" "$VLC_JAR"; do
  [ -e "$t" ] || missing="$missing $(basename "$t")"
done
for t in javac keytool; do command -v "$t" >/dev/null 2>&1 || missing="$missing $t"; done
if ! command -v zip >/dev/null 2>&1 && ! command -v jar >/dev/null 2>&1; then missing="$missing zip|jar"; fi
if [ -n "$missing" ]; then
  echo "ناقص في البيئة دي:$missing"
  echo "الصورة لازم تحتوي كل الأدوات دي. نصّبها أو استخدم deploy/android/Dockerfile."
  exit 1
fi

# كل بناء بياخد رقم الكوميت بتاعه، في اسم الملف وجوه التطبيق، عشان مفيش ملف قديم يتلخبط بالجديد
# اللي بينادي البناء بيعرف الكوميت أكتر من الصورة (الصورة فيها أدوات الأندرويد بس، من غير git)
SHA=${BUILD_SHA:-$(git rev-parse --short HEAD 2>/dev/null || echo nogit)}
CODE=${BUILD_CODE:-$(git rev-list --count HEAD 2>/dev/null || echo 1)}
# رقم البناء بيمشي لفوق بس: لو الملف اللي جنب المفتاح فيه رقم أكبر، هو اللي يمشي
# (التحديث بيتقارن بالرقم ده، فرقم بيرجع لورا معناه تحديث مش هيتسطّب)
case $CODE in ''|*[!0-9]*) echo "BUILD_CODE مش رقم: $CODE"; exit 1;; esac
if [ -f keys/version-code ]; then
  stored=$(tr -dc '0-9' < keys/version-code 2>/dev/null || true)
  [ -n "$stored" ] && [ "$stored" -gt "$CODE" ] && CODE=$stored
fi
APK="megaheds-home-$SHA.apk"
mkdir -p app/src/main/java/eg/megahed/home
cat > app/src/main/java/eg/megahed/home/BuildInfo.java <<JAVA
package eg.megahed.home;
// written by build.sh: which build this is, so a screenshot says it out loud
// (not called Build: that name belongs to android.os.Build, whose ID is the phone, not us)
final class BuildInfo { static final String ID = "$SHA"; static final int CODE = $CODE; }
JAVA

# المجلد نفسه بيفضل موجود وبنتفضّي اللي جواه: سيرفر الملفات بيبقى عامِل mount عليه،
# ولو اتمسح واتعمل تاني بيفضل معلّق على النسخة القديمة الممسوحة ويفضل فاضي
mkdir -p "$OUT"
find "$OUT" -mindepth 1 -delete 2>/dev/null || true
mkdir -p "$OUT/gen" "$OUT/classes" "$OUT/dex"

echo "1/6 resources"
"$BT/aapt2" compile --dir app/src/main/res -o "$OUT/res.zip"
"$BT/aapt2" link -o "$OUT/base.apk" -I "$PLATFORM" --manifest app/src/main/AndroidManifest.xml \
  -R "$OUT/res.zip" --java "$OUT/gen" --min-sdk-version 23 --target-sdk-version 34 \
  --version-code "$CODE" --version-name "$SHA" --auto-add-overlay

echo "2/6 java"
find app/src/main/java "$OUT/gen" -name '*.java' > "$OUT/sources.txt"
if ! javac -source 11 -target 11 -encoding UTF-8 -classpath "$PLATFORM:$VLC_JAR" -d "$OUT/classes" @"$OUT/sources.txt" > "$OUT/javac.log" 2>&1; then
  cat "$OUT/javac.log"
  echo "الكومبايل فشل — مفيش APK"
  exit 1
fi
grep -v 'bootstrap class path' "$OUT/javac.log" || true
# كل كلاس لازم يكون اتبني، وإلا يبقى فيه ملف اتسقط في السكات
for c in MainActivity ReminderService LocationService Shell Crash Prefs BootReceiver BuildInfo Updater InstallReceiver AlarmScheduler LocalPrayerTimes AlarmReceiver PlayerActivity WidgetProvider WidgetJob WidgetUpdate WidgetTick WidgetScreenOn UnlockReceiver WidgetMini WidgetProbe BiometricGate DocFileProvider; do
  [ -f "$OUT/classes/eg/megahed/home/$c.class" ] || { echo "ناقص كلاس: $c"; exit 1; }
done

echo "3/6 dex"
find "$OUT/classes" -name '*.class' > "$OUT/classes.txt"
"$BT/d8" --lib "$PLATFORM" --lib "$VLC_JAR" --min-api 23 --output "$OUT/dex" @"$OUT/classes.txt"

echo "4/6 package"
# zip لو موجودة، وإلا jar (موجودة مع أي JDK) — الاتنين بيدخلوا classes.dex في الـ APK نفسه
PKG="${PKG_TOOL:-auto}"
if [ "$PKG" = auto ]; then if command -v zip >/dev/null 2>&1; then PKG=zip; else PKG=jar; fi; fi
if [ "$PKG" = zip ]; then (cd "$OUT/dex" && zip -q -u "../base.apk" classes.dex)
else (cd "$OUT/dex" && jar uf ../base.apk classes.dex); fi

# libVLC: المكاتب الأصلية (arm64-v8a بس) والـassets. الـAPK بيبقى أكبر، بس ده اللي بيخلي
# الفيلم يتشغّل بصوته وترجمته بدل ما الويب فيو يقول «مش بيتشغل هنا».
mkdir -p "$OUT/lib/arm64-v8a"
cp -f "$VLC_LIB"/*.so "$OUT/lib/arm64-v8a/"
if [ -d "$VLC/assets" ]; then mkdir -p "$OUT/assets" && cp -rf "$VLC/assets/." "$OUT/assets/"; fi
# الـAPK نفسه في $OUT/base.apk، وبنضيف من جوه $OUT (المسار النسبي هنا هو اللي كان بيضيّع المكاتب)
if [ "$PKG" = zip ]; then
  (cd "$OUT" && zip -q -r -u base.apk lib)
  if [ -d "$OUT/assets" ]; then (cd "$OUT" && zip -q -r -u base.apk assets); fi
else
  (cd "$OUT" && jar uf base.apk lib)
  if [ -d "$OUT/assets" ]; then (cd "$OUT" && jar uf base.apk assets); fi
fi
echo "   packaged with $PKG"
"$BT/zipalign" -f 4 "$OUT/base.apk" "$OUT/aligned.apk"

echo "5/6 key"
# المفتاح اللي على الموبايل هو اللي يوقّع. لو مش موجود البناء بيوقف — مش بيعمل مفتاح جديد،
# لأن المفتاح الجديد معناه إن التحديث مش هيتسطّب فوق التطبيق اللي عنده.
if [ ! -f keys/mh.jks ]; then
  echo "مفيش مفتاح توقيع في android/keys/mh.jks"
  echo "مش بعمل مفتاح جديد من نفسي: التحديث لازم يتوقّع بنفس المفتاح اللي متسطّب على الموبايل."
  echo "المفتاح بيتنقل من السيرفر أو من نسخة احتياطية. لو ده أول تنصيب أصلًا: MH_INIT_KEY=1 bash deploy/apk-key.sh"
  exit 1
fi
if [ -z "${MH_KEY_PASS:-}" ]; then
  echo "باسورد المفتاح مش واصل للبناء (MH_KEY_PASS) — اللي بينادي البناء بيقراه من android/keys/mh.pass"
  exit 1
fi
if [ -z "${MH_CERT_SHA256:-}" ]; then
  echo "بصمة الشهادة مش واصلة للبناء (MH_CERT_SHA256) — اللي بينادي البناء بيقراها من android/keys/mh-cert.sha256"
  exit 1
fi

echo "6/6 sign"
"$BT/apksigner" sign --ks keys/mh.jks --ks-pass "pass:$MH_KEY_PASS" --key-pass "pass:$MH_KEY_PASS" \
  --out "$OUT/$APK" "$OUT/aligned.apk"

# البصمة اللي في الـ APK نفسه لازم تكون هي المتسجّلة. لو اختلفت، الملف بيتمسح
# بدل ما يتقدّم لحد ما يكتشف على الموبايل إنه مش هيتسطّب.
got=$("$BT/apksigner" verify --print-certs "$OUT/$APK" | awk '/SHA-256 digest:/{print $NF; exit}' | tr -d ':' | tr 'A-F' 'a-f')
want=$(printf '%s' "$MH_CERT_SHA256" | tr -d ':' | tr 'A-F' 'a-f')
if [ -z "$got" ] || [ "$got" != "$want" ]; then
  rm -f "$OUT/$APK"
  echo "الـ APK متوقّع بمفتاح مختلف عن المتسجّل — اتمسح."
  echo "   المتسجّل: $want"
  echo "   اللي في الملف: ${got:-مقروء}"
  exit 1
fi
"$BT/apksigner" verify --print-certs "$OUT/$APK" | head -4
ls -l "$OUT/$APK"
