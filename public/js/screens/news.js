// الأخبار.

import { api, esc, shell } from '../core.js';

export const liveAge = (m) => {
  if (m == null) return '';
  if (m < 2) return 'الآن';
  if (m < 60) return `قبل ${m} دقيقة`;
  const h = Math.round(m / 60);
  return h === 1 ? 'قبل ساعة' : h === 2 ? 'قبل ساعتين' : `قبل ${h} ساعة`;
};
// «قبل ساعتين» للخبر: من وقت النشر نفسه، مش من وقت السحب

export const sincePublished = (iso) => {
  if (!iso) return '';
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (Number.isNaN(m)) return '';
  if (m < 60) return liveAge(Math.max(0, m));
  const h = Math.round(m / 60);
  if (h < 24) return h === 1 ? 'قبل ساعة' : h === 2 ? 'قبل ساعتين' : `قبل ${h} ساعة`;
  const d = Math.round(h / 24);
  return d === 1 ? 'امبارح' : d === 2 ? 'قبل يومين' : `قبل ${d} يوم`;
};
// ---------- شاشة الأخبار: قسم لكل حاجة بتفرق معاه ----------

export async function newsView() {
  const d = await api('GET', '/api/news');
  const sec = (s) => `<section class="card">
    <div class="nhead"><h2>${esc(s.title)}</h2>${s.feed ? `<a class="link fs12" href="${esc(s.feed)}" target="_blank" rel="noreferrer">المزيد ›</a>` : ''}</div>
    ${s.ok && s.items.length ? s.items.map((i) => `<a class="newsitem" href="${esc(i.link)}" target="_blank" rel="noreferrer">
        <div class="ntitle">${esc(i.title)}</div>
        <div class="nmeta">${esc(i.publisher || 'جوجل نيوز')}${i.published ? ' · ' + esc(sincePublished(i.published)) : ''}</div></a>`).join('')
      : `<div class="empty">${s.ok ? 'مفيش أخبار في الموضوع ده دلوقتي' : 'مش متاح دلوقتي'}</div>`}
  </section>`;
  shell('news', `
  <div class="mnav"><a class="link fs14" href="#/today">‹ الرئيسية</a><b>الأخبار</b><span class="w52"></span></div>
  <div class="sub mb10">بيتحدث كل ساعة على السيرفر، وكل خبر مكتوب تحته مصدره ووقت نشره.</div>
  ${d.sections.map(sec).join('')}
  <div class="sub note">المصدر: جوجل نيوز (آر إس إس)، من غير مفتاح ولا حساب.</div>`);
}

// ---------- مواقيت الصلاة: الخمس صلوات والشروق، والتنبيه اختياري ----------
