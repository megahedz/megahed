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
    <div class="sub empty10">لو الخدمة واقفة على السيرفر: <span dir="ltr">sudo systemctl restart minidlna</span> (أو الكونتينر بتاعها لو هي في دوكر).</div>` : ''}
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
      // في المتصفح: <video> زي ما هو.
      // mp4/webm/mp3… المتصفح بيعرفهم: بيتشغّلوا جوه التطبيق في المشغّل اللي في الشاشة.
      // VLC بس للصيغ اللي الـWebView مايعرفهاش (mkv/avi/…). قبل كده كان كل حاجة بتروح لـVLC،
      // فلو VLC مافتحش، الضغطة كانت بتضيع.
      const shellPlayer = typeof window !== 'undefined' ? window.MHPlayer : null;
      if (shellPlayer && it.stream && !it.playable && (it.kind === 'video' || it.kind === 'audio')) {
        const i = files.indexOf(it);
        const nxt = files.slice(i + 1).find((x) => x.stream && (x.kind === 'video' || x.kind === 'audio'));
        try {
          if (typeof shellPlayer.queue === 'function') shellPlayer.queue(nxt ? nxt.stream : '');
          if (shellPlayer.play(it.stream, it.title, 0)) { toast('بيفتح في VLC'); return; }   // الشل فتحه: مفيش شيت ولا <video>
        } catch { /* الشل القديم: بنكمل بالويب */ }
      }
      const tag = it.kind === 'audio' ? 'audio' : it.kind === 'image' ? 'img' : 'video';
      // الصور بتفتح على طول ملء الشاشة (ده اللي بيتوقعه): اللمسة على الصورة بتقفل/تفتح الأدوات.
      const imgs = files.filter((x) => x.kind === 'image' && x.url);
      const at = it.kind === 'image' ? Math.max(0, imgs.findIndex((x) => String(x.id) === String(it.id))) : -1;
      const s = sheet(`<div class="player"><h2>${esc(it.title)}</h2>
        <div class="pstage"><${tag} src="${esc(it.url)}" controls autoplay playsinline ${tag === 'img' ? 'alt=""' : ''}></${tag}></div>
        ${tag !== 'img' ? `<div class="pctl" id="pctl"><button class="pbtn" id="pplay" type="button" aria-label="تشغيل">⏸</button><input class="pseek" id="pseek" type="range" min="0" max="1000" value="0" aria-label="التقدّم"><span class="sub fs12" id="ptime">0:00</span><button class="pbtn" id="pfs" type="button" aria-label="ملء الشاشة">⛶</button></div>` : ''}
        ${it.kind === 'image' && imgs.length > 1 ? `<div class="sub center mt6" id="pcount">${nf.format(at + 1)} / ${nf.format(imgs.length)} · اسحب يمين أو شمال</div>` : ''}
        <div class="f two mt12"><button class="btn alt" id="pfull" type="button">ملء الشاشة</button><button class="btn ghost" id="cancelsheet" type="button">اقفل</button></div></div>`);
      s.querySelector('#cancelsheet').onclick = closeSheet;
      const stage = s.querySelector('.pstage');
      const setFull = (on) => {
        stage.classList.toggle('full', on);
        document.documentElement.classList.toggle('pfull', on);
        const wrap = document.getElementById('sheetwrap'); if (wrap) wrap.classList.toggle('pfull', on);
        try { if (window.MHPlayer) { on ? window.MHPlayer.enter() : window.MHPlayer.exit(); } } catch { /* a browser has no shell */ }
        const b = s.querySelector('#pfull'); if (b) b.textContent = on ? 'اقفل ملء الشاشة' : 'ملء الشاشة';
      };
      s.querySelector('#pfull').onclick = () => setFull(!stage.classList.contains('full'));
      // الشريط اللي تحت: بيشتغل على <video>/<audio>، وفي التطبيق VLC هو اللي بيشغّل فمش بيظهر أصلاً
      const media = stage.querySelector('video, audio');
      if (media) {
        // شيلنا أدوات المتصفح: عندنا شريط تحكّم خاص، ولمسة على الصورة بتبقى بتخفّي/تطلّع
        // الأدوات (الأدوات الأصلية كانت بتبلع اللمسة).
        media.removeAttribute('controls');
        const btn = s.querySelector('#pplay'); const seek = s.querySelector('#pseek'); const tl = s.querySelector('#ptime');
        const fsBtn = s.querySelector('#pfs');
        const clock = (t) => { const x = Math.max(0, Math.floor(Number(t) || 0)); return `${Math.floor(x / 60)}:${String(x % 60).padStart(2, '0')}`; };
        const paint = () => {
          if (btn) btn.textContent = media.paused ? '▶' : '⏸';
          if (seek && media.duration) seek.value = String(Math.round((media.currentTime / media.duration) * 1000));
          if (tl) tl.textContent = `${clock(media.currentTime)} / ${clock(media.duration)}`;
        };
        const toggle = () => { if (media.paused) media.play().catch(() => {}); else media.pause(); };
        if (btn) btn.onclick = toggle;
        stage.onclick = toggle;
        if (seek) seek.oninput = () => { if (media.duration) media.currentTime = (Number(seek.value) / 1000) * media.duration; };
        if (fsBtn) fsBtn.onclick = () => setFull(!stage.classList.contains('full'));
        media.addEventListener('timeupdate', paint); media.addEventListener('play', paint); media.addEventListener('pause', paint);
        media.addEventListener('loadedmetadata', paint);
        paint();
      }
      if (it.kind === 'video' || it.kind === 'audio') {
        // الفيديو بيفتح ملء الشاشة على طول زي الصور، ولمسة على الصورة بتطلّع/تخفّي الأدوات
        setFull(true);
        stage.onclick = () => s.classList.toggle('tools-off');
      }
      if (it.kind === 'image') {
        setFull(true);
        stage.onclick = () => setFull(!stage.classList.contains('full'));
        // سحب يمين/شمال بين صور الفولدر في العرض الكامل
        let idx = at;
        const show = (n) => {
          idx = (n + imgs.length) % imgs.length;
          const img = s.querySelector('.pstage img');
          if (img) img.src = imgs[idx].url;
          const c = s.querySelector('#pcount'); if (c) c.textContent = `${nf.format(idx + 1)} / ${nf.format(imgs.length)} · اسحب يمين أو شمال`;
        };
        swipePeriod(stage, { prev: () => show(idx - 1), next: () => show(idx + 1) });
      }
      // the usual player gesture: swipe up/down on the right half for brightness, on the left for volume
      let y0 = null, side = 0, done = 0;
      stage.addEventListener('touchstart', (e) => { const t = e.touches[0]; y0 = t.clientY; side = t.clientX > stage.clientWidth / 2 ? 1 : -1; done = 0; }, { passive: true });
      stage.addEventListener('touchmove', (e) => {
        if (y0 == null) return;
        const dy = y0 - e.touches[0].clientY;
        if (Math.abs(dy) < 24) return;
        if (Math.abs(dy) - done < 24) return;
        done = Math.abs(dy);
        try {
          if (!window.MHPlayer) return;
          if (side > 0) window.MHPlayer.brightness(dy > 0 ? 0.06 : -0.06);
          else window.MHPlayer.volume(dy > 0 ? 1 : -1);
        } catch { /* nothing to do outside the app */ }
      }, { passive: true });
      stage.addEventListener('touchend', () => { y0 = null; }, { passive: true });
    };
  });
}

// ---------- المواعيد: appointments only, a note on each one goes to the other phone ----------
