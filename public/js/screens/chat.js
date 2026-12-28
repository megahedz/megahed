// الشات بين البيت.

import { act, api, esc, shell, state, timeFmt } from '../core.js';
import { render } from '../router.js';

export async function chatView() {
  state.unread = 0;   // فتح الشات هو الإشارة: النقطة الحمرا بتختفي
  let last = 0;
  const draw = (d, first) => {
    const box = document.getElementById('msgs'); if (!box) return;
    const near = first || box.scrollHeight - window.scrollY - window.innerHeight < 160;
    box.insertAdjacentHTML('beforeend', d.messages.map((m) => `<div class="msg ${m.user_id === state.me.id ? 'me' : ''}">${m.user_id === state.me.id ? '' : `<div class="who">${esc(d.people[m.user_id] || '')}</div>`}${m.need_title ? `<span class="about">عن: ${esc(m.need_title)}</span>` : ''}${esc(m.body)}<time>${timeFmt(m.ts)}</time></div>`).join(''));
    if (d.messages.length) last = d.messages[d.messages.length - 1].id;
    if (near) window.scrollTo(0, document.body.scrollHeight);
  };
  shell('chat', `<div class="chat" id="msgs"></div>
  <form class="composer" id="cf">${state.chatAbout ? `<div class="tag">عن: ${esc(state.chatAbout.title)} <button type="button" class="link tiny" id="untag">شيل</button></div>` : ''}<input name="body" placeholder="اكتبي رسالة" autocomplete="off" required maxlength="1000"><button class="btn" type="submit">إرسال</button></form>`);
  const first = await api('GET', '/api/messages'); if (!first.messages.length) document.getElementById('msgs').innerHTML = '<div class="empty" id="none">ابدأ المحادثة</div>';
  draw(first, true);
  const ut = document.getElementById('untag'); if (ut) ut.onclick = () => { state.chatAbout = null; render(); };
  document.getElementById('cf').onsubmit = (e) => { e.preventDefault(); const f = e.target; const body = f.body.value.trim(); if (!body) return;
    act(async () => { await api('POST', '/api/messages', { body, need_id: state.chatAbout?.id }); f.body.value = ''; const n = document.getElementById('none'); if (n) n.remove(); draw(await api('GET', `/api/messages?after=${last}`), true); }); };
  // no push in phase 1: new messages show up while the chat is open, or next time the app is opened
  // «قريت» بتتبعت بس لما الشات مفتوح وبيبان. لو البرنامج في الخلفية، الشات بيسأل زي العادي
  // بس مابيسكّتش الإشعار — عشان رسالة توصل وهو مش باصص تفضل تنبّه.
  const markRead = () => {
    if (!last || document.visibilityState !== 'visible' || !location.hash.startsWith('#/chat')) return;
    api('POST', '/api/messages/read', { id: last }).catch(() => {});
  };
  markRead();
  document.addEventListener('visibilitychange', markRead);
  clearInterval(state.poll); state.poll = setInterval(() => { if (!location.hash.startsWith('#/chat')) return clearInterval(state.poll);
    api('GET', `/api/messages?after=${last}`).then((d) => { if (d.messages.length) { const n = document.getElementById('none'); if (n) n.remove(); draw(d, false); markRead(); } }).catch(() => {}); }, 5000);
}

// ---------- phase 2: appointments, wird and memorisation, adhkar, coffee, her private screen ----------
