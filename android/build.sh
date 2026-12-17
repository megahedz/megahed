#!/usr/bin/env bash
# Builds the APK with the Android SDK tools only: no Gradle, no Android Studio, no Play Store.
# Runs the same way inside the Docker image and on a machine that already has the SDK.
set -euo pipefail
cd "$(dirname "$0")"
SDK="${ANDROID_SDK_ROOT:-/opt/android-sdk}"
BT="$SDK/build-tools/34.0.0"
PLATFORM="$SDK/platforms/android-34/android.jar"
OUT=build

# كل أداة السكربت بيستخدمها، ولو واحدة ناقصة نقول اسمها بدري بدل ما نقع في نص الطريق
missing=""
for t in "$BT/aapt2" "$BT/d8" "$BT/zipalign" "$BT/apksigner" "$PLATFORM"; do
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
if ! javac -source 11 -target 11 -encoding UTF-8 -classpath "$PLATFORM" -d "$OUT/classes" @"$OUT/sources.txt" > "$OUT/javac.log" 2>&1; then
  cat "$OUT/javac.log"
  echo "الكومبايل فشل — مفيش APK"
  exit 1
fi
grep -v 'bootstrap class path' "$OUT/javac.log" || true
# كل كلاس لازم يكون اتبني، وإلا يبقى فيه ملف اتسقط في السكات
for c in MainActivity ReminderService LocationService Shell Crash Prefs BootReceiver BuildInfo; do
  [ -f "$OUT/classes/eg/megahed/home/$c.class" ] || { echo "ناقص كلاس: $c"; exit 1; }
done

echo "3/6 dex"
find "$OUT/classes" -name '*.class' > "$OUT/classes.txt"
"$BT/d8" --lib "$PLATFORM" --min-api 23 --output "$OUT/dex" @"$OUT/classes.txt"

echo "4/6 package"
# zip لو موجودة، وإلا jar (موجودة مع أي JDK) — الاتنين بيدخلوا classes.dex في الـ APK نفسه
PKG="${PKG_TOOL:-auto}"
if [ "$PKG" = auto ]; then if command -v zip >/dev/null 2>&1; then PKG=zip; else PKG=jar; fi; fi
if [ "$PKG" = zip ]; then (cd "$OUT/dex" && zip -q -u "../base.apk" classes.dex)
else (cd "$OUT/dex" && jar uf ../base.apk classes.dex); fi
echo "   packaged with $PKG"
"$BT/zipalign" -f 4 "$OUT/base.apk" "$OUT/aligned.apk"

echo "5/6 key"
mkdir -p keys
if [ ! -f keys/mh.jks ]; then
  keytool -genkeypair -keystore keys/mh.jks -alias mh -keyalg RSA -keysize 2048 -validity 10000 \
    -storepass megahome -keypass megahome -dname "CN=Megahed's Home" >/dev/null 2>&1
  echo "   made a new signing key in android/keys/mh.jks - keep it, updates must be signed with the same one"
fi

echo "6/6 sign"
"$BT/apksigner" sign --ks keys/mh.jks --ks-pass pass:megahome --key-pass pass:megahome \
  --out "$OUT/$APK" "$OUT/aligned.apk"
"$BT/apksigner" verify --print-certs "$OUT/$APK" | head -4
ls -l "$OUT/$APK"
