// الأخبار.

import { ICON, api, esc, shell } from '../core.js';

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

// الخبر اللي عدّى عليه ١٠ أيام بيتشال — من تاريخ النشر اللي جه في الفيد نفسه،
// ومحسوب من ساعة فتح الصفحة (مش من آخر سحب، عشان الكاش مايمدّدش عمر الخبر).
// لو الخبر مالوش تاريخ أو التاريخ مش مقروء، بيفضل زي ما هو: مانخبيش خبر
// لمجرد إننا مش عارفين تاريخه.
export const NEWS_MAX_AGE_DAYS = 10;

export function freshNews(items, now = Date.now()) {
  return (items || []).filter((it) => {
    const iso = it && (it.published || it.date);
    if (!iso) return true;
    const when = new Date(iso).getTime();
    if (Number.isNaN(when)) return true;
    return now - when <= NEWS_MAX_AGE_DAYS * 864e5;
  });
}

export async function newsView() {
  const d = await api('GET', '/api/news');
  const now = Date.now();                     // العشرة أيام بتتحسب من دلوقتي
  const sec = (s) => {
    const items = freshNews(s.items, now);    // القديم بيتشال، ومابيتعرضش مكانه خبر قديم
    // مفيش جديد: كارت نحيف بسطر واحد بدل كارت فاضي بنفس ارتفاع كارت فيه خبر
    if (!items.length) return `<section class="card nempty"><div class="nhead"><h2>${esc(s.title)}</h2><span class="nthin">${s.ok ? 'مفيش جديد' : 'مش متاح دلوقتي'}</span></div></section>`;
    return `<section class="card">
    <div class="nhead"><h2>${esc(s.title)}</h2>${s.feed ? `<a class="link fs12" href="${esc(s.feed)}" target="_blank" rel="noreferrer">المزيد <span class="flip">${ICON.chevron}</span></a>` : ''}</div>
    ${items.map((i) => `<a class="newsitem" href="${esc(i.link)}" target="_blank" rel="noreferrer">
        <div class="ntitle">${esc(i.title)}</div>
        <div class="nmeta">${esc(i.publisher || 'جوجل نيوز')}${i.published ? ' · ' + esc(sincePublished(i.published)) : ''}</div></a>`).join('')}
  </section>`;
  };
  shell('news', `
  <div class="mnav"><a class="link fs14" href="#/today">${ICON.chevron} الرئيسية</a><b>الأخبار</b><span class="w52"></span></div>
  <div class="sub mb10">بيتحدث كل ساعة على السيرفر، وكل خبر مكتوب تحته مصدره ووقت نشره.</div>
  ${d.sections.map(sec).join('')}
  <div class="sub note">المصدر: جوجل نيوز (آر إس إس)، من غير مفتاح ولا حساب.</div>`);
}

// ---------- مواقيت الصلاة: الخمس صلوات والشروق، والتنبيه اختياري ----------
