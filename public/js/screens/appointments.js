// المواعيد.

import { $app, ICON, act, api, closeSheet, dayChips, daysLabel, esc, nf, pickedDays, sheet, shell, toast, wireDays } from '../core.js';
import { render } from '../router.js';

export const KIND_OPTS = [['nursery', 'حضانة'], ['training', 'تمرين'], ['wird', 'ورد'], ['other', 'موعد']];

// الموعد اللي بيوم واحد (امتحان) بيتقال بتاريخه، والأسبوعي بيتقال بأيامه
export const apptWhen = (a) => (a.on_date
  ? new Intl.DateTimeFormat('ar-EG', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Africa/Cairo' }).format(new Date(`${a.on_date}T12:00:00`))
  : daysLabel(a.days));

export function appointmentForm(a) {
  const s = sheet(`<form id="apf" class="f">
    <h2>${a ? 'تعديل موعد' : 'ميعاد جديد'}</h2>
    <input name="title" placeholder="اسم الموعد" required maxlength="120" value="${a ? esc(a.title) : ''}">
    <div class="f two"><select name="kind">${KIND_OPTS.map(([k, l]) => `<option value="${k}" ${a && a.kind === k ? 'selected' : ''}>${l}</option>`).join('')}</select><input name="place" placeholder="المكان (اختياري)" maxlength="80" value="${a ? esc(a.place) : ''}"></div>
    ${dayChips()}
    <div class="f two"><input name="start" type="time" required value="${a ? a.start : '08:00'}"><input name="end" type="time" value="${a && a.end ? a.end : ''}"></div>
    <div class="f two"><button class="btn" type="submit">${a ? 'احفظ' : 'ضيف'}</button><button class="btn ghost" type="button" id="cancelsheet">إلغاء</button></div>
  </form>`);
  if (a) for (const d of a.days) { const b = s.querySelector(`input[name=days][value=${d}]`); if (b) b.checked = true; }
  wireDays(s);
  s.querySelector('#cancelsheet').onclick = closeSheet;
  s.querySelector('#apf').onsubmit = (e) => {
    e.preventDefault(); const f = new FormData(s.querySelector('#apf'));
    const body = { title: f.get('title'), kind: f.get('kind'), place: f.get('place'), days: pickedDays(s.querySelector('#apf')), start: f.get('start'), end: f.get('end') || null };
    act(async () => {
      if (a) await api('PATCH', `/api/appointments/${a.id}`, body); else await api('POST', '/api/appointments', body);
      closeSheet(); toast(a ? 'اتعدل' : 'اتضاف'); render();
    });
  };
}

export async function appointmentsView() {
  const d = await api('GET', '/api/appointments');
  const active = d.items.filter((x) => x.active); const gone = d.items.filter((x) => !x.active);
  const noteRow = (a) => {
    const notes = a.notes || [];
    return `<div class="notes">
      ${notes.map((n) => `<div class="note-item"><span class="who">${esc(n.author)}</span> ${esc(n.body)}<span class="seen">${n.mine ? (n.seen ? 'شافها' : 'لسه ما شافهاش') : ''}</span></div>`).join('')}
      <div class="notewrite"><input data-note="${a.id}" placeholder="اكتب ملاحظة" maxlength="300"><button class="btn sm" data-send="${a.id}" aria-label="ابعت الملاحظة">${ICON.check}</button></div>
    </div>`;
  };
  shell('habits', `
  <div class="mnav"><b>المواعيد</b><span></span></div>
  <button class="btn mb12" id="addap">+ ميعاد جديد</button>
  ${d.others === 0 ? '<div class="warnbox">مفيش حد تاني في البيت لسه. الملاحظات هتتسجل عندك، ومش هتوصل لحد.</div>'
    : d.other_devices === 0 ? '<div class="warnbox">الملاحظات بتتسجل، بس مفيش موبايل مفعّل عليه الإشعارات للطرف التاني، فمش هيوصله تنبيه لحد ما يفتح البرنامج.</div>' : ''}
  <section class="card"><h2>المواعيد (${nf.format(active.length)})</h2>
    ${active.length ? `<div class="apptgrid">${active.map((a) => `<div class="appt" data-aid="${a.id}">
      <div class="row flat">
        <div><div class="t">${esc(a.title)}</div><div class="m">${apptWhen(a)} · ${a.start}${a.end ? ' – ' + a.end : ''}${a.place ? ' · ' + esc(a.place) : ''}</div></div>
        <div class="acts"><button class="link" data-edit="${a.id}">تعديل</button><button class="link red" data-cancel="${a.id}">إلغاء</button></div>
      </div>
      ${noteRow(a)}
    </div>`).join('')}</div>` : '<div class="empty">مفيش مواعيد</div>'}
  </section>
  ${gone.length ? `<section class="card"><h2>ملغية (${nf.format(gone.length)})</h2>${gone.map((a) => `<div class="row"><div><div class="t done">${esc(a.title)}</div><div class="m">${apptWhen(a)} · ${a.start}</div></div><button class="link" data-restore="${a.id}">رجّعها</button><button class="link red" data-purge="${a.id}">امسحها</button></div>`).join('')}</section>` : ''}`);
  document.getElementById('addap').onclick = () => appointmentForm(null);
  $app.querySelectorAll('[data-edit]').forEach((b) => { b.onclick = () => appointmentForm(active.find((x) => String(x.id) === b.dataset.edit)); });
  $app.querySelectorAll('[data-cancel]').forEach((b) => { b.onclick = () => { if (confirm('تلغي الموعد ده؟')) act(async () => { await api('DELETE', `/api/appointments/${b.dataset.cancel}`); render(); }); }; });
  $app.querySelectorAll('[data-restore]').forEach((b) => { b.onclick = () => act(async () => { await api('PATCH', `/api/appointments/${b.dataset.restore}`, { active: true }); render(); }); });
  $app.querySelectorAll('[data-purge]').forEach((b) => { b.onclick = () => { if (confirm('تمسح الموعد الملغي نهائي؟ مش هيرجع.')) act(async () => { await api('DELETE', `/api/appointments/${b.dataset.purge}?purge=1`); toast('اتمسح'); render(); }); }; });
  $app.querySelectorAll('[data-send]').forEach((b) => {
    b.onclick = () => act(async () => {
      const box = b.parentElement.querySelector('input'); const text = box.value.trim();
      if (!text) return toast('اكتب الملاحظة الأول');
      const r = await api('POST', `/api/appointments/${b.dataset.send}/notes`, { body: text });
      if (r.devices > 0) toast('اتبعتت على موبايله');
      else if (r.told > 0) toast('اتسجلت، بس مفيش إشعارات متفعّلة عنده');
      else toast('اتسجلت عندك بس');
      render();
    });
  });
  // notes the other one wrote are marked seen here, and that tells them
  for (const a of active) for (const n of a.notes || []) if (!n.mine && !n.seen) { api('POST', `/api/notes/${n.id}/seen`).catch(() => {}); }
}

// ---------- الاحتياجات: things to buy, separate from the monthly needs ----------
