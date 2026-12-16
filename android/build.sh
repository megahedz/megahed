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

rm -rf "$OUT"; mkdir -p "$OUT/gen" "$OUT/classes" "$OUT/dex"

echo "1/6 resources"
"$BT/aapt2" compile --dir app/src/main/res -o "$OUT/res.zip"
"$BT/aapt2" link -o "$OUT/base.apk" -I "$PLATFORM" --manifest app/src/main/AndroidManifest.xml \
  -R "$OUT/res.zip" -A app/src/main/assets --java "$OUT/gen" --min-sdk-version 23 --target-sdk-version 34 \
  --version-code 1 --version-name 1.0 --auto-add-overlay

echo "2/6 java"
find app/src/main/java "$OUT/gen" -name '*.java' > "$OUT/sources.txt"
javac -source 11 -target 11 -encoding UTF-8 -classpath "$PLATFORM" -d "$OUT/classes" @"$OUT/sources.txt" 2>&1 | grep -v 'bootstrap class path' || true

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
  --out "$OUT/megaheds-home.apk" "$OUT/aligned.apk"
"$BT/apksigner" verify --print-certs "$OUT/megaheds-home.apk" | head -4
ls -l "$OUT/megaheds-home.apk"
