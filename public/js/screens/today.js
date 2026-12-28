// الرئيسية: الصلاة الجاية، النهارده، فلوس البيت، ودلوقتي.

import { $app, ICON, KIND_AR, MENU_SCREENS, OWNER_ONLY, SCREEN_HUE, TAB_KEYS, act, api, bindTicks, cairoNow, closeSheet, dayChips, egp, esc, nf, pickedDays, sheet, shell, state, time12, toast, waitLine, wireDays } from '../core.js';
import { pi } from '/icons.js';
import { freshNews } from './news.js';
import { splitMeal } from './meals.js';
import { render } from '../router.js';

export const KIND_SUB = (r) => (r.kind === 'wird' ? 'ورد' : r.kind === 'quran' ? 'حفظ'
  : r.every_days ? `حاجات البيت · كل ${r.every_days} أيام` : (KIND_AR[r.kind] || 'حاجة'));

// كل اللي بيتعمل النهارده في قايمة واحدة: المواعيد، والورد والحفظ، وحاجات البيت

// اختصارات الرئيسية: مصدرها قائمة القائمة الجانبية نفسها (MENU_SCREENS) عشان مايفترقوش أبدًا.
// الرئيسية نفسها مش محتاجة اختصار، والمالك بس بيشوف شاشاته.
// الشورت كت: ٤ حاجات بس، ومش موجودة في التاب بار — اللي في البار بيتلمس من البار.
// أربعة = سطر واحد كامل، فمفيش صف تاني بيتخبى تحت زر الإضافة.
// كل شاشات القائمة، مش ٤ بس — بتلتف في شبكة ٤ في السطر
const quickFor = () => MENU_SCREENS
  .filter(([k]) => !TAB_KEYS.has(k) && (!OWNER_ONLY.has(k) || state.me.role === 'owner'));

export function todayRows(hb) {
  const rows = [];
  for (const x of hb.schedules) {
    rows.push({ k: 'sched', id: x.id, title: x.title, sub: KIND_AR[x.kind] || 'موعد', at: x.start || null, done: !!x.done,
      mine: x.user_id == null || x.user_id === state.me.id });
  }
  for (const r of hb.routines) {
    if (!r.today) continue;
    rows.push({ k: 'routine', id: r.id, title: r.title, sub: KIND_SUB(r), at: r.at || null, done: !!r.done, mine: r.user_id === state.me.id });
  }
  // اللي وقته معروف الأول، وبعده اللي «أي وقت»
  rows.sort((a, b) => (a.at ? 0 : 1) - (b.at ? 0 : 1) || String(a.at || '').localeCompare(String(b.at || '')));
  return rows;
}

export const todayRowHtml = (r) => `<div class="trow ${r.done ? 'done' : ''}">
  <div class="ttime">${r.at ? time12(r.at) : 'أي وقت'}</div>
  <div class="tbody"><div class="tt">${esc(r.title)}</div><div class="tm">${esc(r.sub)}</div></div>
  <button class="tick ${r.done ? 'on' : ''}" data-${r.k === 'sched' ? 'ticksched' : 'tick'}="${r.id}" ${r.mine ? '' : 'disabled'} aria-label="اتعمل">${r.done ? ICON.check : ''}</button>
</div>`;

// «دلوقتي»: أربع خلايا صغيرة من /api/live. مصدر وقع يعني «مش متاح»، مش صفر ولا رقم قديم من غير وقته

/** وقت واحد للدهب، بتوقيت القاهرة، بيتنسّق في مكان واحد وبس */
function goldWhen(iso, { withDate = false } = {}) {
  if (!iso) return '';
  const d = new Date(iso); if (Number.isNaN(d.getTime())) return '';
  const opts = withDate
    ? { timeZone: 'Africa/Cairo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }
    : { timeZone: 'Africa/Cairo', hour: '2-digit', minute: '2-digit' };
  return d.toLocaleString('ar-EG', opts);
}

/** سوق الذهب المصري: ١١:٠٠–٢٣:٥٩ بتوقيت القاهرة */
function isMarketClosed(now = new Date()) {
  const h = Number(now.toLocaleString('en-GB', { hour: '2-digit', hour12: false, timeZone: 'Africa/Cairo' }));
  return h < 11;
}
/** الفيد قديم لو آخر تحديث أقدم من ٩٠ دقيقة، أو تاريخه مش النهارده في القاهرة */
function isGoldStale(iso) {
  if (!iso) return true;
  const t = new Date(iso).getTime(); if (Number.isNaN(t)) return true;
  return Date.now() - t > 90 * 60e3;
}

export function nowCell(id, label, value, sub, { tone = '', art = '' } = {}) {
  const el = document.getElementById(id);
  if (!el) return;
  el.className = 'ncard' + (id === 'now-gold' ? ' gold' : '') + (tone ? ' ' + tone : '');
  // الرسمة خلفية بس: مابتلمسش النص ولا بتاخد مكانه، والنص فوقها عشان الحكم يفضل مقروء
  el.innerHTML = `${art}<span class="nl">${esc(label)}</span><b class="nv">${value}</b><span class="ns">${sub}</span>`;
}

// ---------- خلفيات الكارتين: شمس بتتحرك حسب الجو، وهدوم على الحبل --------------
// كلها عناصر عادية بتتلوّن وتتحرك بالـCSS (مفيش SVG مرسوم بالإيد ولا صور ولا JS بيعدّل
// حاجة كل إطار). الحركة على transform وopacity بس، فمابتكلّفش الشاشة حاجة.

/** نوع الجو من نص البوابة: مطر / سحاب / صافي — والليل لو الساعة بره النهار */
export function weatherKind(text, hour = new Date().getHours()) {
  const t = String(text || '');
  if (/مطر|أمطار|امطار|رذاذ|عاصف|شابورة/.test(t)) return 'rain';
  if (/سحاب|غيوم|غائم|مغيم|ملبد/.test(t)) return 'cloud';
  return hour >= 19 || hour < 6 ? 'night' : 'clear';
}

const weatherArt = (kind) => `<span class="nart art-${kind}" aria-hidden="true">
  <i class="sun"></i><i class="cloud"></i><i class="drizzle"></i><i class="moon"></i><i class="stars"></i>
</span>`;

const laundryArt = (wet) => `<span class="nart art-wash-${wet ? 'wet' : 'dry'}" aria-hidden="true">
  <i class="line"></i><i class="cloth c1"></i><i class="cloth c2"></i><i class="cloth c3"></i>
  <i class="drip d1"></i><i class="drip d2"></i><i class="wind"></i>
</span>`;

export function liveNow(d) {
  const by = Object.fromEntries(((d && d.items) || []).map((i) => [i.key, i]));
  const w = by.weather, f = by.fx, g = by.gold;
  nowCell('now-weather', 'الحرارة · إسكندرية', w && w.ok ? `${nf.format(w.value)}°` : '—',
    w && w.ok ? esc(w.text || '') : 'مش متاح',
    { art: w && w.ok ? weatherArt(weatherKind(w.text)) : '' });
  const wash = w && w.ok && w.extra ? w.extra.wash : null;
  // «مبلولة» = الجو هيبلّها: مطر متوقع أو نسبة مطر عالية. غير كده بتتنشر وتنشف.
  const wet = !!(wash && (wash.rain_at != null || wash.rain_pct >= 40));
  nowCell('now-wash', 'الغسيل', wash ? esc(wash.verdict) : '—', wash ? esc(wash.reason) : 'مش متاح',
    { tone: wash ? (wet ? 'no' : wash.rain_pct >= 25 ? 'maybe' : 'yes') : '', art: wash ? laundryArt(wet) : '' });
  // الصاغة: الجرام عيار ٢١ + دولار الصاغة (محسوب) + دولار البنك، ووقت تحديث واحد
  const x = (g && g.ok && g.extra) || {};
  const updHM = goldWhen(x.checked_at || x.at);
  const closed = isMarketClosed();
  const stale = isGoldStale(x.checked_at || x.at);
  const g21 = x.gram21_sell != null ? x.gram21_sell : x.value;
  // الرقم هو اللي بيقرر الحالة، مش وجود الصف: جسم قديم أو ناقص (من غير سعر) بيتقال عليه
  // «مش متاح» نضيفة — قبل كده كان بيرسم شرطة مكان السعر وصف دولار فاضي.
  // محسوب من الأونصة مش سعر صاغة: مفيش سوق محلي ولا مصنعية، فبيتقول كده صريح على الكارت
  const computed = !!(g && g.ok && x.computed);
  const goldState = !g || !g.ok || g21 == null ? 'none' : computed ? 'computed' : closed ? 'closed' : stale ? 'stale' : 'live';
  // اسم المصدر اللي الأرقام جاية منه (جولدن سيركل أو الفيد التاني) — الرقم لازم يبان مصدره
  const shopName = x.shop_name || (x.shop === 'golden-circle' ? 'جولدن سيركل' : x.source === 'shop' ? 'فيد الصاغة' : '');
  const sub = goldState === 'none' ? 'مش متاح'
    : goldState === 'computed' ? `محسوب من الأونصة العالمية × الدولار — مش سعر صاغة${updHM ? ` · ${updHM}` : ''}`
    : goldState === 'closed' ? `السوق مقفول${updHM ? ` · آخر تحديث ${updHM}` : ''}`
    : goldState === 'stale' ? `مش محدّث${updHM ? ` · آخر تحديث ${updHM}` : ''}`
    : `${shopName ? shopName + ' · ' : ''}آخر تحديث ${updHM || '—'} القاهرة`;
  // الدولار الرسمي: مصدره البنك المركزي لوحده. لو المصدر وقع، آخر سعر بيتحفظ في الكاش
  // وبيتعرض مع تاريخه («آخر سعر معروف») بدل «—» — الرقم المتأخر أنفع من فراغ.
  const bk = by.bank;
  const bx = (bk && bk.ok && bk.extra) || {};
  const bBuy = Number(bx.buy) > 0 ? Number(bx.buy) : null;
  const bSell = Number(bx.sell) > 0 ? Number(bx.sell) : (Number(bx.value) > 0 ? Number(bx.value) : null);
  const bFallback = bSell == null && x.bank_usd != null && Number(x.bank_usd) > 0 ? Number(x.bank_usd) : null;
  const bankBuyV = bBuy;
  const bankSellV = bSell != null ? bSell : bFallback;
  const bankDate = bx.date_text || '';
  const bankStale = !!(bk && bk.ok && bk.stale);
  const bankNote = bankSellV == null ? '' : [bankStale ? 'آخر سعر معروف' : bankDate].filter(Boolean).join(' · ');
  // الفولباك المحسوب ناقص بطبيعته: قيمة المعدن بس من غير فرق المحل (~٢.٨٪). بنضربه في آخر فرق
  // اتقاس من سعر المحل الحقيقي، فالكارت ما ينزلش فجأة ٢٪ لما المصدر يقع.
  const shopFactor = computed && x.shop_last && Number(x.shop_last.shop_factor) > 1 ? Number(x.shop_last.shop_factor) : 1;
  const withFactor = (v) => (v == null || !Number.isFinite(Number(v)) ? v : Math.round(Number(v) * shopFactor));
  // كارت واحد للدهب: سعر الصاغة فوق، وتحته الجنيه الذهب ودولار البنك ودولار الصاغة — كل واحد
  // معلّم بوحدته. (كانوا كارت لوحدهم، وده اللي طلبه: يبقوا جوّه كارت الدهب نفسه.)
  const goldEl = document.getElementById('now-gold');
  if (goldEl) {
    const rows = [];
    // الجنيه الذهب: السعرين مع بعض — «بيبيع» (الأعلى) فوق و«بيشتري» (الأقل) تحته،
    // عشان الرقم الواحد ما يبانش كأنه سعر واحد مبهم. ولو الدهب محسوب من الأونصة: رقم واحد
    // ومكتوب «محسوب» — مفيش محل هنا أصلاً، فمفيش بيبيع ولا بيشتري.
    const [pAsk, pBid] = askBid(x.pound_ask ?? x.pound_buy, x.pound_bid ?? x.pound_sell);
    if (computed) {
      const poundC = withFactor(x.pound_sell ?? x.pound_buy ?? pAsk);
      if (poundC != null) rows.push(`<span class="urow"><i>الجنيه الذهب <small>(٨ جم) · محسوب</small></i><b>${nf.format(poundC)} <small>ج.م</small></b></span>`);
    } else if (pAsk != null) {
      rows.push(`<span class="urow"><i>الجنيه الذهب <small>(٨ جم)</small></i><b>بيبيع ${nf.format(pAsk)} <small>ج.م</small>${pBid != null && pBid !== pAsk ? `<br><small>بيشتري ${nf.format(pBid)}</small>` : ''}</b></span>`);
    }
    // الصفين دول أساس الكارت (هو بناه عليهم): بيظهروا دايمًا. لو مصدرهم واقع بنقول «غير متاح»
    // بدل ما الصف يختفي فيبان كأنه ماكانش موجود.
    // تلات مصادر مختلفة، وكل واحد بيقول مصدره: البنك (رسمي) · السوق (حر) · الصاغة (شارع).
    // اللي مصدره مش موصول بيتكتب «—» بدل رقم محسوب يبان كأنه سعر بنك.
    const marketV = f && f.ok ? Math.round(Number(f.value) * 100) / 100 : null;
    // دولار الصاغة: من الفيد لو شغال، ومن آخر سعر محل محفوظ لو الفيد واقع (ومكتوب تاريخه).
    const shopLast = x.shop_last || null;
    const shopV = computed
      ? (shopLast && Number(shopLast.sagha_usd) > 0 ? Number(shopLast.sagha_usd) : null)
      : (x.sagha_usd != null && x.source === 'shop' ? Number(x.sagha_usd) : null);
    const shopNote = computed
      ? (shopV != null ? `آخر سعر محل معروف${shopLast && (shopLast.checked_at || shopLast.at) ? ` · ${goldWhen(shopLast.checked_at || shopLast.at)}` : ''}` : 'مفيش سعر محل معروف')
      : '';
    const dv = (v) => (v != null ? `${nf.format(v)} <small>ج/دولار</small>` : '<span class="muted13">—</span>');
    const [bankAsk, bankBid] = askBid(bankSellV, bankBuyV);
    const bankNum = bankAsk == null ? null : `بيبيع ${nf.format(bankAsk)} <small>ج/دولار</small>${bankBid != null && bankBid !== bankAsk ? `<br><small>بيشتري ${nf.format(bankBid)}</small>` : ''}`;
    // الكارت كله مش متاح (مفيش دهب ولا أي دولار): مفيش صفوف فاضية، «مش متاح» لوحدها.
    // إنما لو الكارت شغال وواحد بس من المصادر واقع، صفه بيفضل مكانه بـ«—».
    if (g21 != null || bankNum != null || marketV != null || shopV != null) {
      rows.push(`<span class="urow"><i>دولار البنك${bankNote ? ` <small>${esc(bankNote)}</small>` : ''}</i><b>${bankNum != null ? bankNum : '<span class="muted13">—</span>'}</b></span>`);
      rows.push(`<span class="urow"><i>دولار السوق</i><b>${dv(marketV)}</b></span>`);
      rows.push(`<span class="urow"><i>دولار الصاغة${shopNote ? ` <small>${esc(shopNote)}</small>` : ''}</i><b>${dv(shopV)}</b></span>`);
    }
    goldEl.className = 'ncard gold wide';
    goldEl.innerHTML = `<span class="nl">${computed ? 'الدهب · عيار 21 · محسوب' : 'الدهب · عيار 21 · صاغة'}</span>`
      + `<b class="nv">${g21 != null ? `${nf.format(withFactor(g21))} <small>ج</small>` : '<span class="muted13">مش متاح</span>'}</b>`
      + `<span class="ns">${sub}</span>`
      + (rows.length ? `<span class="urows">${rows.join('')}</span>` : '');
    goldEl.title = 'سعر الصاغة المصري (بيع/شراء) من api.gramaty.app — والجنيه الذهب ٨ جرام عيار ٢١';
    if (g21 != null) { goldEl.setAttribute('role', 'button'); goldEl.setAttribute('tabindex', '0'); goldEl.onclick = () => goldSheet(g, f, bk, by.btc); }
  }
}

// باقي العيارات: نفس السعر العالمي محوّل، وكل عيار بنسبته من الجرام ٢٤
// كارت الأخبار اللي بيلف: آخر خبر من كل قسم من الستة، كل واحد ٥ ثواني، والانتقال تلاشي
// (أهدى من الانزلاق ومابيعملش layout shift). الارتفاع ثابت من الـCSS، والتايمر بيقف لما الشاشة
// مش ظاهرة أو البرنامج في الخلفية، وبيتشال خالص لو مفيش أخبار.
const NEWS_EVERY_MS = 5000;
const newsRot = { els: [], i: 0, timer: null, box: null };

function stopNewsRot() { if (newsRot.timer) { clearInterval(newsRot.timer); newsRot.timer = null; } }

function stepNewsRot() {
  const els = newsRot.els;
  if (!els.length) { stopNewsRot(); return; }
  // الشاشة اتغيّرت (روحنا لصفحة تانية): مفيش داعي نكمل على عناصر مش موجودة
  if (!newsRot.box || !document.body.contains(newsRot.box)) { stopNewsRot(); newsRot.els = []; return; }
  if (document.hidden) return;                     // مش ظاهر = مفيش حركة
  els[newsRot.i].classList.remove('on');
  newsRot.i = (newsRot.i + 1) % els.length;
  els[newsRot.i].classList.add('on');
}

function startNewsRot() {
  if (newsRot.timer || newsRot.els.length < 2 || document.hidden) return;
  newsRot.timer = setInterval(stepNewsRot, NEWS_EVERY_MS);
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden) stopNewsRot(); else startNewsRot();
});

async function loadNewsRot() {
  const box = document.getElementById('newsrot');
  const body = document.getElementById('nrbody');
  if (!box || !body) return;
  newsRot.box = box; newsRot.els = []; newsRot.i = 0;
  stopNewsRot();
  let d = null;
  try { d = await api('GET', '/api/news'); } catch { d = null; }
  const now = Date.now();
  // الكارت بيلف على الأقسام اللي عندها خبر داخل الـ١٠ أيام بس — القديم بيتشال من الدور
  const items = ((d && d.sections) || [])
    .map((sec) => { const it = freshNews(sec.items, now)[0]; return it && it.title ? { title: it.title, section: sec.title } : null; })
    .filter(Boolean);
  if (!items.length) { box.hidden = true; return; }   // مفيش أخبار: الكارت مش بيبان فاضي
  body.innerHTML = items.map((it, i) => `<div class="nri${i === 0 ? ' on' : ''}"><span class="nrt">${esc(it.title)}</span><span class="nrs">${esc(it.section)}</span></div>`).join('');
  box.hidden = false;
  newsRot.els = [...body.children];
  startNewsRot();
}

// كارت السيرفر في الرئيسية: قراءة بس، من نفس اللي شاشة السيرفر بتقراه (`/api/server/direct`).
// لو الداتا ناقصة الكارت بيبان مختصر («مش متاح») ومابيوقعش — ومفيش أي أمر كتابة هنا.
const gb = (n) => `${nf.format(Math.round((Number(n || 0) / 1e9) * 10) / 10)} جيجا`;

async function loadServerMini(el) {
  const sub = el.querySelector('#srvminisub');
  if (!sub) return;
  let d = null;
  try { d = await api('GET', '/api/server/direct'); } catch { d = null; }
  if (!d) { sub.textContent = 'مش متاح دلوقتي'; return; }
  const h = d.host || {};
  const disk = h.disk || null;
  const pct = disk && disk.pct != null ? Number(disk.pct) : null;
  const list = d.containers || [];
  const down = list.filter((c) => !c.up);
  const parts = [];
  // النسبة والفاضي **والإجمالي**: الإجمالي هو اللي بيوريك ده أنهي ديسك (الحاوية شايفة ديسك
  // البرنامج، اللي هو مكان تخزين دوكر — مش بالضرورة الهارد التاني على السيرفر).
  if (pct != null) parts.push(`الديسك ${nf.format(Math.round(pct))}% · فاضي ${gb(disk.free)} من ${gb(disk.total)}`);
  if (list.length) parts.push(down.length ? `${nf.format(down.length)} واقفين من ${nf.format(list.length)}` : `${nf.format(list.length)} خدمة شغالة`);
  else parts.push('الخدمات مش متقروة');
  sub.textContent = parts.join(' · ');
  // تحذير: الديسك قرب يخلص (نفس حدود شاشة السيرفر: ٧٥ و٩٠)، أو فيه خدمة واقفة.
  // إنذار SMART مش موجود في بيانات السيرفر أصلاً، فمفيش ادعاء بيه هنا.
  el.classList.toggle('bad', pct != null && pct >= 90);
  el.classList.toggle('warn', (pct != null && pct >= 75 && pct < 90) || (down.length > 0 && !(pct != null && pct >= 90)));
}

/** دولار الصاغة: من الفيد لو موجود، وإلا محسوب من جرام ٢٤ ÷ الجرام العالمي — وإلا null */
export function saghaUsd(x = {}) {
  if (x.sagha_usd != null && Number(x.sagha_usd) > 0) return x.sagha_usd;
  const g24 = Number(x.gram24 ?? x.gram24_sell ?? x.value);
  const usd = Number(x.usd_gram);
  if (g24 > 0 && usd > 0) return Math.round((g24 / usd) * 100) / 100;
  return null;
}

/** سعرين لأي حاجة: الأعلى = المحل/البنك بيبيع بيه، والأقل = بيشتري بيه. الترتيب مضمون مهما كان اسم الحقل في المصدر. */
export function askBid(a, b) {
  const v1 = Number(a) > 0 ? Number(a) : null;
  const v2 = Number(b) > 0 ? Number(b) : null;
  if (v1 == null && v2 == null) return [null, null];
  if (v1 == null || v2 == null) { const one = v1 ?? v2; return [one, one]; }
  return [Math.max(v1, v2), Math.min(v1, v2)];
}

export function goldSheet(g, f, bankItem, btcItem) {
  const x = (g && g.extra) || {};
  const when = goldWhen(x.checked_at || x.at, { withDate: true });
  // دولار البنك: من مصدر البنك المركزي لوحده (شراء وبيع + تاريخ السعر). لو المصدر مش رادّ
  // بنعرض آخر سعر اتحفظ مع تاريخه بدل «—».
  const bx = (bankItem && bankItem.ok && bankItem.extra) || {};
  const bBuy = Number(bx.buy) > 0 ? Number(bx.buy) : null;
  const bSell = Number(bx.sell) > 0 ? Number(bx.sell) : (Number(bx.value) > 0 ? Number(bx.value) : null);
  const bStale = !!(bankItem && bankItem.ok && bankItem.stale);
  const bankSub = bSell == null ? 'مصدر البنك المركزي مش رادّ'
    : `البنك المركزي${bx.date_text ? ` · ${esc(bx.date_text)}` : ''}${bStale ? ' · آخر سعر معروف' : ''}`;
  const [sBankAsk, sBankBid] = askBid(bSell, bBuy);
  const bankRow = `<div class="row flat"><div class="t">دولار البنك<br><span class="muted13">${bankSub}</span></div><b>${sBankAsk != null ? `بيبيع ${nf.format(sBankAsk)}${sBankBid != null && sBankBid !== sBankAsk ? `<br><small>بيشتري ${nf.format(sBankBid)}</small>` : ''} <small>ج</small>` : '<span class="muted13">—</span>'}</b></div>`;
  // السوق (الموازي) = سعر الـAPI اللي بنجيبه؛ البنك = مصدر بنك حقيقي، ولو مش موصول بيقول «—»
  const marketVal = f && f.ok ? Math.round(Number(f.value) * 100) / 100 : null;
  const marketRow = `<div class="row flat"><div class="t">دولار السوق<br><span class="muted13">سعر السوق الحر (مش سعر بنك)</span></div><b>${marketVal != null ? `${nf.format(marketVal)} <small>ج</small>` : '<span class="muted13">—</span>'}</b></div>`;
  // الفيد المحلي واقع: الأرقام محسوبة من الأونصة (سعر واحد، مش زوج)، ودولار الصاغة من آخر
  // سعر محل معروف بتاريخه — ولو مفيش، بنقول كده في سطر واحد بدل «غير متاح» جنب معادلة.
  const isCalc = !!(g && g.ok && x.computed);
  const shopName = x.shop_name || (x.shop === 'golden-circle' ? 'جولدن سيركل' : x.source === 'shop' ? 'فيد الصاغة' : '');
  const shopFactor = isCalc && x.shop_last && Number(x.shop_last.shop_factor) > 1 ? Number(x.shop_last.shop_factor) : 1;
  const withFactor = (v) => (v == null || !Number.isFinite(Number(v)) ? v : Math.round(Number(v) * shopFactor));
  const shopLast = x.shop_last || null;
  const saghaVal = isCalc
    ? (shopLast && Number(shopLast.sagha_usd) > 0 ? Number(shopLast.sagha_usd) : null)
    : (x.sagha_usd != null && x.source === 'shop' ? Number(x.sagha_usd) : null);
  const saghaWhen = isCalc && shopLast ? goldWhen(shopLast.checked_at || shopLast.at, { withDate: true }) : '';
  const saghaSub = isCalc
    ? (saghaVal != null ? `آخر سعر محل معروف${saghaWhen ? ` · ${esc(saghaWhen)}` : ''}` : 'مفيش سعر محل معروف لحد دلوقتي — دولار الصاغة بيتحسب من سعر المحل، مش من الأونصة')
    : 'محسوب: جرام ٢٤ بالجنيه ÷ الجرام العالمي بالدولار';
  const saghaRow = `<div class="row flat"><div class="t">دولار الصاغة<br><span class="muted13">${saghaSub}</span></div><b>${saghaVal != null ? `${esc(String(saghaVal))} <small>ج</small>` : '<span class="muted13">—</span>'}</b></div>`;
  const row = (label, val) => (val == null ? '' : `<div class="row flat"><div class="t">${esc(label)}</div><b>${nf.format(val)} <small>ج</small></b></div>`);
  // البيتكوين: سعر المصدر بالدولار، وبالجنيه محسوب من سعر السوق اللي في نفس الشيت.
  // لو المصدر وقع: «مش متاح» مع وقت آخر قراءة سليمة — مفيش رقم محسوب يتقدم كأنه سعر حقيقي.
  const btcX = (btcItem && btcItem.ok && btcItem.extra) || {};
  const btcUsd = Number(btcX.usd) > 0 ? Number(btcX.usd) : (btcItem && Number(btcItem.value) > 0 ? Number(btcItem.value) : null);
  const btcWhen = btcX.checked_at || btcX.at ? goldWhen(btcX.checked_at || btcX.at, { withDate: true }) : '';
  const btcSrc = btcX.source === 'coingecko' ? 'CoinGecko' : btcX.source === 'coinbase' ? 'Coinbase' : btcX.source === 'kraken' ? 'Kraken' : '';
  const fxVal = f && f.ok && Number(f.value) > 0 ? Number(f.value) : null;
  const btcEgp = btcUsd != null && fxVal ? Math.round(btcUsd * fxVal) : null;
  const btcStale = !!(btcItem && btcItem.stale);
  const btcSub = btcUsd == null ? 'مصدر البيتكوين مش رادّ'
    : `${btcSrc ? btcSrc + ' · ' : ''}${btcStale ? 'آخر قراءة سليمة' : 'آخر تحديث'}${btcWhen ? ' · ' + esc(btcWhen) : ''}`;
  const btcRow = `<div class="row flat"><div class="t">البيتكوين بالدولار<br><span class="muted13">${btcSub}</span></div><b>${btcUsd != null ? '$' + nf.format(btcUsd) : '<span class="muted13">مش متاح</span>'}</b></div>`;
  const btcEgpRow = `<div class="row flat"><div class="t">البيتكوين بالجنيه<br><span class="muted13">${btcEgp != null ? `محسوب من سعر السوق ${nf.format(fxVal)}` : 'محتاج سعر الدولار'}</span></div><b>${btcEgp != null ? `${nf.format(btcEgp)} <small>ج</small>` : '<span class="muted13">مش متاح</span>'}</b></div>`;
  // سعر المحل: «بيبيع» هو الأعلى دايمًا (اللي بتدفعه)، و«بيشتري» هو الأقل (اللي بتقبضه).
  // كل رقم جنبه كلمته، مفيش «/» يتقرا بالعكس.
  // سعر محسوب من الأونصة: رقم واحد بلابل واضح — مفيش بيبيع/بيشتري لأن مفيش محل.
  const calcRow = (label, val) => (val == null ? '' : `<div class="row flat"><div class="t">${esc(label)}<br><span class="muted13">محسوب من الأونصة × الدولار — مش سعر محل</span></div><b>${nf.format(val)} <small>ج</small></b></div>`);
  const pair = (label, ask, bid) => (ask == null && bid == null ? '' : `<div class="row flat"><div class="t">${esc(label)}<br><span class="muted13">سعر المحل</span></div><b>${ask == null ? '—' : `بيبيع ${nf.format(ask)}`}${bid != null && bid !== ask ? `<br><small>بيشتري ${nf.format(bid)}</small>` : ''} <small>ج</small></b></div>`);
  sheet(`<div class="f"><h2>${isCalc ? 'الدهب النهارده · محسوب' : 'الدهب النهارده · صاغة'}</h2>
    <div class="sub">${isCalc ? `محسوب دلوقتي${when ? ` · ${esc(when)}` : ''} — سعر المحل مش رادّ` : (when ? `${shopName ? esc(shopName) + ' · ' : ''}آخر تحديث ${esc(when)} القاهرة` : 'مش متاح')}</div>
    <div class="mt10">
      ${isCalc
        ? [calcRow('الجنيه الذهب (٨ جرام عيار ٢١)', withFactor(x.pound_sell ?? x.pound_buy)),
           calcRow('جرام 21', withFactor(x.gram21_sell ?? x.gram21_buy)),
           calcRow('جرام 24', withFactor(x.gram24_sell ?? x.gram24)),
           calcRow('جرام 18', withFactor(x.gram18_sell ?? x.gram18))].join('')
        : [pair('الجنيه الذهب (٨ جرام عيار ٢١)', ...askBid(x.pound_ask ?? x.pound_buy, x.pound_bid ?? x.pound_sell)),
           pair('جرام 21', ...askBid(x.gram21_ask ?? x.gram21_buy, x.gram21_bid ?? x.gram21_sell)),
           pair('جرام 24', ...askBid(x.gram24_ask ?? x.gram24_buy, x.gram24_bid ?? x.gram24_sell)),
           pair('جرام 18', ...askBid(x.gram18_ask ?? x.gram18_buy, x.gram18_bid ?? x.gram18_sell))].join('')}
    <div class="mt10">
      ${row('جرام 24', x.gram24)}
      ${row('جرام 22', x.gram22)}
      ${row('جرام 21', x.gram21)}
      ${row('جرام 18', x.gram18)}
      ${row('الجنيه الذهب (٨ جرام عيار ٢١)', x.pound)}
    </div>
    <h3 class="mt10">البيتكوين</h3>
    <div>
      ${btcRow}
      ${btcEgpRow}
    </div>
    <h3 class="mt10">الأونصة والدولار</h3>
    <div>
      ${x.ounce_usd != null ? `<div class="row flat"><div class="t">الأونصة بالدولار</div><b>$${nf.format(x.ounce_usd)}</b></div>` : ''}
      ${x.usd_gram != null ? `<div class="row flat"><div class="t">الجرام العالمي بالدولار</div><b>$${esc(String(x.usd_gram))}</b></div>` : ''}
      ${bankRow}
      ${marketRow}
      ${saghaRow}
    </div>
    ${isCalc
      ? `<div class="sub mt10">الأرقام اللي فوق <b>محسوبة</b> من الأونصة العالمية × سعر الدولار${shopFactor > 1 ? ` + فرق المحل اللي اتقاس آخر مرة (${Math.round((shopFactor - 1) * 1000) / 10}٪)` : ''} — <b>مش سعر محل</b>، لأن سعر المحل مش رادّ دلوقتي. ودولار الصاغة من آخر سعر محل معروف بتاريخه.</div>`
      : `<div class="sub mt10">الأسعار دي <b>سعر المحل</b> (بيع وشراء) من <b>${shopName ? esc(shopName) : 'فيد الصاغة'}</b>، وبتتحدّث كل دقيقة خلال ساعات السوق.
    «دولار الصاغة» = سعر بيع جرام ٢٤ من المحل ÷ الجرام العالمي بالدولار (سعر الشارع)، و«دولار السوق» هو سعر السوق الحر، و«دولار البنك» سعر البنك المركزي الرسمي (شراء/بيع) — تلات مصادر مختلفة ومابيتحسبوش من بعض.
    «بيبيع» هنا = اللي بتدفعه للمحل (نفس «سعر الشراء» عند جولدن سيركل)، و«بيشتري» = اللي المحل بيدفعه لك (نفس «سعر البيع» عندهم).
    الأسعار من غير مصنعية ولا دمغة، فسعر المحل بيزيد عن كده.</div>`}
    <button class="btn alt mt10" id="goldclose">اقفلي</button></div>`);
  const b = document.getElementById('goldclose');
  if (b) b.onclick = closeSheet;
}

export async function loadLive() {
  try { liveNow(await api('GET', '/api/live')); } catch { liveNow(null); }
}

// ورد أو حفظ جديد — نفس الشيت اللي الزائد في البار بيفتحه

export function routineSheet() {
  const s = sheet(`<form id="sheetform" class="f"><h2>ورد أو حفظ جديد</h2>
    <input name="title" placeholder="اسم الحاجة" required maxlength="120">
    <input name="detail" placeholder="تفاصيل (اختياري)" maxlength="200">
    <div class="f two"><select name="kind"><option value="quran">حفظ</option><option value="medication">دوا</option><option value="other">تاني</option></select><input name="at" type="time" value="19:00"></div>
    <div class="f two"><select name="repeat"><option value="days">أيام معينة في الأسبوع</option><option value="every">كل كام يوم</option></select><input name="every" type="number" min="1" max="365" inputmode="numeric" placeholder="كل كام يوم؟"></div>
    <div id="daybox">${dayChips()}</div>
    <label class="switch"><span class="lbl">خاص بيك<span class="hint">محدش يشوفه غيرك</span></span><input type="checkbox" name="private"></label>
    <div class="f two"><button class="btn" type="submit">إضافة</button><button class="btn ghost" type="button" id="cancelsheet">إلغاء</button></div></form>`);
  wireDays(s);
  const rep = s.querySelector('select[name=repeat]');
  rep.onchange = () => { const ev = rep.value === 'every'; s.querySelector('#daybox').style.display = ev ? 'none' : ''; s.querySelector('input[name=every]').required = ev; };
  s.querySelector('#cancelsheet').onclick = closeSheet;
  s.querySelector('#sheetform').onsubmit = (e) => {
    e.preventDefault(); const f = new FormData(s.querySelector('#sheetform'));
    const every = f.get('repeat') === 'every' ? Number(f.get('every') || 0) || null : null;
    if (f.get('repeat') === 'every' && !every) { toast('اكتبي كل كام يوم'); return; }
    act(async () => {
      await api('POST', '/api/routines', { kind: f.get('kind'), title: f.get('title'), detail: f.get('detail'), days: every ? [] : pickedDays(s.querySelector('#sheetform')), every_days: every, at: f.get('at') || null, private: f.get('private') === 'on' });
      closeSheet(); toast('اتحفظ'); render();
    });
  };
}

export async function todayView() {
  // الرئيسية كانت بتستنى طلبين ورا بعض؛ بقوا مع بعض
  const [t, due] = await Promise.all([
    api('GET', '/api/today'),
    api('GET', '/api/reminders/due').catch(() => ({ items: [], missed: [] })),
  ]);
  const h = t.household; const hb = t.habits;
  state.unread = Number(t.unread || 0); state.month = t.month;
  // اللي وقته عدّى النهارده بيتعرض في الإعدادات تحت التنبيهات، مش على الرئيسية
  state.missed = due.missed || [];
  const read = (() => { try { return JSON.parse(localStorage.getItem(`mh-adhkar-${state.me.id}-${cairoNow()}`) || '{}'); } catch { return {}; } })();
  const pr = t.prayer; const cur = hb.adhkar;
  // كارت مصروف البيت اتشال من الرئيسية بقراره (٢٣ ديسمبر): الرقم في «شهري» زي ما هو،
  // والكارت اللي مكانه بقى حالة السيرفر — قراءة بس، وبيعرض اللي شاشة السيرفر بتقراه.
  // الرئيسية من فوق لتحت: كارت الصلاة، وبعده «النهارده» وخلاص. شريط الاقتراحات وكارت الورد
  // وقسم «مواعيد قريبة» اتشالوا كلهم بقراره (٢٧ ديسمبر) — مفيش أي سطر اقتراح فوق القايمة.: الورد في «العادات»،
  // والمواعيد في «النهارده» اللي تحت (زرار «كل المواعيد»)، فمفيش نفس الحاجة معروضة مرتين.
  const rows = todayRows(hb);
  // نصيب اليوم ده هو اللي بلونه المليان؛ التاني بيبان لما تدوس عليه
  const adh = (part) => `<a class="hact ${part === cur ? 'solid' : 'ghost'} ${read[part] ? 'done' : ''}" href="#/adhkar?part=${part}">${read[part] ? ICON.check + ' ' : ''}${part === 'morning' ? 'أذكار الصباح' : 'أذكار المساء'}</a>`;
  shell('today', `
  <section class="hero">
    <div class="hrow">
      <div class="hbig"><span class="hk">${pr.next.day === 'tomorrow' ? 'فجر بكرة' : pr.next.name}</span><b>${time12(pr.next.at).replace(' ', ' <small>')}</small></b></div>
      <div class="hpill">${waitLine(pr.next.in_minutes)}</div>
    </div>
    <div class="pchips">${pr.list.map((p) => `<a class="pchip ${pr.next.day === 'today' && p.key === pr.next.key ? 'on' : ''}" href="#/prayer"><span>${p.name}</span><b>${time12(p.at)}</b></a>`).join('')}</div>
    <div class="hbtns">${adh('evening')}${adh('morning')}</div>
  </section>

  <section class="card tcard">
    <div class="chead"><h2>النهارده</h2><a class="link" href="#/habits">كل المواعيد ${ICON.chevron}</a></div>
    ${rows.length ? rows.map(todayRowHtml).join('') : '<div class="empty">مفيش حاجة النهارده</div>'}
  </section>

  ${(t.bills || []).length ? `<section class="card billcard">
    <div class="chead"><h2>فواتير مستنية</h2><a class="link" href="#/bills">الفواتير ${ICON.chevron}</a></div>
    ${t.bills.map((b) => `<a class="brow2" href="#/bills"><span class="dot ${b.late ? 'bad' : 'warn'}"></span>
      <span class="bn">${esc(b.title)}</span>
      <span class="bs">${b.late ? `فات معادها (${esc(b.due_date.slice(8))})` : b.days === 0 ? 'معادها النهارده' : b.days === 1 ? 'بكرة' : `بعد ${nf.format(b.days)} أيام`}</span>
      ${b.amount == null ? '' : `<span class="bv">${egp(b.amount)}</span>`}</a>`).join('')}
  </section>` : ''}

  ${(t.meals && (t.meals.lunch || t.meals.dinner)) ? `<a class="card mealcard" href="#/meals">
    <div class="mchead"><b>النهارده هنطبخ</b><span class="chev">${ICON.chevron}</span></div>
    <div class="mcline">${t.meals.lunch ? `<span>غدا · ${esc(splitMeal(t.meals.lunch).main)}</span>` : ''}${t.meals.lunch && splitMeal(t.meals.lunch).sweet ? `<span>حلو · ${esc(splitMeal(t.meals.lunch).sweet)}</span>` : ''}${t.meals.dinner ? `<span>عشا · ${esc(splitMeal(t.meals.dinner).main)}</span>` : ''}</div>
  </a>` : ''}

  <section class="card qscard"><h2>روحي على طول</h2>
    <div class="qgrid">${quickFor().map(([k, label]) => `<a class="qtile" href="#/${k}"><span class="itile hue-${SCREEN_HUE[k] || 'blue'}">${ICON[k] || ICON.menu}</span><span>${esc(label)}</span></a>`).join('')}</div>
  </section>

  ${state.me.role === 'owner' ? `<a class="card srvmini" id="srvmini" href="#/server">
    <div class="ninfo"><b>السيرفر</b><span id="srvminisub">بيجيب…</span></div>
    <span class="chev">${ICON.chevron}</span>
  </a>` : ''}

  <div class="secthead">دلوقتي</div>
  <div class="nowgrid">
    <div class="ncard" id="now-weather"><span class="nl">الحرارة · إسكندرية</span><b class="nv">—</b><span class="ns">بيجيب…</span></div>
    <div class="ncard" id="now-wash"><span class="nl">الغسيل</span><b class="nv">—</b><span class="ns">بيجيب…</span></div>
    <div class="ncard gold wide" id="now-gold"><span class="nl">الدهب · عيار 21</span><b class="nv">—</b><span class="ns">بيجيب…</span></div>
  </div>

  ${coffeeCard(hb.coffee)}

  <a class="card newsrot" id="newsrot" href="#/news" hidden>
    <div class="nrhead"><b>آخر الأخبار</b><span class="chev">${ICON.chevron}</span></div>
    <div class="nrbody" id="nrbody"></div>
  </a>`);
  bindTicks($app);
  loadLive();
  loadNewsRot();
  const mini = document.getElementById('srvmini');
  if (mini) loadServerMini(mini);
  // المواعيد بتتعلّم زيّ الورد: علامة لكل يوم
  $app.querySelectorAll('[data-ticksched]').forEach((b) => {
    b.onclick = () => act(async () => {
      const done = !b.classList.contains('on');
      await api('POST', `/api/schedules/${b.dataset.ticksched}/tick`, { done });
      render();
    });
  });
  // كوباية كوباية: دوس على كوباية تولّع لحد عندها، ودوس تاني على نفس الكوباية تطفيها
  $app.querySelectorAll('[data-ask]').forEach((b) => { b.onclick = () => act(async () => {
    const r = await api('POST', '/api/coffee/request', { drink: b.dataset.ask });
    toast(r.devices ? 'اتبعتلها، ووصلها إشعار' : 'اتبعتلها في الشات');
  }); });
  $app.querySelectorAll('[data-cup]').forEach((b) => { b.onclick = () => act(async () => {
    const key = b.dataset.cup; const i = Number(b.dataset.i);
    const cur = Number(hb.coffee.drinks[key] || 0);
    await api('POST', '/api/coffee/drink', { drink: key, set: i === cur ? i - 1 : i });
    render();
  }); });
}

// كارت القهوة: أربع مشروبات، كل واحد أربع كوبايات بشكل المشروب نفسه،
// والتوتال تقديري بالكافايين مقابل المرجع اليومي ٤٠٠ مجم.
// كل مشروب بأيقونته: فنجان للقهوة، حبة بن للاسبريسو، كوباية واسعة للماكياتو، برطمان للنسكافيه، وكيس شاي.
// (الأيقونات كلها من Phosphor — مفيش SVG مرسوم بالإيد، والتست بيمنع ده.)
const CUP = {
  coffee: pi('coffee', 'regular'),
  espresso: pi('coffee-bean', 'regular'),
  macchiato: pi('bowl-steam', 'regular'),
  nescafe: pi('jar', 'regular'),
  tea: pi('tea-bag', 'regular'),
};
// المشروبات اللي ليها زرار طلب — الكلام بتاعه هو، زي ما قاله
const ASK = { coffee: 'ممكن تعمليلي كوباية قهوة؟', tea: 'ممكن تعمليلي كوباية شاي؟' };

function coffeeCard(c) {
  const menu = c.menu || [];
  const left = Number(c.left || 0);
  return `<section class="card coffeecard2">
    <div class="chead"><b>القهوة</b><span>${nf.format(c.mg)} من ${nf.format(c.limit)} مجم كافايين</span></div>
    ${menu.map((d) => {
      const n = Number(c.drinks[d.key] || 0);
      const made = ((c.request_cups || {})[d.key] || []).map(Number);
      const cups = [1, 2, 3, 4].map((i) => `<button class="cup${n >= i ? ' on' : ''}${made.includes(i) ? ' made' : ''}" data-cup="${d.key}" data-i="${i}" aria-label="${esc(d.name)} كوباية ${i}" title="${esc(d.name)}">
        ${CUP[d.key] || CUP.coffee}${made.includes(i) ? '<i class="cmade" aria-hidden="true"></i>' : ''}</button>`).join('');
      const ask = ASK[d.key] ? `<button class="cask" data-ask="${d.key}" title="اطلب من بسنت">اطلب</button>` : '';
      return `<div class="crow"><div class="cname"><b>${esc(d.name)}</b><span>${nf.format(d.mg)} مجم للكوباية</span></div><div class="cups">${cups}</div>${ask}</div>`;
    }).join('')}
    <div class="cfoot${c.over ? ' over' : ''}"><span>تقديري النهارده <b>${nf.format(c.mg)} مجم</b></span><span>المرجع ${nf.format(c.limit)}</span><span>فاضل <b>${nf.format(left)}</b></span></div>
    ${c.over ? `<div class="cwarn">عدّيتي المرجع اليومي بـ${nf.format(c.mg - c.limit)} مجم — خفّفي الباقي</div>` : ''}
  </section>`;
}

// ---------- الميديا: what MiniDLNA has, browsed here and played by the phone ----------
