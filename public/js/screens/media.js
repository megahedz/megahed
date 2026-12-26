// الميديا من MiniDLNA.

import { pi } from '/icons.js';
import { $app, ICON, act, api, closeSheet, esc, nf, sheet, shell, state, swipePeriod, toast } from '../core.js';
import { render } from '../router.js';

export const MI = {
  dir: pi('folder'), audio: pi('music-notes'), image: pi('image'), file: pi('file'), video: pi('film-slate'),
};

export const sizeAr = (b) => (!b ? '' : b >= 1e9 ? `${(b / 1e9).toFixed(1)} جيجا` : b >= 1e6 ? `${Math.round(b / 1e6)} ميجا` : `${Math.round(b / 1e3)} كيلو`);

export const durAr = (s) => { const m = String(s || '').match(/(\d+):(\d{2}):(\d{2})/); return m ? `${Number(m[1]) ? Number(m[1]) + ':' : ''}${m[2]}:${m[3]}` : ''; };

// زر الرجوع في أندرويد: كل فولدر بيفتح بيحط خطوة في تاريخ المتصفح، فالرجوع بيرجع فولدر
// بدل ما يخرج من البرنامج. (قبل كده المكدّس كان في الذاكرة بس، فالهاتف كان بيلاقي تاريخ
// فاضي ويقفل التطبيق.)
function popMediaFolder() {
  const st = state.mediaStack;
  if (!st || st.length <= 1) return false;
  state.mediaStack = st.slice(0, -1);
  render();
  return true;
}
if (typeof window !== 'undefined') window.addEventListener('popstate', () => { if (location.hash.startsWith('#/media')) popMediaFolder(); });

export async function mediaView() {
  const stack = state.mediaStack || [{ id: '0', title: 'الميديا' }];
  const cur = stack[stack.length - 1];
  const d = await api('GET', `/api/media?parent=${encodeURIComponent(cur.id)}`);
  const dirs = d.items.filter((i) => i.is_dir); const files = d.items.filter((i) => !i.is_dir);
  shell('media', `
  <div class="mnav">${stack.length > 1 ? '<button class="link" id="up">' + ICON.chevron + ' رجوع</button>' : '<span class="w52"></span>'}<b>${esc(cur.title)}</b><button class="link fs13" id="mreport">تقرير</button></div>
  ${!d.ok ? `<div class="warnbox">${esc(d.why)}</div>
    ${d.detail ? `<div class="warnbox tstart" dir="ltr">${esc(d.detail)}</div>` : ''}
    ${d.debug ? `<details class="card"><summary>الطلب اللي اتبعت والرد</summary>
      <pre class="keyline" dir="ltr">${esc(`POST ${d.debug.url}\nSOAPACTION: ${d.debug.action}\n\n${d.debug.body}`)}</pre></details>` : ''}
    <button class="btn alt sm mt10" id="mretry" type="button">جرّب تاني</button>
    <div class="sub empty10">لو الخدمة واقفة، شيلها وشغّلها من شاشة السيرفر — مفيش حاجة محتاجة أمر على الكمبيوتر.</div>` : ''}
  ${d.ok && !d.items.length ? '<div class="empty">الفولدر فاضي</div>' : ''}
  ${dirs.length ? `<section class="card"><h2>فولدرات (${nf.format(dirs.length)})</h2><div class="mgrid">${dirs.map((i) => `<button class="mcard" data-open="${esc(i.id)}" data-title="${esc(i.title)}" type="button">
    <div class="mcover-wrap">${MI.dir}${i.cover ? `<img class="mcover" src="${esc(i.cover.url)}" alt="" loading="lazy" decoding="async" onerror="this.remove()">` : ''}</div>
    <span class="mname">${esc(i.title)}</span></button>`).join('')}</div></section>` : ''}
  ${files.length ? `<section class="card"><h2>ملفات (${nf.format(files.length)})</h2><div class="mthumbs">${files.map((i) => {
    // الشل الأندرويد بيفتح الفيديو في VLC، وVLC بيشغّل mkv/avi/كل حاجة — فمش من العدل
    // نعلّمها «مش بيتشغل» لأن المتصفح لوحده مابيعرفهاش.
    const byShell = !!(typeof window !== 'undefined' && window.MHPlayer && i.stream && (i.kind === 'video' || i.kind === 'audio'));
    const can = i.playable || byShell;
    const label = byShell && !i.playable ? 'VLC' : i.kind === 'video' ? 'فيديو' : i.kind === 'audio' ? 'صوت' : 'صورة';
    // مصغّرات المحتوى نفسه: الصورة نفسها، أو thumb الفيديو، أو أيقونة النوع
    return `<div class="mthumb ${can ? '' : 'off'}" ${can ? `data-play="${esc(i.id)}"` : `data-cant="${esc(i.why)}"`}>
    <div class="mthumbimg">${i.thumb ? `<img src="${esc(i.thumb)}" alt="" loading="lazy" onerror="this.remove()">` : `<span class="mticon">${MI[i.kind] || MI.file}</span>`}${i.kind === 'video' ? '<span class="mplay">▶</span>' : ''}</div>
    <div class="mthumbname">${esc(i.title)}</div>
    <div class="mthumbsub">${can ? label : 'مش بيتشغل'}${i.duration ? ' · ' + durAr(i.duration) : ''}</div>
  </div>`;
  }).join('')}</div></section>` : ''}
  ${d.ok ? `<div class="sub note3">الملفات بتمر من السيرفر، فبتشتغل وإنت في البيت أو بره على تيلسكيل أو على الفانل العام. الفيديوهات الكبيرة على بيانات الموبايل بتحتاج وقت تحميل، والسياق بيتحمّل أول شوية ويفضل شغال.</div>` : ''}`);
  const up = document.getElementById('up');
  // «رجوع» بيمشي مع تاريخ المتصفح (فنفس الخطوة بترجع بزر الموبايل)، ولو مفيش خطوة محفوظة بينقص المكدّس
  if (up) up.onclick = () => {
    if (history.state && history.state.media) { history.back(); return; }   // الرجوع بيمشي مع تاريخ المتصفح
    state.mediaStack = stack.slice(0, -1); render();
  };
  const mretry = document.getElementById('mretry');
  if (mretry) mretry.onclick = () => act(async () => { await mediaView(); });
  const rep = document.getElementById('mreport');
  if (rep) rep.onclick = () => act(async () => {
    const r = await api('GET', '/api/media/report');
    sheet(`<div class="player"><h2>تقرير الفولدرات</h2>
      <div class="sub">${nf.format(r.files)} ملف في ${nf.format(r.rows.length)} فولدر${r.truncated ? ' (التقرير طويل، وقف عند حد)' : ''}</div>
      <div class="scroll52">${r.rows.map((x) => `<div class="row"><div><div class="t">${esc(x.path)}</div><div class="m">${x.error ? 'خطأ: ' + esc(x.error) : `${nf.format(x.files)} ملف · ${sizeAr(x.bytes) || '—'}${x.newest ? ' · أحدث ' + esc(x.newest) : ''}`}</div></div></div>`).join('')}</div>
      <button class="btn ghost mt12" id="cancelsheet" type="button">اقفل</button></div>`).querySelector('#cancelsheet').onclick = closeSheet;
  });
  $app.querySelectorAll('[data-open]').forEach((r) => {
    r.onclick = () => {
      state.mediaStack = [...stack, { id: r.dataset.open, title: r.dataset.title }];
      try { history.pushState({ media: state.mediaStack.length }, '', location.hash || '#/media'); } catch { /* متصفح قديم */ }
      render();
    };
  });
  $app.querySelectorAll('[data-cant]').forEach((r) => { r.onclick = () => toast(r.dataset.cant); });
  $app.querySelectorAll('[data-play]').forEach((r) => {
    r.onclick = () => {
      const it = files.find((x) => String(x.id) === r.dataset.play); if (!it) return;
      // في التطبيق: VLC الأصلي هو اللي بيشغّل (mkv وكل حاجة)، والرابط الموقّع هو اللي بياخده.
      // mp4/webm/mp3… المتصفح بيعرفهم: بيتشغّلوا جوه التطبيق في المشغّل اللي في الشاشة.
      const shellPlayer = typeof window !== 'undefined' ? window.MHPlayer : null;
      if (shellPlayer && it.stream && !it.playable && (it.kind === 'video' || it.kind === 'audio')) {
        const i = files.indexOf(it);
        const nxt = files.slice(i + 1).find((x) => x.stream && (x.kind === 'video' || x.kind === 'audio'));
        try {
          if (typeof shellPlayer.queue === 'function') shellPlayer.queue(nxt ? nxt.stream : '');
          if (shellPlayer.play(it.stream, it.title, 0)) { toast('بيفتح في VLC'); return; }
        } catch { /* الشل القديم: بنكمل بالويب */ }
      }
      openPlayer(files, it);
    };
  });
}

// ---------- المشغّل ----------
// شاشة واحدة بتملأ الشاشة: الفيديو/الصورة في النص، شريط فوق (اقفل + الاسم + ملء الشاشة)، وشريط تحت
// (تشغيل/وقفة + الوقت + شريط التقديم). اللمسة على الصورة بتوقف وتشغّل، والسحب الأفقي بيقدّم،
// والسحب الرأسي على اليمين سطوع وعلى الشمال صوت. كل إيماءة بتقرر نفسها من أول ١٤ بكسل، فمفيش
// اتنين بيتخانقوا على نفس الحركة.
const CLOCK = (t) => { const x = Math.max(0, Math.floor(Number(t) || 0)); return `${Math.floor(x / 60)}:${String(x % 60).padStart(2, '0')}`; };

export function openPlayer(files, it) {
  const isImg = it.kind === 'image';
  const tag = it.kind === 'audio' ? 'audio' : isImg ? 'img' : 'video';
  const imgs = files.filter((x) => x.kind === 'image' && x.url);
  const at = isImg ? Math.max(0, imgs.findIndex((x) => String(x.id) === String(it.id))) : -1;
  const s = sheet(`<div class="pl">
    <div class="plstage" id="plstage">
      <${tag} class="plmedia" id="plmedia" src="${esc(it.url)}" playsinline preload="metadata" ${isImg ? 'alt=""' : 'autoplay'}></${tag}>
      <div class="pltop">
        <button class="plbtn" id="plclose" type="button" aria-label="اقفل">${pi('x')}</button>
        <span class="pltitle">${esc(it.title)}</span>
        <button class="plbtn" id="plfs" type="button" aria-label="ملء الشاشة">${pi('arrows-out')}</button>
      </div>
      <div class="plhint" id="plhint" hidden></div>
      ${isImg ? '' : `<div class="plbar" id="plbar">
        <button class="plbtn" id="plplay" type="button" aria-label="تشغيل">${pi('play')}</button>
        <span class="pltime" id="plnow">0:00</span>
        <input class="plseek" id="plseek" type="range" min="0" max="1000" value="0" step="1" aria-label="التقدّم">
        <span class="pltime" id="plend">0:00</span>
      </div>`}
      ${isImg && imgs.length > 1 ? `<div class="plcount" id="plcount">${nf.format(at + 1)} / ${nf.format(imgs.length)}</div>` : ''}
    </div>
  </div>`);
  const stage = s.querySelector('#plstage');
  const media = s.querySelector('#plmedia');
  const wrap = document.getElementById('sheetwrap');
  const playBtn = s.querySelector('#plplay');
  const seek = s.querySelector('#plseek');
  const nowEl = s.querySelector('#plnow');
  const endEl = s.querySelector('#plend');
  const hint = s.querySelector('#plhint');
  const fsBtn = s.querySelector('#plfs');

  // ملء الشاشة الحقيقي: الشل بيخفي أشرطة النظام ويخلي الشاشة تدور مع الموبايل، والمتصفح بياخد
  // Fullscreen API. الاتنين بيتنادوا من نفس المكان، فالشكل واحد في التطبيق وفي المتصفح.
  let full = false;
  const setFull = (on) => {
    full = !!on;
    stage.classList.toggle('pl-full', full);
    document.documentElement.classList.toggle('pfull', full);
    if (wrap) wrap.classList.toggle('pfull', full);
    if (fsBtn) fsBtn.innerHTML = pi(full ? 'arrows-in' : 'arrows-out');
    try { if (window.MHPlayer) { full ? window.MHPlayer.enter() : window.MHPlayer.exit(); } } catch { /* متصفح */ }
    if (!window.MHPlayer) {
      try {
        if (full && stage.requestFullscreen && !document.fullscreenElement) stage.requestFullscreen().catch(() => {});
        if (!full && document.fullscreenElement) document.exitFullscreen().catch(() => {});
      } catch { /* متصفح قديم */ }
    }
  };

  let hintTimer = 0;
  const flash = (text) => {
    if (!hint) return;
    hint.textContent = text; hint.hidden = false;
    clearTimeout(hintTimer);
    hintTimer = setTimeout(() => { hint.hidden = true; }, 900);
  };

  if (media && !isImg) {
    const paint = () => {
      const playing = !media.paused && !media.ended;
      if (playBtn) playBtn.innerHTML = pi(playing ? 'pause' : 'play');
      if (nowEl) nowEl.textContent = CLOCK(media.currentTime);
      if (endEl) endEl.textContent = CLOCK(media.duration);
      if (seek && media.duration) seek.value = String(Math.round((media.currentTime / media.duration) * 1000));
    };
    // التشغيل/الوقفة: دالة واحدة بس هي اللي بتغيّر الحالة، والزرار بيمنع الحدث إنه يوصل للصورة —
    // ده اللي كان بيخلي الضغطة تتلغى في نفسها (الزرار والصورة الاتنين بيقلبوا الحالة).
    const toggle = () => {
      if (media.paused || media.ended) { const p = media.play(); if (p && p.catch) p.catch(() => {}); }
      else media.pause();
    };
    if (playBtn) playBtn.addEventListener('click', (e) => { e.stopPropagation(); toggle(); });
    if (seek) {
      seek.addEventListener('pointerdown', (e) => e.stopPropagation());
      seek.addEventListener('input', () => { if (media.duration) media.currentTime = (Number(seek.value) / 1000) * media.duration; });
    }
    ['timeupdate', 'play', 'pause', 'ended', 'loadedmetadata', 'seeked', 'durationchange'].forEach((ev) => media.addEventListener(ev, paint));
    media.addEventListener('error', () => { if (hint) { hint.textContent = 'مش قادر أشغّل الملف ده'; hint.hidden = false; } });
    paint();
  }

  if (s.querySelector('#plclose')) s.querySelector('#plclose').onclick = (e) => { e.stopPropagation(); setFull(false); closeSheet(); };
  if (fsBtn) fsBtn.onclick = (e) => { e.stopPropagation(); setFull(!full); };

  // ---- الإيماءات ----
  let g = null;
  const W = () => stage.clientWidth || 1;
  stage.addEventListener('pointerdown', (e) => {
    if (e.target.closest('.plbar') || e.target.closest('.pltop')) return;
    g = { x: e.clientX, y: e.clientY, mode: '', side: e.clientX > W() / 2 ? 1 : -1,
      t0: media && !isImg ? Number(media.currentTime) || 0 : 0,
      dur: media && !isImg ? Number(media.duration) || 0 : 0, step: 0, target: 0, moved: false };
    try { stage.setPointerCapture(e.pointerId); } catch { /* مش لازم */ }
  });
  stage.addEventListener('pointermove', (e) => {
    if (!g) return;
    const dx = e.clientX - g.x, dy = e.clientY - g.y;
    if (!g.mode) {
      if (Math.abs(dx) < 14 && Math.abs(dy) < 14) return;
      g.mode = isImg ? 'swipe' : (Math.abs(dx) > Math.abs(dy) * 1.15 ? 'seek' : 'edge');
      g.moved = true;
      if (g.mode === 'edge') g.step = 0;
    }
    if (g.mode === 'seek' && g.dur > 0) {
      // السحب على كل عرض الشاشة = لحد ٣ دقايق: مسافة معقولة تتحكم في التقديم بدقة
      const span = Math.min(g.dur, 180);
      const delta = (dx / W()) * span;
      g.target = Math.min(g.dur, Math.max(0, g.t0 + delta));
      if (hint) { hint.textContent = `${CLOCK(g.target)} / ${CLOCK(g.dur)}`; hint.hidden = false; clearTimeout(hintTimer); }
    } else if (g.mode === 'edge') {
      const want = Math.trunc(dy / 26);
      while (g.step < want) {
        g.step++;
        try { if (!window.MHPlayer) break; g.side > 0 ? window.MHPlayer.brightness(0.06) : window.MHPlayer.volume(1); } catch { /* متصفح */ }
      }
      while (g.step > want) {
        g.step--;
        try { if (!window.MHPlayer) break; g.side > 0 ? window.MHPlayer.brightness(-0.06) : window.MHPlayer.volume(-1); } catch { /* متصفح */ }
      }
    }
  });
  const finish = (e) => {
    if (!g) return;
    const was = g; g = null;
    if (was.mode === 'seek' && was.dur > 0 && media) {
      media.currentTime = was.target;
      flash(`${CLOCK(was.target)} / ${CLOCK(was.dur)}`);
      if (hint) { clearTimeout(hintTimer); hintTimer = setTimeout(() => { hint.hidden = true; }, 700); }
    } else if (was.mode === 'swipe' && isImg && imgs.length > 1) {
      const dx = e && e.clientX != null ? e.clientX - was.x : 0;
      if (Math.abs(dx) > 40) showImg(dx < 0 ? 1 : -1);
    } else if (!was.moved && !isImg) {
      // لمسة من غير سحب: تشغيل/وقفة
      if (media) { if (media.paused || media.ended) { const p = media.play(); if (p && p.catch) p.catch(() => {}); } else media.pause(); }
    } else if (!was.moved && isImg) {
      setFull(!full);
    }
  };
  stage.addEventListener('pointerup', finish);
  stage.addEventListener('pointercancel', () => { g = null; });

  // صور: سحب بين صور الفولدر
  let idx = at;
  function showImg(dir) {
    if (!imgs.length) return;
    idx = (idx + dir + imgs.length) % imgs.length;
    if (media) media.src = imgs[idx].url;
    const c = s.querySelector('#plcount'); if (c) c.textContent = `${nf.format(idx + 1)} / ${nf.format(imgs.length)}`;
  }
  if (isImg) {
    swipePeriod(stage, { prev: () => showImg(-1), next: () => showImg(1) });
    setFull(true);
  } else if (it.kind === 'video') {
    setFull(true);
  }
  return s;
}

// ---------- المواعيد: appointments only, a note on each one goes to the other phone ----------
