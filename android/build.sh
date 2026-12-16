#!/usr/bin/env bash
# Builds the APK with the Android SDK tools only: no Gradle, no Android Studio, no Play Store.
# Runs the same way inside the Docker image and on a machine that already has the SDK.
set -euo pipefail
cd "$(dirname "$0")"
SDK="${ANDROID_SDK_ROOT:-/opt/android-sdk}"
BT="$SDK/build-tools/34.0.0"
PLATFORM="$SDK/platforms/android-34/android.jar"
OUT=build
rm -rf "$OUT"; mkdir -p "$OUT/gen" "$OUT/classes" "$OUT/dex"

echo "1/6 resources"
"$BT/aapt2" compile --dir app/src/main/res -o "$OUT/res.zip"
"$BT/aapt2" link -o "$OUT/base.apk" -I "$PLATFORM" --manifest app/src/main/AndroidManifest.xml \
  -R "$OUT/res.zip" --java "$OUT/gen" --min-sdk-version 23 --target-sdk-version 34 \
  --version-code 1 --version-name 1.0 --auto-add-overlay

echo "2/6 java"
find app/src/main/java "$OUT/gen" -name '*.java' > "$OUT/sources.txt"
javac -source 11 -target 11 -encoding UTF-8 -classpath "$PLATFORM" -d "$OUT/classes" @"$OUT/sources.txt" 2>&1 | grep -v 'bootstrap class path' || true

echo "3/6 dex"
find "$OUT/classes" -name '*.class' > "$OUT/classes.txt"
"$BT/d8" --lib "$PLATFORM" --min-api 23 --output "$OUT/dex" @"$OUT/classes.txt"

echo "4/6 package"
(cd "$OUT/dex" && zip -q -u "../base.apk" classes.dex)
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
