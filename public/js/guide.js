// دليل أول تشغيل للإشعارات: خطوات عامة، وخطوات حسب الشركة المصنّعة للموبايل.
// الملف ده بيانات بس (مفيش DOM)، فبيتقرا في الاختبارات من غير متصفح.

const BRANDS = {
  xiaomi: {
    name: 'شاومي / ريدمي / بوكو',
    steps: [
      'الإعدادات ثم التطبيقات ثم إدارة التطبيقات ثم Megahed\'s Home ثم التشغيل التلقائي: اسمحي.',
      'في نفس الشاشة: توفير البطارية ثم بدون قيود.',
      'الإعدادات ثم التطبيقات ثم الأذونات ثم الإشعارات: سمح، وخلي «تذكيرات البيت» مسموحة.',
      'من قايمة التطبيقات الأخيرة: اقفلي القفل على البرنامج عشان يفضل شغال في الخلفية.',
    ],
  },
  samsung: {
    name: 'سامسونج',
    steps: [
      'الإعدادات ثم العناية بالجهاز ثم البطارية ثم حدود استخدام الخلفية ثم التطبيقات غير المحظورة: ضيفي Megahed\'s Home.',
      'الإعدادات ثم التطبيقات ثم Megahed\'s Home ثم البطارية ثم غير مقيد.',
      'الإعدادات ثم التطبيقات ثم Megahed\'s Home ثم الإشعارات: سمح، وقناة «تذكيرات البيت» تفضل مسموحة.',
    ],
  },
  huawei: {
    name: 'هواوي / هونر',
    steps: [
      'الإعدادات ثم التطبيقات ثم Megahed\'s Home ثم بدء التشغيل ثم إدارة يدوية: فعّل «التشغيل التلقائي» و«تشغيل في الخلفية».',
      'الإعدادات ثم البطارية ثم بدء تشغيل التطبيقات: شيل القفل عن البرنامج.',
      'الإعدادات ثم الإشعارات: سمح بالإشعارات والوصول لشاشة القفل.',
    ],
  },
  oppo: {
    name: 'أوبو / ريلمي / ون بلس',
    steps: [
      'الإعدادات ثم التطبيقات ثم Megahed\'s Home ثم بدء التشغيل التلقائي: سمح.',
      'الإعدادات ثم البطارية ثم استهلاك البطارية في الخلفية: اسمحي بالتشغيل في الخلفية.',
      'الإعدادات ثم التطبيقات ثم Megahed\'s Home ثم الإشعارات: سمح.',
    ],
  },
  other: {
    name: 'موبايلات تانية',
    steps: [
      'الإعدادات ثم التطبيقات ثم Megahed\'s Home ثم البطارية: بدون قيود أو غير مقيد.',
      'لو الموبايل فيه «بدء التشغيل التلقائي» أو «تشغيل في الخلفية»: فعّله للبرنامج.',
      'الإعدادات ثم الإشعارات: سمح، وقناة «تذكيرات البيت» تفضل مسموحة.',
    ],
  },
};

/** الشركة اللي خطواتها بتظهر من Build.MANUFACTURER؛ أي حاجة تانية تاخد الخطوات العامة. */
export function brandKey(mfr) {
  const m = String(mfr || '').toLowerCase();
  if (/xiaomi|redmi|poco/.test(m)) return 'xiaomi';
  if (/samsung/.test(m)) return 'samsung';
  if (/huawei|honor/.test(m)) return 'huawei';
  if (/oppo|realme|oneplus/.test(m)) return 'oppo';
  return 'other';
}

export function brandGuide(mfr) {
  const key = brandKey(mfr);
  const b = BRANDS[key];
  return { key, name: b.name, steps: b.steps.slice() };
}

/** كل فحص في السلسلة وحالته: إذن الإشعارات، القناة، البطارية، المنبّهات الدقيقة، والخدمة. */
export function guideChecks(d = {}) {
  const out = [];
  const ch = Number(d.ch);
  out.push({ key: 'notif', ok: d.perm !== false && d.allowed !== false, label: 'إذن الإشعارات' });
  out.push({ key: 'channel', ok: !(ch === 0), label: 'قناة «تذكيرات البيت» مسموحة' });
  out.push({ key: 'battery', ok: d.batt !== false, label: 'البطارية بدون قيود' });
  out.push({ key: 'exact', ok: d.exact !== false, label: 'المنبّهات الدقيقة مسموحة' });
  out.push({ key: 'service', ok: d.run === true, label: 'خدمة التذكيرات شغالة' });
  return out;
}

/** الدليل لازم يظهر لوحده تاني لو فيه فحص من اللي فوق عطلان. */
export function guideNeeds(d = {}) {
  return guideChecks(d).some((x) => !x.ok);
}
