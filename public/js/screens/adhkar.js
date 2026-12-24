// الأذكار.

import { $app, ICON, api, esc, nf, shell, state } from '../core.js';
import { render } from '../router.js';

export async function adhkarView() {
  const d = await api('GET', '/api/adhkar' + (state.adhkarPart ? `?part=${state.adhkarPart}` : ''));
  state.adhkarPart = d.part;
  const key = `mh-dhikr-${state.me.id}-${new Date().toISOString().slice(0, 10)}-${d.part}`;
  let counts = {}; try { counts = JSON.parse(localStorage.getItem(key) || '{}'); } catch { counts = {}; }
  shell('adhkar', `
  <div class="mnav"><a class="link fs14" href="#/today">${ICON.chevron} الرئيسية</a><b>أذكار ${d.part === 'morning' ? 'الصباح' : 'المساء'}</b><span class="w52"></span></div>
  <div class="seg"><button data-p="morning" class="${d.part === 'morning' ? 'on' : ''}">الصباح</button><button data-p="evening" class="${d.part === 'evening' ? 'on' : ''}">المساء</button></div>
  <div class="sub note4">${d.part === 'morning' ? 'الشروق' : 'المغرب'} ${d.times[d.part === 'morning' ? 'sunrise' : 'maghrib']} · خلّصت ${d.items.filter((it, i) => (counts[i] || 0) >= it.count).length} من ${d.items.length}</div>
  ${d.items.map((it, i) => { const c = Math.min(it.count, counts[i] || 0); return `<section class="card dhikr ${c >= it.count ? 'done' : ''}" data-i="${i}">
    <h2>${esc(it.title)}</h2><div class="text">${esc(it.text)}</div>
    ${it.note ? `<div class="sub">${esc(it.note)}</div>` : ''}
    <div class="meta"><span class="count">${nf.format(c)} / ${nf.format(it.count)}</span><button class="btn alt sm" data-tap="${i}">عدّ</button></div></section>`; }).join('')}
  <div class="sub note">أذكار الصباح والمساء كاملة، بنفس الصياغة والتكرار من حصن المسلم.</div>`);
  $app.querySelectorAll('.seg [data-p]').forEach((b) => { b.onclick = () => { state.adhkarPart = b.dataset.p; render(); }; });
  $app.querySelectorAll('[data-tap]').forEach((b) => {
    b.onclick = () => {
      const i = Number(b.dataset.tap); const it = d.items[i];
      const c = Math.min(it.count, (counts[i] || 0) + 1); counts[i] = c;
      try { localStorage.setItem(key, JSON.stringify(counts)); } catch { /* private mode */ }
      const card = b.closest('.dhikr');
      card.querySelector('.count').textContent = `${nf.format(c)} / ${nf.format(it.count)}`;
      if (c >= it.count) { card.classList.add('done'); b.textContent = 'خلص'; b.classList.add('busy-none'); b.disabled = true; }
    };
  });
}



// ---------- account: your identity, her invite, the backup, signing out ----------
