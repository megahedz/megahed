#!/usr/bin/env python3
"""توليد أيقونة Megahed's Home من الأشكال الأساسية اللي رسمها صاحب البيت.

الهندسة كلها مقيسة من صورته في مساحة ٢٥٦×٢٥٦ (القناع الأبيض + القناع الدهبي):
  السقف: خط بسمك ثابت من طرف لطرف عبر القمة، بأطراف مدوّرة (round cap) ووصلة مدوّرة
         (round join) — عشان كده السقف بيطلع بره الجسم وبيبان أزرق تحته.
  الجسم: مستطيل بأركان مدوّرة.
  الباب: مستطيل مدوّر، قاعه على قاع الجسم بالظبط.
الملفات بتتكتب في src/ والنِّسب بتتحوّل لمساحة ٥١٢ بمقياس ٢.
"""
import pathlib

S = 2.0                      # 256 -> 512
# السقف (مساحة ٢٥٦)
ROOF_L = (48.0, 129.3)
ROOF_A = (130.0, 64.5)
ROOF_R = (207.0, 129.8)
ROOF_W = 15.8
# الجسم
BODY = (69.0, 70.0, 118.0, 131.0, 8.0)      # x, y, w, h, r  (القاع ٢٠١، والقمة بتمشي على السقف)
# الباب
DOOR = (113.0, 148.0, 31.0, 53.0, 4.5)      # القاع ٢٠١ = قاع الجسم
# الشمس
SUN = (177.0, 80.5, 28.5)


def rr(x, y, w, h, r):
    return (f"M {x+r:.2f} {y:.2f} H {x+w-r:.2f} A {r:.2f} {r:.2f} 0 0 1 {x+w:.2f} {y+r:.2f} "
            f"V {y+h-r:.2f} A {r:.2f} {r:.2f} 0 0 1 {x+w-r:.2f} {y+h:.2f} "
            f"H {x+r:.2f} A {r:.2f} {r:.2f} 0 0 1 {x:.2f} {y+h-r:.2f} "
            f"V {y+r:.2f} A {r:.2f} {r:.2f} 0 0 1 {x+r:.2f} {y:.2f} Z")


def sc(p):
    return f"{p[0]*S:.2f} {p[1]*S:.2f}"


ROOF = (f'<path fill="none" stroke="#ffffff" stroke-width="{ROOF_W*S:.2f}" '
        f'stroke-linecap="round" stroke-linejoin="round" '
        f'd="M {sc(ROOF_L)} L {sc(ROOF_A)} L {sc(ROOF_R)}"/>')
def body_path():
    """الجسم: قمته بتمشي على خط منتصف السقف بالظبط، فالاتنين بيتلحموا في شكل واحد،
    والسقف بيطلع بره الجسم من الجناب — وده اللي بيعمل الفراغ الأزرق تحت الطرفين."""
    x, _, w, h, r = BODY
    x0, x1 = x, x + w
    ax, ay = ROOF_A
    yl = ay + (ax - x0) * (ROOF_L[1] - ay) / (ax - ROOF_L[0])
    yr = ay + (x1 - ax) * (ROOF_R[1] - ay) / (ROOF_R[0] - ax)
    yb = BODY[1] + h
    return (f"M {x0*S:.2f} {yl*S:.2f} L {ax*S:.2f} {ay*S:.2f} L {x1*S:.2f} {yr*S:.2f} "
            f"V {(yb-r)*S:.2f} A {r*S:.2f} {r*S:.2f} 0 0 1 {(x1-r)*S:.2f} {yb*S:.2f} "
            f"L {(x0+r)*S:.2f} {yb*S:.2f} A {r*S:.2f} {r*S:.2f} 0 0 1 {x0*S:.2f} {(yb-r)*S:.2f} Z")


BODY_D = body_path() + " " + rr(DOOR[0]*S, DOOR[1]*S, DOOR[2]*S, DOOR[3]*S, DOOR[4]*S)
BODY_P = f'<path fill="#ffffff" fill-rule="evenodd" d="{BODY_D}"/>'
SUN_P = f'<circle cx="{SUN[0]*S:.2f}" cy="{SUN[1]*S:.2f}" r="{SUN[2]*S:.2f}" fill="url(#sun)"/>'

DEFS = """  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#3a86e2"/>
      <stop offset="1" stop-color="#14508f"/>
    </linearGradient>
    <radialGradient id="sun" cx="0.32" cy="0.28" r="0.9">
      <stop offset="0" stop-color="#ffe08a"/>
      <stop offset="0.5" stop-color="#f7c247"/>
      <stop offset="1" stop-color="#e08b1c"/>
    </radialGradient>
  </defs>
"""

HEAD = '<?xml version="1.0" encoding="UTF-8"?>\n'


def svg(comment, bg, scale, with_sun):
    inner = (SUN_P + "\n  " if with_sun else "") + ROOF + "\n  " + BODY_P
    g = f'  <g transform="translate(256 256) scale({scale}) translate(-256 -256)">\n  {inner}\n  </g>\n'
    return (HEAD + f"<!-- {comment} -->\n" + '<svg xmlns="http://www.w3.org/2000/svg" '
            'width="512" height="512" viewBox="0 0 512 512">\n' + DEFS + bg + g + "</svg>\n")


FILES = {
    "icon.svg": svg("أيقونة Megahed's Home — سقف بسمك ثابت بأطراف مدوّرة، جسم مستطيل مدوّر، باب مدوّر. "
                    "الهندسة مقيسة من صورته، مفيش خط مرسوم بالإيد.",
                    '  <rect width="512" height="512" rx="100" ry="100" fill="url(#bg)"/>\n', 1.0, True),
    "icon-bleed.svg": svg("نفس الرسم على مربع كامل من غير حواف مدوّرة: آبل وأيقونة maskable بيقصّوا همّا الشكل",
                          '  <rect width="512" height="512" fill="url(#bg)"/>\n', 0.86, True),
    "foreground.svg": svg("طبقة الأيقونة المتكيّفة: البيت والشمس على شفاف جوه المنطقة الآمنة",
                          "", 0.62, True),
    "monochrome.svg": svg("الأحادية: البيت لوحده أبيض على شفاف", "", 0.62, False),
    # شارة الإشعار: ٢٤dp في شريط الحالة، والبيت واخد ٢٠ من ٢٤ زي دليل أندرويد (٢dp هامش).
    # البيت في مساحة ٢٥٦ عرضه ١٧٥، فالمقياس 1.22 بيخليه ٢٠dp بالظبط.
    "badge.svg": svg("شارة الإشعار (٢٤dp): البيت أبيض على شفاف، جوّه الهامش الآمن", "", 1.18, False),
}

here = pathlib.Path(__file__).resolve().parent / "src"
for name, text in FILES.items():
    (here / name).write_text(text, encoding="utf-8")
    print("wrote", name)
