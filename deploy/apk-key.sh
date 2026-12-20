#!/usr/bin/env bash
# مفتاح توقيع الـ APK: مكانه، باسورده، بصمته، ورقم البناء.
#
# الحاجات دي كلها بتعيش في android/keys (مش في git):
#   mh.jks             المفتاح نفسه — عمره ما بيتعمل هنا ولا بيتغيّر
#   mh.pass            باسورده، صلاحياته ٦٠٠
#   mh-cert.sha256     بصمة الشهادة (SHA-256) — أول مرة بتتسجّل، وبعد كده بتتقارن
#   version-code       آخر رقم بناء استخدم — رقم واحد بس بيمشي لفوق
#
# بيتنادى من deploy/apk-autobuild.sh و scripts/apk.sh. بيطبع متغيرات شل للبناء:
#   MH_KEY_PASS=... MH_CERT_SHA256=... BUILD_CODE=...
#
# مفتاح جديد بيتعمل في حالة واحدة بس: أول تنصيب، وبأمر صريح —
#   MH_INIT_KEY=1 bash deploy/apk-key.sh
# من غير كده البناء بيوقف ويقول السبب، لأن التحديث لازم يتوقّع بنفس المفتاح
# اللي متسطّب على الموبايل.
set -euo pipefail

APP_DIR=${MH_APP_DIR:-/opt/megaheds-home}
KEYS=${MH_KEYS_DIR:-$APP_DIR/android/keys}
JKS=$KEYS/mh.jks
PASS_FILE=$KEYS/mh.pass
PIN_FILE=$KEYS/mh-cert.sha256
CODE_FILE=$KEYS/version-code
IMAGE=${MH_APK_IMAGE:-mh-android}
# الباسورد اللي كان مكتوب جوّه android/build.sh في أول نسخة. بنستخدمه مرة واحدة بس
# عشان ننقل المفتاح القديم من غير ما يحتاج يتعمل من جديد (ده كان معناه تثبيت يدوي تاني).
LEGACY_PASS=megahome

die() { echo "وقفت: $*" >&2; exit 1; }
norm() { printf '%s' "$1" | tr -d ':' | tr 'A-F' 'a-f'; }

mkdir -p "$KEYS"

# keytool على الهوست لو موجود، وإلا من صورة الأندرويد (المجلد بيتمسل بنفس مساره
# عشان مفيش ترجمة مسارات)
kt() {
  if command -v keytool >/dev/null 2>&1; then
    keytool "$@"
  else
    command -v docker >/dev/null 2>&1 || die "مفيش keytool ولا docker — مش عارف أقرا المفتاح."
    docker run --rm --entrypoint keytool -v "$KEYS":"$KEYS":ro "$IMAGE" "$@"
  fi
}

# ---------- المفتاح: موجود، أو أول تنصيب بأمر صريح ----------
if [ ! -f "$JKS" ]; then
  if [ "${MH_INIT_KEY:-0}" != 1 ]; then
    die "مفيش مفتاح توقيع في $JKS — مش بعمل مفتاح جديد من نفسي، لأن التطبيق اللي على الموبايل متوقّع بمفتاح تاني ومش هيقبل التحديث. لو ده أول تنصيب أصلًا: MH_INIT_KEY=1 bash deploy/apk-key.sh"
  fi
  command -v openssl >/dev/null 2>&1 && pass=$(openssl rand -base64 24 | tr -d '\n/+=') \
    || pass=$(head -c 32 /dev/urandom | base64 | tr -d '\n/+=' | cut -c1-24)
  [ -n "$pass" ] || die "مش عارف أعمل باسورد للمفتاح."
  ( umask 077; printf '%s' "$pass" > "$PASS_FILE" )
  chmod 600 "$PASS_FILE"
  kt -genkeypair -keystore "$JKS" -alias mh -keyalg RSA -keysize 2048 -validity 10000 \
    -storepass "$pass" -keypass "$pass" -dname "CN=Megahed's Home" >/dev/null
  echo "عملت مفتاح توقيع جديد في $JKS (أول تنصيب). الباسورد في $PASS_FILE." >&2
  echo "خد نسخة من المجلد ده: ضياعه معناه إن التطبيق مش هيتحدّث تاني غير بتثبيت يدوي." >&2
fi

# ---------- الباسورد ----------
pass=""
if [ -f "$PASS_FILE" ]; then
  pass=$(cat "$PASS_FILE")
  chmod 600 "$PASS_FILE" 2>/dev/null || true
else
  pass=$LEGACY_PASS
  ( umask 077; printf '%s' "$pass" > "$PASS_FILE" )
  chmod 600 "$PASS_FILE"
  echo "نقلت باسورد المفتاح من السكربت القديم إلى $PASS_FILE (٦٠٠)." >&2
fi

keystore_sha() {
  kt -list -v -keystore "$JKS" -storepass "$1" 2>/dev/null | awk '/SHA256:/{print $2; exit}' | tr -d ':' | tr 'A-F' 'a-f'
}

sha=$(keystore_sha "$pass")
if [ -z "$sha" ]; then
  # ممكن يكون المفتاح اتعمل من الأول بباسورد تاني: بنجرّب القديم مرة واحدة
  if [ "$pass" != "$LEGACY_PASS" ] && [ -n "$(keystore_sha "$LEGACY_PASS")" ]; then
    pass=$LEGACY_PASS
    ( umask 077; printf '%s' "$pass" > "$PASS_FILE" )
    chmod 600 "$PASS_FILE"
    sha=$(keystore_sha "$pass")
    echo "الباسورد القديم هو اللي بيفتح المفتاح — كتبته في $PASS_FILE." >&2
  fi
fi
[ -n "$sha" ] || die "الباسورد اللي في $PASS_FILE مش بيفتح $JKS. حط الباسورد الصح في الملف (٦٠٠) وشغّل تاني."

# ---------- البصمة ----------
if [ -f "$PIN_FILE" ]; then
  pinned=$(norm "$(cat "$PIN_FILE")")
  [ -n "$pinned" ] || die "$PIN_FILE فاضي."
  if [ "$pinned" != "$sha" ]; then
    die "بصمة مفتاح التوقيع اتغيّرت! المتسجّل $pinned واللي في $JKS دلوقتي $sha. مش هبني حاجة بمفتاح مختلف — التطبيق اللي على الموبايل هيرفض التحديث."
  fi
else
  printf '%s' "$sha" > "$PIN_FILE"
  chmod 600 "$PIN_FILE" 2>/dev/null || true
  echo "اتسجّلت بصمة المفتاح: $sha" >&2
fi

# ---------- رقم البناء: بيمشي لفوق بس ----------
last=0
[ -f "$CODE_FILE" ] && last=$(tr -dc '0-9' < "$CODE_FILE" 2>/dev/null || true)
[ -n "$last" ] || last=0
commits=0
git -C "$APP_DIR" rev-parse --verify HEAD >/dev/null 2>&1 && commits=$(git -C "$APP_DIR" rev-list --count HEAD 2>/dev/null || true)
[ -n "$commits" ] || commits=0
code=$(( last + 1 ))
[ "$commits" -gt "$code" ] && code=$commits
printf '%s' "$code" > "$CODE_FILE"

printf 'MH_KEY_PASS=%q\nMH_CERT_SHA256=%s\nBUILD_CODE=%s\n' "$pass" "$sha" "$code"
