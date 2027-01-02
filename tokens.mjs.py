import re, pathlib

p = pathlib.Path('/downloads/repo/public/style.css')
css = p.read_text(encoding='utf-8')

# ---------- 1) التوكنز ----------
root_anchor = "  --font:\"Noto Sans Arabic\",\"SF Arabic\",\"Geeza Pro\",\"Segoe UI\",Tahoma,system-ui,sans-serif;\n}"
assert root_anchor in css
tokens = """  --font:"Noto Sans Arabic","SF Arabic","Geeza Pro","Segoe UI",Tahoma,system-ui,sans-serif;
  /* ---------- سلّم واحد للخط والانحناء والارتفاع ---------- */
  --fs-12:12px; --fs-14:14px; --fs-16:16px; --fs-20:20px; --fs-28:28px;
  --r-10:10px; --r-14:14px; --r-20:20px; --r-pill:999px;
  --h-36:36px; --h-44:44px; --h-52:52px;
  /* ---------- ألوان مسمّاة: مفيش hex بره البلوك ده ---------- */
  --white:#fff;
  --black:#000;
  --danger-solid:#d1435b;
  --warn-edge:#e0b877;
  --accent-ink:#1e6fd9;
  --accent-ink-2:#14539f;
  --warn-ink:#b0791f;
  --ok-ink:#1c8a4d;
  --hue-blue-1:#2f7fe0; --hue-blue-2:#1b62c4; --hue-blue-3:#1e6fd9; --hue-blue-4:#155bb8;
  --hue-teal-1:#12a0a0; --hue-teal-2:#0c7f7f;
  --hue-green-1:#2f9e5b; --hue-green-2:#1c7a43;
  --hue-amber-1:#cf8a1c; --hue-amber-2:#a86a0c;
  --hue-coral-1:#e06a5c; --hue-coral-2:#c24a3e;
  --hue-violet-1:#7c6ce0; --hue-violet-2:#5e4cc7;
  --sec-teal:#1f9d8b; --sec-coral:#d1603d; --sec-green:#2f8f57; --sec-amber:#c98a12;
}"""
css = css.replace(root_anchor, tokens, 1)

# ---------- 2) الخط ----------
def snap_fs(m):
    v = float(m.group(1))
    if v < 12: t = '12'
    elif v <= 12.5: t = '12'
    elif v < 15: t = '14'
    elif v < 20: t = '16'
    elif v < 24: t = '20'
    else: t = '28'
    return f'font-size:var(--fs-{t})'

css, n_fs = re.subn(r'font-size:\s*([0-9.]+)px', snap_fs, css)

# ---------- 3) الانحناء ----------
def snap_r(m):
    raw = m.group(1).strip()
    if raw in ('50%', '0', '1px', 'inherit') or 'var(--r)' in raw and ' ' in raw:
        return m.group(0)
    if raw in ('var(--r-sm)', '12px', '14px', '16px'): t = 'r-14'
    elif raw in ('var(--r)', '18px', '20px'): t = 'r-20'
    elif raw in ('10px',): t = 'r-10'
    elif raw in ('999px',): t = 'r-pill'
    else: return m.group(0)
    return f'border-radius:var(--{t})'
css, n_r = re.subn(r'border-radius:\s*([^;}]+)', snap_r, css)

# ---------- 4) الارتفاعات ----------
def snap_h(m):
    raw = m.group(1).strip()
    if not raw.endswith('px'): return m.group(0)
    v = float(raw[:-2])
    if v == 0: return m.group(0)
    t = 'h-36' if v < 40 else ('h-44' if v < 50 else 'h-52')
    return f'min-height:var(--{t})'
css, n_h = re.subn(r'min-height:\s*([^;}]+)', snap_h, css)

# ---------- 5) الألوان ----------
CMAP = {
    '#ffffff': 'var(--white)', '#fff': 'var(--white)', '#000': 'var(--black)',
    '#d1435b': 'var(--danger-solid)', '#e0b877': 'var(--warn-edge)',
    '#1e6fd9': 'var(--hue-blue-3)', '#155bb8': 'var(--hue-blue-4)', '#2f7fe0': 'var(--hue-blue-1)', '#1b62c4': 'var(--hue-blue-2)',
    '#12a0a0': 'var(--hue-teal-1)', '#0c7f7f': 'var(--hue-teal-2)',
    '#2f9e5b': 'var(--hue-green-1)', '#1c7a43': 'var(--hue-green-2)',
    '#cf8a1c': 'var(--hue-amber-1)', '#a86a0c': 'var(--hue-amber-2)',
    '#e06a5c': 'var(--hue-coral-1)', '#c24a3e': 'var(--hue-coral-2)',
    '#7c6ce0': 'var(--hue-violet-1)', '#5e4cc7': 'var(--hue-violet-2)',
    '#1f9d8b': 'var(--sec-teal)', '#d1603d': 'var(--sec-coral)', '#2f8f57': 'var(--sec-green)', '#c98a12': 'var(--sec-amber)',
    '#b0791f': 'var(--warn-ink)', '#1c8a4d': 'var(--ok-ink)', '#14539f': 'var(--accent-ink-2)',
}
# البلوكات اللي فيها تعريفات الألوان نفسها متلمسش
roots = [(m.start(), m.end()) for m in re.finditer(r':root[^{]*\{[^}]*\}', css)]
def inside(i): return any(a <= i < b for a, b in roots)
out, last, n_c = [], 0, 0
for m in re.finditer(r'(?<![\w-])(#[0-9a-fA-F]{3,8})\b', css):
    if inside(m.start()): continue
    rep = CMAP.get(m.group(1).lower())
    if not rep: continue
    out.append(css[last:m.start()]); out.append(rep); last = m.end(); n_c += 1
out.append(css[last:])
css = ''.join(out)

p.write_text(css, encoding='utf-8')
print('font-size rules snapped:', n_fs, '| radii:', n_r, '| min-heights:', n_h, '| colours:', n_c)
print('bytes now', len(css.encode()))
