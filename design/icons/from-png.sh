#!/usr/bin/env bash
# الأيقونة اللي اختارها (صورة ٥١٢) هي المصدر الوحيد: السكربت ده بيطلّع منها كل النسخ —
# الويب، وأيقونة أندرويد القديمة والمستديرة، والطبقات المتكيّفة، والأيقونة الأحادية،
# وأيقونة الإشعارات الصغيرة. كلها من ملف واحد فمفيش نسخة بتفضل قديمة.
#   bash design/icons/from-png.sh path/to/icon.png
set -euo pipefail
cd "$(dirname "$0")"
SRC=${1:-/downloads/megaheds-home-icon-02-depth-512-06d01731.png}
[ -f "$SRC" ] || { echo "مش لاقي الصورة: $SRC"; exit 1; }
command -v magick >/dev/null || { echo "محتاج ImageMagick 7 (magick)"; exit 1; }
R=../../android/app/src/main/res
PUB=../../public
TOP=$(magick "$SRC" -depth 8 -crop 1x1+0+0 +repage -format '%[hex:p{0,0}]' info: | cut -c1-6)
BOT=$(magick "$SRC" -depth 8 -crop 1x1+0+511 +repage -format '%[hex:p{0,0}]' info: | cut -c1-6)
r() { magick -background none "$1" -resize "$2" -depth 8 "$3"; }
# سيلويت أبيض على شفاف: البيت والشمس فاتحين، والخلفية غامقة
sil() { magick -background none "$1" -resize "$2" -colorspace gray -threshold 90% -transparent black -depth 8 "$3"; }

# الويب
r "$SRC" 192x192 $PUB/icon-192.png
r "$SRC" 512x512 $PUB/icon-512.png
magick "$SRC" -resize 180x180 -background "#$TOP" -alpha remove -alpha off -depth 8 $PUB/apple-touch-icon.png
# maskable: المحتوى جوه ٨٠٪ والباقي بتدرّج نفس الأيقونة
magick "$SRC" -resize 410x410 \( -size 512x512 "xc:#$TOP" \) +swap -gravity center -composite -depth 8 $PUB/icon-maskable-512.png
sil "$SRC" 96x96 $PUB/badge-96.png
# icon.svg: نفس الصورة مدمجة جوّه SVG عشان الشعار في شاشة الدخول والمانيفست
magick "$SRC" -resize 512x512 -depth 8 /tmp/mh-icon-512.png
{ printf '<?xml version="1.0" encoding="UTF-8"?>\n'
  printf '<!-- أيقونة البرنامج: نفس صورة design/icons مدمجة هنا، عشان الشعار في الويب -->\n'
  printf '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">\n'
  printf '  <image width="512" height="512" href="data:image/png;base64,'
  base64 -w0 /tmp/mh-icon-512.png
  printf '"/>\n</svg>\n'
} > $PUB/icon.svg

# أيقونة أندرويد القديمة (قبل ٨) والمستديرة
for d in mdpi:48 hdpi:72 xhdpi:96 xxhdpi:144 xxxhdpi:192; do
  n=${d%%:*}; px=${d##*:}
  mkdir -p $R/mipmap-$n
  r "$SRC" ${px}x${px} $R/mipmap-$n/ic_launcher.png
  magick "$SRC" -resize ${px}x${px} \( -size ${px}x${px} xc:none -fill white -draw "circle $((px/2)),$((px/2)) $((px/2)),0" \) -alpha off -compose CopyOpacity -composite -depth 8 $R/mipmap-$n/ic_launcher_round.png
done

# الطبقات المتكيّفة (أندرويد ٨+): قدّام = الأيقونة كاملة على كانفس ١٠٨dp، والأحادية سيلويت
for d in mdpi:108 hdpi:162 xhdpi:216 xxhdpi:324 xxxhdpi:432; do
  n=${d%%:*}; px=${d##*:}
  mkdir -p $R/drawable-$n
  r "$SRC" ${px}x${px} $R/drawable-$n/ic_launcher_foreground.png
  inner=$((px*66/100))
  sil "$SRC" ${inner}x${inner} /tmp/mh-mono.png
  magick -size ${px}x${px} xc:none /tmp/mh-mono.png -gravity center -composite -depth 8 $R/drawable-$n/ic_launcher_monochrome.png
done

# أيقونة الإشعارات الصغيرة في الشل: أبيض على شفاف (أندرويد بياخد الشفافية بس)
for d in mdpi:24 hdpi:36 xhdpi:48 xxhdpi:72 xxxhdpi:96; do
  n=${d%%:*}; px=${d##*:}
  mkdir -p $R/drawable-$n
  sil "$SRC" ${px}x${px} $R/drawable-$n/ic_stat_reminder.png
done

# خلفية الأيقونة المتكيّفة: نفس تدرّج الصورة (أعلى وأسفل)
cat > $R/drawable/ic_launcher_background.xml <<XML
<?xml version="1.0" encoding="utf-8"?>
<!-- خلفية الأيقونة المتكيّفة: نفس تدرّج صورة الأيقونة، من فوق لتحت -->
<shape xmlns:android="http://schemas.android.com/apk/res/android" android:shape="rectangle">
  <gradient android:startColor="#$TOP" android:endColor="#$BOT" android:angle="270" />
</shape>
XML
echo "الأيقونات اتولّدت من $(basename "$SRC") — فوق #$TOP وتحت #$BOT"
