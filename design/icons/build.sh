#!/usr/bin/env bash
# كل صور الأيقونة بتتولّد من design/icons/src/*.svg — مفيش صورة مرسومة بالإيد في أي مكان.
# بيتشغّل على أي جهاز فيه ImageMagick ٧ (magick).
set -euo pipefail
cd "$(dirname "$0")"
S=src
R=../../android/app/src/main/res
PUB=../../public
need() { command -v magick >/dev/null || { echo "محتاج ImageMagick 7 (magick)"; exit 1; }; }
need
r() { magick -background none "$1" -resize "$2" -depth 8 "$3"; }

# الويب: ١٩٢ و٥١٢، وآبل ١٨٠ من غير شفافية، وmaskable بحواف آمنة
r $S/icon.svg 192x192 $PUB/icon-192.png
r $S/icon.svg 512x512 $PUB/icon-512.png
r $S/icon-bleed.svg 180x180 $PUB/apple-touch-icon.png
r $S/icon-bleed.svg 512x512 $PUB/icon-maskable-512.png
r $S/badge.svg 96x96 $PUB/badge-96.png

# أيقونة أندرويد القديمة (قبل أندرويد ٨) بكل الكثافات، والمستديرة كمان
for d in mdpi:48 hdpi:72 xhdpi:96 xxhdpi:144 xxxhdpi:192; do
  n=${d%%:*}; px=${d##*:}
  mkdir -p $R/mipmap-$n
  r $S/icon.svg ${px}x${px} $R/mipmap-$n/ic_launcher.png
  r $S/round.svg ${px}x${px} $R/mipmap-$n/ic_launcher_round.png
done

# الأيقونة المتكيّفة (أندرويد ٨+): طبقة قدّام + خلفية + طبقة أحادية اللون
for d in mdpi:108 hdpi:162 xhdpi:216 xxhdpi:324 xxxhdpi:432; do
  n=${d%%:*}; px=${d##*:}
  mkdir -p $R/drawable-$n
  r $S/foreground.svg ${px}x${px} $R/drawable-$n/ic_launcher_foreground.png
  r $S/monochrome.svg ${px}x${px} $R/drawable-$n/ic_launcher_monochrome.png
done
# أيقونة الإشعارات الصغيرة في الشل: أبيض على شفاف
for d in mdpi:24 hdpi:36 xhdpi:48 xxhdpi:72 xxxhdpi:96; do
  n=${d%%:*}; px=${d##*:}
  mkdir -p $R/drawable-$n
  r $S/badge.svg ${px}x${px} $R/drawable-$n/ic_stat_reminder.png
done

echo "الأيقونات اتولّدت من $S"
