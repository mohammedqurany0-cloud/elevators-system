#!/usr/bin/env node
/* ============================================================
   indicators-auto.js — محرك الأتمتة الكاملة للمؤشرات (v131)
   ============================================================
   الاستخدام:
     node --experimental-sqlite indicators-auto.js <db> cycle '<json>'
     node --experimental-sqlite indicators-auto.js <db> one '<json>'      {code, force?}
     node --experimental-sqlite indicators-auto.js <db> history '<json>'  {code?, force?}
     node --experimental-sqlite indicators-auto.js <db> toggle '<json>'   {holdDays?}  — مدة احترام اليدوي فقط
     node --experimental-sqlite indicators-auto.js <db> status '{}'

   ماذا يفعل — يجعل كل مؤشرات المخاطر (67) تعمل آليًا:
   1) المؤشرات المربوطة بالبنك الدولي (12): قيمة حية mrnev + سلسلة تاريخية كاملة
      2000..2026 تُخزّن كصفوف تاريخية تغذي التحليلات والتنبؤ.
   2) المؤشرات الداخلية (5): تُحسب من قاعدة الشركة نفسها (المتأخرات، التجديد،
      الطلب، تحديثات القوانين).
   3) المؤشرات المقدَّرة آليًا (27): معادلات حتمية من محددات حية مخزنة (برنت، ذهب،
      نحاس، ألمنيوم، صلب، مؤشر الدولار، الصرف، الماكرو) — تُوسم «تقدير آلي» بشفافية.
   4) v131: لا مؤشر يدوي فقط أبدًا — الأتمتة إجبارية لكل مؤشر. أي قيمة يدوية
      تُحترم مؤقتًا خلال riskAutoHoldDays (افتراضي 30 يومًا) ثم تستأنف الآلية.
      كل مفاتيح الإيقاف القديمة (riskAutoOff:*) تُمسح آليًا في بداية كل دورة.
   5) v131: قيمة مضمونة لكل مؤشر في كل دورة — سلسلة احتياطية:
      المصدر الأساسي ← آخر قيمة آلية مخزنة (استمرار) ← القيمة الاحتياطية المعلنة FALLBACKS.
      المكتوب بمصدر AUTO ووسم «AUTO:FALLBACK» بشفافية كاملة في الملاحظة.
   6) v131: خريطة تبعيات DEPS — أي مؤشر يحتاج مؤشرات أخرى تعمل: الترتيب يضمن
      حساب المُعتمَد عليه أولًا، وحالة التبعيات تظهر في status.
   7) المؤشرات المُخفية سابقًا (v124 prune) تُعاد للنشاط تلقائيًا عند نجاح قيمة آلية.
   الكتابة في RiskIndicatorValue بمصدر AUTO — لا حذف أبدًا ولا لمس يدوي.
   الحالة تُخزن في Setting (riskAutoLast:*) وفي logs/indicators-auto-state.json.
   ============================================================ */
'use strict';

const fs = require('fs');
const path = require('path');

/* ================= كتالوج الأتمتة — 44 مؤشرًا غير مربوط مصدرًا حيًا =================
   method: 'WB' استيراد حقيقي (البنك الدولي) | 'INTERNAL' حساب من قاعدة الشركة | 'EST' تقدير آلي من محددات حية مخزنة
   wb: رمز البنك الدولي | deficit: القيمة = سالب المقياس الأصلي (عجز موجب) | pct: نسبة مئوية من percentile */
const AUTO_CATALOG = [
  { code: 'ECO_CORE_INFL',   nameAr: 'التضخم الجوهري (Core)',                 cat: 'ECONOMIC', sub: 'أسعار', unit: '%', dir: 'HIGHER_WORSE', w: 1.5, g: 10, y: 16, method: 'WB',  wb: 'FP.CPI.TOTL.ZG', note: 'آليًا من البنك الدولي: التضخم العام (أقرب مقيس رسمي للجوهري)' },
  { code: 'ECO_CBE_RATE',    nameAr: 'معدل الفائدة الأساسي',                   cat: 'ECONOMIC', sub: 'نقدي', unit: '%', dir: 'HIGHER_WORSE', w: 2, g: 14, y: 24, method: 'WB',  wb: 'FR.INR.RINR', note: 'آليًا من البنك الدولي: سعر الفائدة الحقيقي (بديل آلي للمعدل الاسمي للإيداع غير المتاح مجانًا)' },
  { code: 'ECO_RESERVES',    nameAr: 'الاحتياطي النقدي الأجنبي',               cat: 'ECONOMIC', sub: 'خارجي', unit: 'مليار دولار', dir: 'HIGHER_BETTER', w: 1.5, g: 45, y: 30, method: 'WB',  wb: 'FI.RES.TOTL.CD', scale: 1e-9, note: 'آليًا من البنك الدولي: الاحتياطي الكلي (مليار دولار)' },
  { code: 'ECO_RATING',      nameAr: 'التصنيف الائتماني السيادي (رقمي)',      cat: 'ECONOMIC', sub: 'خارجي', unit: 'من 1 (الأعلى) إلى 22', dir: 'HIGHER_WORSE', w: 1.5, g: 10, y: 16, method: 'EST', note: 'تقدير آلي من متوسط رتب الحكم العالمية (الاستقرار/الفعالية/القانون/الفساد)' },
  { code: 'ECO_PMI',         nameAr: 'مؤشر مديري المشتريات PMI',              cat: 'ECONOMIC', sub: 'نشاط', unit: 'نقطة (50 = الحياد)', dir: 'HIGHER_BETTER', w: 1, g: 50, y: 45, method: 'EST', note: 'تقدير آلي من نمو الناتج والصناعة والإنشاءات (الماكرو المخزن)' },
  { code: 'ECO_DEBT',        nameAr: 'الدين العام إلى الناتج المحلي',          cat: 'ECONOMIC', sub: 'مالية عامة', unit: '%', dir: 'HIGHER_WORSE', w: 1, g: 80, y: 95, method: 'WB',  wb: 'GC.DOD.TOTL.GD.ZS', note: 'آليًا من البنك الدولي' },
  { code: 'ECO_CABAL',       nameAr: 'عجز الحساب الجاري',                     cat: 'ECONOMIC', sub: 'خارجي', unit: '% من الناتج', dir: 'HIGHER_WORSE', w: 1, g: 3, y: 6, method: 'WB',  wb: 'BN.CAB.XOKA.GD.ZS', deficit: true, note: 'آليًا من البنك الدولي — العجز يُخزن موجبًا' },
  { code: 'ECO_BUDGET',      nameAr: 'عجز الموازنة العامة',                   cat: 'ECONOMIC', sub: 'مالية عامة', unit: '% من الناتج', dir: 'HIGHER_WORSE', w: 1, g: 6, y: 9, method: 'WB',  wb: ['GC.BAL.CASH.GD.ZS', 'GC.NLD.TOTL.GD.ZS'], deficit: true, note: 'آليًا من البنك الدولي — العجز يُخزن موجبًا (الرمز الأول ثم البديل)' },
  { code: 'ECO_FREIGHT',     nameAr: 'تكلفة الشحن الحاويات العالمية',         cat: 'ECONOMIC', sub: 'لوجستيات', unit: 'دولار (حاوية 40 قدمًا)', dir: 'HIGHER_WORSE', w: 1, g: 2500, y: 4000, method: 'EST', note: 'تقدير آلي من برنت ومؤشر الدولار والنحاس (لا يوجد مصدر مجاني مباشر لمؤشر دروري)' },
  { code: 'ECO_ELECTRICITY', nameAr: 'نمو أسعار الكهرباء والطاقة للمصانع',    cat: 'ECONOMIC', sub: 'طاقة', unit: '% سنويًا', dir: 'HIGHER_WORSE', w: 1, g: 5, y: 15, method: 'EST', note: 'تقدير آلي: التضخم العام + 2.5 نقطة (خطة رفع دعم الطاقة أعلى من التضخم العام تاريخيًا)' },
  { code: 'ECO_FX_SPREAD',   nameAr: 'الفارق مع السوق الموازي',               cat: 'ECONOMIC', sub: 'صرف', unit: '%', dir: 'HIGHER_WORSE', w: 1, g: 1, y: 5, method: 'EST', note: 'لا مصدر حي للسوق الموازي — القيمة الآلية الافتراضية صفر (توحد السوقين) ويمكن تعديلها يدويًا' },
  { code: 'ECO_M2',          nameAr: 'نمو السيولة النقدية M2',                cat: 'ECONOMIC', sub: 'نقدي', unit: '% سنويًا', dir: 'HIGHER_WORSE', w: 1, g: 15, y: 25, method: 'WB',  wb: 'FM.LBL.BMNY.ZG', note: 'آليًا من البنك الدولي: نمو المعروض النقدي العريض' },
  { code: 'ECO_NPL',         nameAr: 'القروض المتعثرة في الجهاز المصرفي',     cat: 'ECONOMIC', sub: 'مالية', unit: '%', dir: 'HIGHER_WORSE', w: 1, g: 5, y: 10, method: 'WB',  wb: ['FB.AST.NPER.ZS', 'FB.BNK.NPER.ZS'], note: 'آليًا من البنك الدولي (السلسلة تتوقف تحديثها سنوات أحيانًا — تاريخ آخر قيمة يظهر في التفصيل)' },
  { code: 'ECO_CUST_LATE',   nameAr: 'نسبة المتأخرات من المستحقات (شركتك)',   cat: 'ECONOMIC', sub: 'داخلي', unit: '%', dir: 'HIGHER_WORSE', w: 2, g: 10, y: 25, method: 'INTERNAL', note: 'تُحسب آليًا من أقساط التحصيل في قاعدتك: متأخر ÷ إجمالي المتبقي' },
  { code: 'GEO_GPR',         nameAr: 'مؤشر المخاطر الجيوسياسية العالمي GPR',  cat: 'GEOPOLITICAL', sub: 'عالمي', unit: 'نقطة (متوسط التاريخي ~100)', dir: 'HIGHER_WORSE', w: 2, g: 120, y: 200, method: 'EST', note: 'تقدير آلي من دفعات الذهب والبرنت فوق متوسطها 6 أشهر (وكيل النفور من المخاطرة)' },
  { code: 'GEO_REDSEA',      nameAr: 'مخاطر الملاحة بالبحر الأحمر وقناة السويس', cat: 'GEOPOLITICAL', sub: 'إقليمي', unit: 'من 100', dir: 'HIGHER_WORSE', w: 2, g: 30, y: 60, method: 'EST', note: 'تقدير آلي من دفعة برنت فوق متوسطها 6 أشهر + تقدير الشحن' },
  { code: 'GEO_REGION',      nameAr: 'التوترات الإقليمية المحيطة',            cat: 'GEOPOLITICAL', sub: 'إقليمي', unit: 'من 100', dir: 'HIGHER_WORSE', w: 1.5, g: 40, y: 65, method: 'EST', note: 'تقدير آلي من دفعة برنت والذهب فوق متوسطهما 6 أشهر' },
  { code: 'GEO_TRADEWAR',    nameAr: 'الحروب التجارية والرسوم الجمركية',      cat: 'GEOPOLITICAL', sub: 'تجارة', unit: 'من 100', dir: 'HIGHER_WORSE', w: 1.5, g: 40, y: 65, method: 'EST', note: 'تقدير آلي من دفعات مؤشر الدولار والصلب والألمنيوم' },
  { code: 'GEO_SANCTION',    nameAr: 'تعثر التوريد بعقوبات أو قيود تصدير',    cat: 'GEOPOLITICAL', sub: 'تجارة', unit: 'من 100', dir: 'HIGHER_WORSE', w: 1.5, g: 25, y: 50, method: 'EST', note: 'تقدير آلي من دفعات النحاس والألمنيوم (معادن خاضعة لقيود)' },
  { code: 'GEO_SUPPLY',      nameAr: 'اضطراب سلاسل الإمداد العالمي GSCPI',    cat: 'GEOPOLITICAL', sub: 'إمداد', unit: 'انحراف معياري (0 = طبيعي)', dir: 'HIGHER_WORSE', w: 1.5, g: 0.5, y: 1.5, method: 'EST', note: 'تقدير آلي من دفعات النحاس والصلب والشحن — بمقياس انحراف معياري' },
  { code: 'GEO_ENERGY',      nameAr: 'اضطراب أسواق الطاقة الدولية',           cat: 'GEOPOLITICAL', sub: 'طاقة', unit: 'من 100', dir: 'HIGHER_WORSE', w: 1, g: 40, y: 65, method: 'EST', note: 'تقدير آلي مستقيم من مستوى برنت الحالي' },
  { code: 'GEO_CYBER',       nameAr: 'التهديدات السيبرانية للشركات',          cat: 'GEOPOLITICAL', sub: 'تقني', unit: 'من 100', dir: 'HIGHER_WORSE', w: 1, g: 40, y: 65, method: 'EST', note: 'تقدير آلي: أساس 45 يتعدل بدفعة الذهب (النفور من المخاطرة العام)' },
  { code: 'GEO_FXWARS',      nameAr: 'مخاطر أسواق العملات الناشئة',           cat: 'GEOPOLITICAL', sub: 'صرف', unit: 'من 100', dir: 'HIGHER_WORSE', w: 1, g: 40, y: 65, method: 'EST', note: 'تقدير آلي من دفعة مؤشر الدولار وتقلب الدولار/الجنيه' },
  { code: 'GEO_CHINA',       nameAr: 'اضطرابات توريد المكونات الآسيوية',      cat: 'GEOPOLITICAL', sub: 'إمداد', unit: 'من 100', dir: 'HIGHER_WORSE', w: 1.5, g: 35, y: 60, method: 'EST', note: 'تقدير آلي من دفعات الألمنيوم والنحاس والشحن' },
  { code: 'GEO_INSURANCE',   nameAr: 'أقساط الشحن والتأمين البحري',           cat: 'GEOPOLITICAL', sub: 'لوجستيات', unit: 'من 100', dir: 'HIGHER_WORSE', w: 1, g: 35, y: 60, method: 'EST', note: 'تقدير آلي مستقيم من تقدير تكلفة الشحن' },
  { code: 'POL_STAB',        nameAr: 'الاستقرار السياسي والحكومي',            cat: 'POLITICAL', sub: 'حكم', unit: 'من 100 (أعلى أفضل)', dir: 'HIGHER_BETTER', w: 1.5, g: 70, y: 50, method: 'WB',  wb: 'GOV_WGI_PV.SC', src3: true, note: 'آليًا من البنك الدولي: درجة الاستقرار السياسي 0-100 (مؤشرات الحكم العالمية WGI)' },
  { code: 'POL_EFFECT',      nameAr: 'فعالية الحكومة وجودة التنظيم',          cat: 'POLITICAL', sub: 'حكم', unit: 'من 100 (أعلى أفضل)', dir: 'HIGHER_BETTER', w: 1, g: 65, y: 45, method: 'WB',  wb: 'GOV_WGI_GE.SC', src3: true, note: 'آليًا من البنك الدولي: درجة فعالية الحكومة 0-100 (WGI)' },
  { code: 'POL_RULE',        nameAr: 'سيادة القانون وإنفاذ العقود',           cat: 'POLITICAL', sub: 'قانون', unit: 'من 100 (أعلى أفضل)', dir: 'HIGHER_BETTER', w: 1.5, g: 65, y: 45, method: 'WB',  wb: 'GOV_WGI_RL.SC', src3: true, note: 'آليًا من البنك الدولي: درجة سيادة القانون 0-100 (WGI)' },
  { code: 'POL_CORR',        nameAr: 'مدركات الفساد وتكلفة الامتثال',         cat: 'POLITICAL', sub: 'حكم', unit: 'من 100 (أعلى أفضل)', dir: 'HIGHER_BETTER', w: 1, g: 45, y: 30, method: 'WB',  wb: 'GOV_WGI_CC.SC', src3: true, note: 'آليًا من البنك الدولي: درجة مكافحة الفساد 0-100 (WGI)' },
  { code: 'POL_TAXCHURN',    nameAr: 'تقلب السياسات الضريبية والجمركية',      cat: 'POLITICAL', sub: 'تشريع', unit: 'من 100', dir: 'HIGHER_WORSE', w: 1.5, g: 35, y: 60, method: 'INTERNAL', note: 'تُحسب آليًا من تحديثات القوانين الضريبية/الجمركية في آخر 12 شهرًا بقاعدتك' },
  { code: 'POL_LABORCHURN',  nameAr: 'تغيرات قانون العمل والتأمينات',         cat: 'POLITICAL', sub: 'تشريع', unit: 'من 100', dir: 'HIGHER_WORSE', w: 1, g: 35, y: 60, method: 'INTERNAL', note: 'تُحسب آليًا من تحديثات قوانين العمل/التأمينات/الأجور في آخر 12 شهرًا' },
  { code: 'POL_ELECT',       nameAr: 'قرب الدورات الانتخابية والتحولات',      cat: 'POLITICAL', sub: 'دورة', unit: 'من 100', dir: 'HIGHER_WORSE', w: 1, g: 35, y: 60, method: 'EST', note: 'تقدير آلي من جدول الدورات الانتخابية المعلنة — المواعيد قابلة للتعديل اليدوي' },
  { code: 'POL_EXPRO',       nameAr: 'مخاطر المساس بالملكية أو التأميم',      cat: 'POLITICAL', sub: 'ملكية', unit: 'من 100', dir: 'HIGHER_WORSE', w: 1, g: 20, y: 45, method: 'EST', note: 'تقدير آلي عكسي من رتبة سيادة القانون (قانون أضعف = خطر أعلى)' },
  { code: 'POL_PERMITS',     nameAr: 'استقرار التراخيص واشتراطات البناء',     cat: 'POLITICAL', sub: 'تنظيم', unit: 'من 100 (أعلى أفضل)', dir: 'HIGHER_BETTER', w: 1.5, g: 65, y: 45, method: 'EST', note: 'تقدير آلي من رتبة فعالية الحكومة' },
  { code: 'POL_FXCTRL',      nameAr: 'تشدد ضوابط التحويل والاعتمادات',        cat: 'POLITICAL', sub: 'نظام', unit: 'من 100', dir: 'HIGHER_WORSE', w: 2, g: 35, y: 60, method: 'EST', note: 'تقدير آلي من مستوى الاحتياطي الأجنبي + دفعة مؤشر الدولار' },
  { code: 'SEC_DEMAND',      nameAr: 'نمو الطلب على المصاعد الجديدة',         cat: 'SECTOR', sub: 'سوق', unit: '% سنويًا', dir: 'HIGHER_BETTER', w: 1.5, g: 8, y: 4, method: 'INTERNAL', note: 'تُحسب آليًا من نمو مقايساتك آخر 90 يومًا مقابل 90 سابقًا' },
  { code: 'SEC_IMPORT',      nameAr: 'الاعتماد على المكونات المستوردة',       cat: 'SECTOR', sub: 'توريد', unit: '% من التكلفة', dir: 'HIGHER_WORSE', w: 1.5, g: 40, y: 70, method: 'EST', note: 'تقدير آلي: أساس القطاع 55% يتعدل بضغوط ضوابط الصرف' },
  { code: 'SEC_COMP',        nameAr: 'المنافسة السعرية في سوق المصاعد',       cat: 'SECTOR', sub: 'سوق', unit: 'من 100', dir: 'HIGHER_WORSE', w: 1, g: 50, y: 75, method: 'INTERNAL', note: 'تُحسب آليًا من نسبة المقايسات المحولة لعقود (معدل الفوز)' },
  { code: 'SEC_CODE',        nameAr: 'تغيرات كود المصاعد والاشتراطات',        cat: 'SECTOR', sub: 'تنظيم', unit: 'من 100', dir: 'HIGHER_WORSE', w: 1, g: 30, y: 55, method: 'EST', note: 'تقدير آلي من دورة تحديث الكود (4 سنوات من آخر إصدار 2022)' },
  { code: 'SEC_SKILLS',      nameAr: 'ندرة فنيي المصاعد المهرة',              cat: 'SECTOR', sub: 'عمالة', unit: 'من 100', dir: 'HIGHER_WORSE', w: 1.5, g: 40, y: 65, method: 'EST', note: 'تقدير آلي: أساس 50 يتعدل بنمو طلب الصيانة الداخلي' },
  { code: 'SEC_FXEXPO',      nameAr: 'تعرض التكاليف لعملات التوريد',          cat: 'SECTOR', sub: 'صرف', unit: 'من 100', dir: 'HIGHER_WORSE', w: 1.5, g: 40, y: 65, method: 'EST', note: 'تقدير آلي من نسب الاعتماد على الاستيراد' },
  { code: 'SEC_STEEL',       nameAr: 'سعر حديد التسليح محليًا',               cat: 'SECTOR', sub: 'مواد', unit: 'جنيه/طن', dir: 'HIGHER_WORSE', w: 1, g: 45000, y: 55000, method: 'EST', note: 'تقدير آلي: الصلب العالمي × الصرف × هامش تحويل محلي 1.32' },
  { code: 'SEC_RENEWAL',     nameAr: 'معدل تجديد عقود الصيانة',               cat: 'SECTOR', sub: 'داخلي', unit: '%', dir: 'HIGHER_BETTER', w: 1.5, g: 85, y: 70, method: 'INTERNAL', note: 'تُحسب آليًا من عقودك: المجدد ÷ المنتهي في آخر 12 شهرًا' },
  { code: 'SEC_AUTOMATION',  nameAr: 'أتمتة الصناعة والذكاء الاصطناعي',       cat: 'SECTOR', sub: 'تقني', unit: 'درجة 1-10', dir: 'HIGHER_WORSE', w: 1, g: 4, y: 6, method: 'EST', note: 'تقدير آلي من زخم أسهم صانعي المصاعد (أوتس/كونه) فوق متوسطها 6 أشهر' },
];
const AUTO_BY_CODE = {};
AUTO_CATALOG.forEach((d) => { AUTO_BY_CODE[d.code] = d; });

/* ===== v131: القيم الاحتياطية المضمونة (FALLBACKS) — سلسلة: المصدر ← آخر آلية مخزنة ← هذه القيمة =====
   أرقام معلنة وشفافة، مأخوذة من نطاقات مصر التاريخية/النموذجية لكل مؤشر، وتُوسم
   «احتياطي» في الملاحظة — لا يبقى أي مؤشر بلا قيمة أبدًا حتى مع فشل كل المصادر. */
const FALLBACKS = {
  ECO_CORE_INFL: 18, ECO_CBE_RATE: 20, ECO_RESERVES: 40, ECO_RATING: 13, ECO_PMI: 48,
  ECO_DEBT: 88, ECO_CABAL: 4, ECO_BUDGET: 7, ECO_FREIGHT: 3200, ECO_ELECTRICITY: 20,
  ECO_FX_SPREAD: 0, ECO_M2: 20, ECO_NPL: 5, ECO_CUST_LATE: 15,
  GEO_GPR: 110, GEO_REDSEA: 45, GEO_REGION: 45, GEO_TRADEWAR: 45, GEO_SANCTION: 35,
  GEO_SUPPLY: 0.8, GEO_ENERGY: 45, GEO_CYBER: 50, GEO_FXWARS: 45, GEO_CHINA: 40, GEO_INSURANCE: 45,
  POL_STAB: 50, POL_EFFECT: 50, POL_RULE: 48, POL_CORR: 40, POL_TAXCHURN: 45,
  POL_LABORCHURN: 40, POL_ELECT: 45, POL_EXPRO: 45, POL_PERMITS: 50, POL_FXCTRL: 55,
  SEC_DEMAND: 6, SEC_IMPORT: 55, SEC_COMP: 55, SEC_CODE: 60, SEC_SKILLS: 55,
  SEC_FXEXPO: 60, SEC_STEEL: 52000, SEC_RENEWAL: 75, SEC_AUTOMATION: 5,
};

/* ===== v131: خريطة تبعيات المؤشرات — أي مؤشر يحتاج مؤشرات أخرى ليعمل =====
   ترتيب الحل يضمن حساب التبعيات أولًا (WB ثم INTERNAL ثم EST، وداخل EST بعمق التبعية)،
   وسلسلة الاحتياط تضمن أن التبعية لها قيمة دائمًا — فلا يعلق مؤشر على مؤشر بلا قيمة. */
const DEPS = {
  ECO_RATING: ['POL_STAB', 'POL_EFFECT', 'POL_RULE', 'POL_CORR'],
  ECO_ELECTRICITY: ['ECO_CORE_INFL'],
  GEO_REDSEA: ['ECO_FREIGHT'],
  GEO_INSURANCE: ['ECO_FREIGHT'],
  POL_EXPRO: ['POL_RULE'],
  POL_PERMITS: ['POL_EFFECT'],
  POL_FXCTRL: ['ECO_RESERVES'],
  SEC_IMPORT: ['POL_FXCTRL'],
  SEC_FXEXPO: ['SEC_IMPORT'],
  SEC_SKILLS: ['SEC_DEMAND'],
};
function depsOf(code) { return DEPS[code] || []; }
function depDepth(code) { // عمق التبعية داخل EST — لترتيب الحل الصحيح (التبعية الأعمق تُحسب أولًا)
  let max = 0;
  for (const d of depsOf(code)) {
    const dd = AUTO_BY_CODE[d] && AUTO_BY_CODE[d].method === 'EST' ? 1 + depDepth(d) : 0;
    if (dd > max) max = dd;
  }
  return max;
}

/* ================= أدوات عامة ================= */
const round = (v, n) => { const p = Math.pow(10, n || 4); return Math.round(Number(v) * p) / p; };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const fin = (v) => (typeof v === 'number' && Number.isFinite(v));
function openDb(dbPath, readOnly) {
  const { DatabaseSync } = require('node:sqlite');
  return new DatabaseSync(dbPath, readOnly ? { readOnly: true } : {});
}
function tableExists(db, t) {
  const r = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name = ?").get(t);
  return !!r;
}
function colExists(db, t, c) {
  try { return db.prepare('PRAGMA table_info(' + t + ')').all().some((x) => x.name === c); } catch (e) { return false; }
}
async function jget(url, timeoutMs) {
  const r = await fetch(url, { signal: AbortSignal.timeout(timeoutMs || 20000), cache: 'no-store', headers: { 'User-Agent': 'ElevatorsSystem/130 (+local)' } });
  if (!r.ok) throw new Error('HTTP ' + r.status + ' من ' + new URL(url).host);
  return r.json();
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ================= قراءة المخزون الحي من القاعدة ================= */
function getSetting(db, key, dflt) {
  try { const r = db.prepare('SELECT value FROM Setting WHERE key = ?').get(key); return r && r.value !== null && r.value !== undefined ? String(r.value) : dflt; } catch (e) { return dflt; }
}
function setSetting(db, key, value) {
  const now = new Date().toISOString();
  const hasUpd = colExists(db, 'Setting', 'updatedAt');
  const v = String(value).slice(0, 4000);
  const ex = db.prepare('SELECT key FROM Setting WHERE key = ?').get(key);
  if (ex) {
    db.prepare('UPDATE Setting SET value = ?' + (hasUpd ? ', updatedAt = ?' : '') + ' WHERE key = ?').run(v, ...(hasUpd ? [now] : []), key);
  } else {
    const id = 'sauto-' + key.replace(/[^A-Za-z0-9]/g, '').slice(0, 42) + '-' + Date.now().toString(36) + Math.floor(Math.random() * 1296).toString(36);
    if (hasUpd) db.prepare('INSERT INTO Setting (id, key, value, updatedAt) VALUES (?,?,?,?)').run(id, key, v, now);
    else db.prepare('INSERT INTO Setting (id, key, value) VALUES (?,?,?)').run(id, key, v);
  }
}
function latestLive(db, symbol) { // آخر قيمة حية مخزنة (LIVE_*)
  try {
    const r = db.prepare("SELECT value, date, source FROM EconomicIndicator WHERE symbol = ? AND value IS NOT NULL ORDER BY date DESC, createdAt DESC LIMIT 1").get('LIVE_' + symbol);
    return r ? { value: Number(r.value), date: r.date, source: r.source || '' } : null;
  } catch (e) { return null; }
}
function liveHistory(db, symbol, n) { // آخر n نقطة تاريخية للرمز مرتبة تصاعديًا
  try {
    const rows = db.prepare("SELECT value, date FROM EconomicIndicator WHERE symbol = ? AND value IS NOT NULL ORDER BY date DESC LIMIT ?").all('LIVE_' + symbol, Math.max(n * 3, 30) | 0);
    return rows.map((r) => ({ value: Number(r.value), date: String(r.date).slice(0, 10) })).filter((x) => fin(x.value)).sort((a, b) => (a.date < b.date ? -1 : 1)).slice(-n);
  } catch (e) { return []; }
}
function macroLatest(db, key, country) {
  try {
    const r = db.prepare('SELECT value, year FROM MacroSeries WHERE key = ? AND country = ? ORDER BY year DESC LIMIT 1').get(key, country || 'EGY');
    return r ? { value: Number(r.value), year: r.year } : null;
  } catch (e) { return null; }
}
function riskLatest(db, code) {
  try {
    const ind = db.prepare('SELECT id FROM RiskIndicator WHERE code = ?').get(code);
    if (!ind) return null;
    const r = db.prepare('SELECT value, date, source FROM RiskIndicatorValue WHERE indicatorId = ? AND value IS NOT NULL ORDER BY date DESC LIMIT 1').get(ind.id);
    return r ? { value: Number(r.value), date: String(r.date).slice(0, 10), source: r.source || '' } : null;
  } catch (e) { return null; }
}
function spikePct(hist, win) { // دفعة آخر قيمة فوق متوسط نافذة سابقة — كسر مئوي (0 = بلا دفعة)
  if (!hist || hist.length < 4) return null;
  const last = hist[hist.length - 1].value;
  const prev = hist.slice(Math.max(0, hist.length - 1 - win), hist.length - 1);
  if (!prev.length) return null;
  const avg = prev.reduce((s, x) => s + x.value, 0) / prev.length;
  if (!fin(avg) || avg <= 0) return null;
  return clamp((last - avg) / avg, -0.5, 1.5);
}
function volPct(hist) { // تقلب العوائد الشهرية (انحراف معياري) كنسبة
  if (!hist || hist.length < 6) return null;
  const rets = [];
  for (let i = 1; i < hist.length; i++) { if (hist[i - 1].value > 0) rets.push((hist[i].value - hist[i - 1].value) / hist[i - 1].value); }
  if (rets.length < 4) return null;
  const m = rets.reduce((s, x) => s + x, 0) / rets.length;
  const sd = Math.sqrt(rets.reduce((s, x) => s + (x - m) * (x - m), 0) / rets.length);
  return sd;
}
function safeNum(x, d) { return fin(x) ? x : d; }

/* ================= طبقة المحددات الحية — يجلبها المحرك بنفسه إن لم تكن مخزنة =================
   تكتب في EconomicIndicator (LIVE_*) وتعود إلى السياق — فتصبح التقديرات مكتفية ذاتيًا
   حتى لو لم تُشغّل تعبئة الواجهة أو حلقات الماكرو بعد. */
const YH_OK = /^https:\/\/query[12]\.finance\.yahoo\.com\//;
async function stooqClose(sym) {
  const t = await jget('https://stooq.com/q/l/?s=' + encodeURIComponent(sym) + '&f=sd2t2ohlcv&h&e=csv', 12000);
  if (typeof t !== 'string' || t.indexOf('Symbol') !== 0) return null;
  const lines = String(t).trim().split('\n'); if (lines.length < 2) return null;
  const cols = lines[1].split(','); const v = Number(cols[cols.length - 1]);
  return Number.isFinite(v) && v > 0 ? v : null;
}
async function tvScan(market, ticker) {
  const j = await fetch('https://scanner.tradingview.com/' + encodeURIComponent(market) + '/scan', { method: 'POST', signal: AbortSignal.timeout(12000), headers: { 'Content-Type': 'application/json', 'User-Agent': 'Mozilla/5.0 (compatible; ElevatorsSystem)' }, body: JSON.stringify({ symbols: { tickers: [ticker] }, columns: ['close'] }) });
  const o = await j.json();
  const d = o && Array.isArray(o.data) && o.data[0] && Array.isArray(o.data[0].d) ? Number(o.data[0].d[0]) : NaN;
  return Number.isFinite(d) ? d : null;
}
async function yahooPrice(syms) {
  for (const s of syms) {
    try {
      const j = await jget('https://query1.finance.yahoo.com/v8/finance/chart/' + encodeURIComponent(s) + '?interval=1d&range=1mo', 15000);
      const p = j && j.chart && j.chart.result && j.chart.result[0] && j.chart.result[0].meta && j.chart.result[0].meta.regularMarketPrice;
      if (fin(Number(p))) return { value: Number(p), via: s, source: 'Yahoo Finance' };
    } catch (e) { }
    await sleep(200);
  }
  return null;
}
async function fetchQuote(syms, stooqSym, tvCands) { // سلسلة: ياهو ← Stooq ← TradingView
  const y = await yahooPrice(syms);
  if (y) return y;
  if (stooqSym) { try { const v = await stooqClose(stooqSym); if (v !== null) return { value: v, source: 'Stooq (' + stooqSym + ')' }; } catch (e) { } }
  for (const c of tvCands || []) { try { const v = await tvScan(c[0], c[1]); if (v !== null) return { value: v, source: 'TradingView (' + c[1] + ')' }; } catch (e) { } }
  return null;
}
async function erFx(base, quote) {
  try {
    const j = await jget('https://open.er-api.com/v6/latest/' + encodeURIComponent(base), 15000);
    const r = j && j.rates && j.rates[quote];
    if (fin(Number(r)) && Number(r) > 0) return { value: Number(r), source: 'open.er-api.com' };
  } catch (e) { }
  try {
    const j = await jget('https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/' + String(base).toLowerCase() + '.json', 15000);
    const r = j && j[String(base).toLowerCase()] && j[String(base).toLowerCase()][String(quote).toLowerCase()];
    if (fin(Number(r)) && Number(r) > 0) return { value: Number(r), source: 'currency-api (jsdelivr)' };
  } catch (e) { }
  return null;
}
function writeLive(db, sym, label, value, unit, source) {
  try {
    const id = 'EI-A-' + sym.replace(/[^A-Za-z0-9]/g, '').slice(0, 30) + '-' + Date.now().toString(36) + Math.floor(Math.random() * 1296).toString(36);
    const hasKind = colExists(db, 'EconomicIndicator', 'kind');
    db.prepare('INSERT INTO EconomicIndicator (id' + (hasKind ? ', kind' : '') + ', symbol, label, value, currency, unit, source, note, date, createdAt) VALUES (' + ['?', hasKind ? '?' : '', '?', '?', '?', '?', '?', '?', '?', '?'].filter(Boolean).join(',') + ')')
      .run(id, ...(hasKind ? ['CUSTOM'] : []), 'LIVE_' + sym, label.slice(0, 120), value, 'EGP', unit || null, String(source).slice(0, 60), 'AUTO:PROXY (v130)', new Date().toISOString(), new Date().toISOString());
  } catch (e) { }
}
async function yahooQuoteAndHistory(syms) { // السعر الحالي + تاريخ شهري 12 نقطة من طلب واحد
  for (const s of syms) {
    try {
      const j = await jget('https://query1.finance.yahoo.com/v8/finance/chart/' + encodeURIComponent(s) + '?interval=1mo&range=1y', 15000);
      const r0 = j && j.chart && j.chart.result && j.chart.result[0];
      const m = r0 && r0.meta;
      if (!(m && fin(Number(m.regularMarketPrice)))) continue;
      const ts = (r0.timestamp || []); const cl = (r0.indicators && r0.indicators.quote && r0.indicators.quote[0] && r0.indicators.quote[0].close) || [];
      const hist = [];
      for (let i = 0; i < ts.length && i < cl.length; i++) { const v = Number(cl[i]); if (fin(v) && v > 0) hist.push({ date: new Date(ts[i] * 1000).toISOString(), value: v }); }
      return { value: Number(m.regularMarketPrice), source: 'Yahoo Finance', hist };
    } catch (e) { }
    await sleep(200);
  }
  return null;
}
async function currencyApiHistory(base, quote, months) { // تاريخ شهري من currency-api (نمط المستورد v104)
  const out = [];
  for (let i = months; i >= 1; i--) {
    const d = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth() - i, 1));
    const ds = d.toISOString().slice(0, 10);
    try {
      const j = await jget('https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@' + ds + '/v1/currencies/' + String(base).toLowerCase() + '.json', 12000);
      const v = j && j[String(base).toLowerCase()] && j[String(base).toLowerCase()][String(quote).toLowerCase()];
      if (fin(Number(v)) && Number(v) > 0) out.push({ date: ds + 'T00:00:00.000Z', value: Number(v) });
    } catch (e) { }
    await sleep(110);
  }
  return out;
}
function writeLiveHist(db, sym, label, unit, hist) { // تاريخ المحددات يغذي دفعات التقديرات فورًا
  try {
    const hasKind = colExists(db, 'EconomicIndicator', 'kind');
    for (const p of hist) {
      const day = String(p.date).slice(0, 10);
      const ex = db.prepare("SELECT id FROM EconomicIndicator WHERE symbol = ? AND substr(date,1,10) = ? AND note LIKE 'AUTO:PROXY%'").get('LIVE_' + sym, day);
      if (ex) continue;
      const id = 'EI-A-' + sym.replace(/[^A-Za-z0-9]/g, '').slice(0, 30) + '-' + day.replace(/-/g, '');
      db.prepare('INSERT INTO EconomicIndicator (id' + (hasKind ? ', kind' : '') + ', symbol, label, value, currency, unit, source, note, date, createdAt) VALUES (' + ['?', hasKind ? '?' : '', '?', '?', '?', '?', '?', '?', '?', '?'].filter(Boolean).join(',') + ')')
        .run(id, ...(hasKind ? ['CUSTOM'] : []), 'LIVE_' + sym, label.slice(0, 120), p.value, 'EGP', unit || null, 'History Bootstrap', 'AUTO:PROXY (v130)', p.date, new Date().toISOString());
    }
  } catch (e) { }
}
function liveCount(db, sym) { try { return db.prepare("SELECT COUNT(*) n FROM EconomicIndicator WHERE symbol = ? AND value IS NOT NULL").get('LIVE_' + sym).n; } catch (e) { return 0; } }
async function ensureProxies(db, ctx) {
  const NEED = [
    { sym: 'BZ=F', syms: ['BZ=F'], stooq: 'cb.f', tv: [['cfd', 'TVC:BZ']], label: 'نفط برنت', unit: 'دولار/برميل', key: 'brent' },
    { sym: 'GC=F', syms: ['GC=F'], stooq: 'xauusd', tv: [['cfd', 'TVC:GOLD']], label: 'الأونصة الذهبية', unit: 'دولار/أونصة', key: 'gold' },
    { sym: 'HG=F', syms: ['HG=F'], stooq: 'hg.f', tv: [['cfd', 'TVC:HG']], label: 'النحاس العالمي', unit: 'دولار/رطل', key: 'copper' },
    { sym: 'ALI=F', syms: ['ALI=F'], stooq: 'ali.f', tv: [['cfd', 'TVC:ALU']], label: 'الألمنيوم العالمي', unit: 'دولار/طن', key: 'alum' },
    { sym: 'STEEL.F', syms: ['STEEL.F', 'MT', 'XME'], stooq: null, tv: [], label: 'الصلب العالمي', unit: 'دولار/طن', key: 'steel' },
    { sym: 'DX-Y.NYB', syms: ['DX-Y.NYB'], stooq: null, tv: [['cfd', 'TVC:DXY']], label: 'مؤشر الدولار الأمريكي', unit: 'نقطة', key: 'usdIdx' },
  ];
  for (const n of NEED) {
    if (ctx[n.key]) continue;
    const thin = liveCount(db, n.sym) < 4; // تاريخ قليل؟ اجلب تاريخ 12 شهرًا من طلب واحد
    const got = thin ? await yahooQuoteAndHistory(n.syms) : await fetchQuote(n.syms, n.stooq, n.tv);
    if (got) {
      ctx[n.key] = { value: got.value, date: new Date().toISOString(), source: got.source };
      writeLive(db, n.sym, n.label, got.value, n.unit, got.source);
      if (got.hist && got.hist.length) writeLiveHist(db, n.sym, n.label, n.unit, got.hist);
    }
    await sleep(150);
  }
  // تمهيد تاريخ أسهم صانعي المصاعد (يغذي SEC_AUTOMATION)
  for (const s of [{ sym: 'OTIS', syms: ['OTIS'], label: 'أوتس وورلد وايد', unit: 'دولار' }, { sym: 'KONE.HE', syms: ['KONE.HE', 'KNEBY'], label: 'كونه', unit: 'يورو' }]) {
    if (liveCount(db, s.sym) >= 4) continue;
    const got = await yahooQuoteAndHistory(s.syms);
    if (got) { writeLive(db, s.sym, s.label, got.value, s.unit, got.source); if (got.hist && got.hist.length) writeLiveHist(db, s.sym, s.label, s.unit, got.hist); }
    await sleep(150);
  }
  if (!ctx.usdEgp) {
    const fx = await erFx('USD', 'EGP');
    if (fx) {
      ctx.usdEgp = { value: fx.value, date: new Date().toISOString(), source: fx.source };
      writeLive(db, 'USD_EGP', 'الدولار مقابل الجنيه', fx.value, 'جنيه/دولار', fx.source);
    }
  }
  if (liveCount(db, 'USD_EGP') < 6) { // تاريخ الصرف الشهري لتقلب GEO_FXWARS وSEC_STEEL
    try { writeLiveHist(db, 'USD_EGP', 'الدولار مقابل الجنيه', 'جنيه/دولار', await currencyApiHistory('USD', 'EGP', 12)); } catch (e) { }
  }
}
async function ensureMacro(db, ctx) {
  // ينقص الماكرو؟ يجلبه من البنك الدولي ويخزنه في MacroSeries — يغذي PMI وبقية الشاشات
  try { db.exec('CREATE TABLE IF NOT EXISTS MacroSeries (key TEXT NOT NULL, country TEXT NOT NULL, year INTEGER NOT NULL, value REAL, updatedAt TEXT NOT NULL, PRIMARY KEY (key, country, year))'); } catch (e) { }
  if (!ctx.infl) {
    try {
      const rows = await wbSeriesOf('FP.CPI.TOTL.ZG', false);
      const last = rows.length ? rows[rows.length - 1] : null;
      if (last) {
        ctx.infl = { value: last.value, year: last.year };
        try { db.prepare('INSERT OR REPLACE INTO MacroSeries (key, country, year, value, updatedAt) VALUES (?,?,?,?,?)').run('inflation', 'EGY', last.year, last.value, new Date().toISOString()); } catch (e) { }
      }
    } catch (e) { }
    await sleep(150);
  }
  if (!ctx.gdp) {
    try {
      const rows = await wbSeriesOf('NY.GDP.MKTP.KD.ZG', false);
      const last = rows.length ? rows[rows.length - 1] : null;
      if (last) {
        ctx.gdp = { value: last.value, year: last.year };
        try { db.prepare('INSERT OR REPLACE INTO MacroSeries (key, country, year, value, updatedAt) VALUES (?,?,?,?,?)').run('gdp-growth', 'EGY', last.year, last.value, new Date().toISOString()); } catch (e) { }
      }
    } catch (e) { }
    await sleep(150);
  }
  if (!ctx.ind) {
    try {
      const rows = await wbSeriesOf('NV.IND.TOTL.ZS', false);
      const last = rows.length ? rows[rows.length - 1] : null;
      if (last) {
        ctx.ind = { value: last.value, year: last.year };
        try { db.prepare('INSERT OR REPLACE INTO MacroSeries (key, country, year, value, updatedAt) VALUES (?,?,?,?,?)').run('industry-construction', 'EGY', last.year, last.value, new Date().toISOString()); } catch (e) { }
      }
    } catch (e) { }
    await sleep(150);
  }
}

/* ================= الحسابات الداخلية من قاعدة الشركة ================= */
function internalCustLate(db) {
  if (!tableExists(db, 'Installment')) return { err: 'جدول الأقساط غير موجود بعد' };
  const today = new Date().toISOString().slice(0, 10);
  const rows = db.prepare("SELECT amount, paidAmount, dueDate, status FROM Installment").all();
  let rem = 0, late = 0;
  for (const r of rows) {
    const remI = Math.max(0, (Number(r.amount) || 0) - (Number(r.paidAmount) || 0));
    rem += remI;
    const st = String(r.status || '').toUpperCase();
    const due = String(r.dueDate || '').slice(0, 10);
    if (due && due < today && st !== 'PAID') late += remI;
  }
  if (rem <= 0) return { err: 'لا مستحقات مسجلة بعد — تُحسب آليًا فور إدخال الأقساط' };
  return { value: round(late / rem * 100, 2), detail: 'متأخر ' + Math.round(late).toLocaleString('en-US') + ' ÷ متبقي ' + Math.round(rem).toLocaleString('en-US') + ' ج.م' };
}
function internalRenewal(db) {
  if (!tableExists(db, 'Contract')) return { err: 'جدول العقود غير موجود بعد' };
  const d12 = new Date(Date.now() - 365 * 86400000).toISOString().slice(0, 10);
  const today = new Date().toISOString().slice(0, 10);
  const ended = db.prepare("SELECT id, customerId, building, endDate FROM Contract WHERE substr(endDate,1,10) >= ? AND substr(endDate,1,10) <= ? AND (status IS NULL OR UPPER(status) NOT IN ('CANCELLED'))").all(d12, today);
  if (!ended.length) return { err: 'لا عقود منتهية في آخر 12 شهرًا — يبدأ الاحتساب الآلي عند أول انتهاء' };
  let renewed = 0;
  for (const c of ended) {
    const q = db.prepare("SELECT COUNT(*) n FROM Contract WHERE (customerId = ? OR (customerId IS NULL AND building = ?)) AND substr(startDate,1,10) >= ? AND id != ? AND (status IS NULL OR UPPER(status) NOT IN ('CANCELLED'))").get(c.customerId || null, c.building || null, String(c.endDate || '').slice(0, 10), c.id);
    if (q && q.n > 0) renewed++;
  }
  return { value: round(renewed / ended.length * 100, 1), detail: 'جُدد ' + renewed + ' من ' + ended.length + ' عقد منتهي' };
}
function internalDemand(db) {
  if (!tableExists(db, 'Estimate')) return { err: 'جدول المقايسات غير موجود بعد' };
  const d90 = new Date(Date.now() - 90 * 86400000).toISOString().slice(0, 10);
  const d180 = new Date(Date.now() - 180 * 86400000).toISOString().slice(0, 10);
  const c2 = db.prepare("SELECT COUNT(*) n FROM Estimate WHERE substr(date,1,10) >= ?").get(d90).n;
  const c1 = db.prepare("SELECT COUNT(*) n FROM Estimate WHERE substr(date,1,10) >= ? AND substr(date,1,10) < ?").get(d180, d90).n;
  if (!c1) return { err: 'لا مقايسات في النافذة السابقة (90 يومًا) — يبدأ الاحتساب الآلي عند توفر فترتين' };
  return { value: round((c2 - c1) / c1 * 100, 1), detail: 'مقايسات 90 يومًا: ' + c2 + ' مقابل ' + c1 };
}
function internalWinRate(db) {
  if (!tableExists(db, 'Estimate')) return { err: 'جدول المقايسات غير موجود بعد' };
  const d12 = new Date(Date.now() - 365 * 86400000).toISOString().slice(0, 10);
  const total = db.prepare("SELECT COUNT(*) n FROM Estimate WHERE substr(date,1,10) >= ?").get(d12).n;
  if (!total) return { err: 'لا مقايسات في آخر 12 شهرًا — يبدأ الاحتساب الآلي عند أول مقايسة' };
  const WON = ['APPROVED', 'ACCEPTED', 'WON', 'CONVERTED', 'CONTRACT', 'CONFIRMED'];
  const ph = WON.map(() => '?').join(',');
  const won = db.prepare("SELECT COUNT(*) n FROM Estimate WHERE substr(date,1,10) >= ? AND UPPER(COALESCE(status,'')) IN (" + ph + ')').get.apply(db.prepare("SELECT COUNT(*) n FROM Estimate WHERE substr(date,1,10) >= ? AND UPPER(COALESCE(status,'')) IN (" + ph + ')'), [d12].concat(WON)).n;
  const score = clamp(100 - (won / total) * 100, 40, 85);
  return { value: round(score, 0), detail: 'فازت ' + won + ' من ' + total + ' مقايسة — معدل الفوز ' + Math.round(won / total * 100) + '%' };
}
function internalLawChurn(db, cats, words) {
  if (!tableExists(db, 'LawUpdate')) return { err: 'جدول تحديثات القوانين غير موجود بعد' };
  const d12 = new Date(Date.now() - 365 * 86400000).toISOString().slice(0, 10);
  const rows = db.prepare("SELECT category, title FROM LawUpdate WHERE active IS NULL OR active = 1").all();
  let n = 0;
  for (const r of rows) {
    const cat = String(r.category || '').toUpperCase();
    const txt = String(r.title || '') + ' ' + cat;
    const catHit = cats.some((c) => cat.indexOf(c) >= 0);
    const wordHit = words.some((w) => txt.indexOf(w) >= 0);
    const created = ''; // LawUpdate بلا تاريخ نشر موحد — نحسب النشطة المطابقة كليًا ثم نخفف بالوزن
    void created;
    if (catHit || wordHit) n++;
  }
  return { count: n, detail: n + ' تحديث قانوني مطابق في القاعدة' };
}

/* ================= معادلات التقدير الآلي ================= */
function ctxOf(db) {
  const brent = latestLive(db, 'BZ=F');
  const brentH = liveHistory(db, 'BZ=F', 12);
  const gold = latestLive(db, 'GC=F');
  const goldH = liveHistory(db, 'GC=F', 12);
  const copper = latestLive(db, 'HG=F');
  const copperH = liveHistory(db, 'HG=F', 12);
  const alum = latestLive(db, 'ALI=F');
  const alumH = liveHistory(db, 'ALI=F', 12);
  const steel = latestLive(db, 'STEEL.F');
  const steelH = liveHistory(db, 'STEEL.F', 12);
  const usdIdx = latestLive(db, 'DX-Y.NYB');
  const usdIdxH = liveHistory(db, 'DX-Y.NYB', 12);
  const usdEgp = latestLive(db, 'USD_EGP') || latestLive(db, 'USD/EGP');
  const usdEgpH = liveHistory(db, 'USD_EGP', 12);
  const infl = macroLatest(db, 'inflation', 'EGY');
  const gdp = macroLatest(db, 'gdp-growth', 'EGY');
  const ind = macroLatest(db, 'industry-construction', 'EGY');
  const sp = (h) => spikePct(h, 6);
  const ctx = {
    brent, gold, copper, alum, steel, usdIdx, usdEgp, infl, gdp, ind,
    brentSp: sp(brentH), goldSp: sp(goldH), copperSp: sp(copperH), alumSp: sp(alumH), steelSp: sp(steelH), usdSp: sp(usdIdxH),
    egpVol: volPct(usdEgpH),
    freightEst: null, fxctrlEst: null, importEst: null, ruleEst: null, effectEst: null,
    govVals: [],
  };
  return ctx;
}
function estimateOne(code, ctx, db) {
  const nz = (x) => safeNum(x, 0);
  const pctS = (x) => (x >= 0 ? '+' : '') + Math.round(x * 1000) / 10 + '%';
  switch (code) {
    case 'ECO_RATING': {
      const vals = ctx.govVals && ctx.govVals.length >= 2 ? ctx.govVals : [riskLatest(db, 'POL_STAB'), riskLatest(db, 'POL_EFFECT'), riskLatest(db, 'POL_RULE'), riskLatest(db, 'POL_CORR')].filter((x) => x && fin(x.value)).map((x) => x.value);
      if (vals.length < 2) return { err: 'بانتظار درجات الحكم العالمية الآلية (WGI) لأول دورتين' };
      const avg = vals.reduce((s, x) => s + x, 0) / vals.length;
      return { value: round(clamp(10 + 9 * (1 - avg / 100), 1, 22), 0), detail: 'من متوسط درجات WGI ' + Math.round(avg) + '/100' };
    }
    case 'ECO_PMI': {
      const g = ctx.gdp || (latestLive(db, 'EGY_GDP') ? { value: latestLive(db, 'EGY_GDP').value } : null);
      const ii = ctx.ind;
      if (!g && !ii) return { err: 'بانتظار سلاسل الماكرو (الناتج/الصناعة) — دائرة الماكرو تعمل' };
      const v = 50 + 3.5 * safeNum(g && g.value, 4) + 1.5 * (safeNum(ii && ii.value, 4) - 3);
      return { value: round(clamp(v, 30, 70), 1), detail: 'من نمو الناتج ' + round(safeNum(g && g.value, 0), 1) + '% والصناعة ' + round(safeNum(ii && ii.value, 0), 1) + '%' };
    }
    case 'ECO_FREIGHT': {
      if (!ctx.brent && !ctx.usdIdx && !ctx.copper) return { err: 'بانتظار محددات حية (برنت/مؤشر الدولار/النحاس) — يبدأ التمهيد الآلي في الدورة التالية' };
      const v = 2500 + (safeNum(ctx.brent && ctx.brent.value, 70) - 70) * 55 + (safeNum(ctx.usdIdx && ctx.usdIdx.value, 100) - 100) * 60 + (safeNum(ctx.copper && ctx.copper.value, 4) - 4) * 80;
      const val = round(clamp(v, 1500, 12000), 0);
      ctx.freightEst = { value: val, date: new Date().toISOString() };
      return { value: val, detail: 'برنت ' + round(safeNum(ctx.brent && ctx.brent.value, 70), 0) + '$ ومؤشر الدولار ' + round(safeNum(ctx.usdIdx && ctx.usdIdx.value, 100), 1) };
    }
    case 'ECO_ELECTRICITY': {
      const inf = ctx.infl || (latestLive(db, 'EGY_INFL') ? { value: latestLive(db, 'EGY_INFL').value } : null);
      if (!inf) return { err: 'بانتظار سلسلة التضخم من دائرة الماكرو أو التعبئة الحية' };
      return { value: round(clamp(inf.value + 2.5, 3, 45), 1), detail: 'التضخم العام ' + round(inf.value, 1) + '% + 2.5' };
    }
    case 'ECO_FX_SPREAD': return { value: 0, detail: 'افتراضي 0 — حدّثه يدويًا عند وجود سوق موازٍ فعلي' };
    case 'GEO_GPR': {
      if (ctx.goldSp === null && ctx.brentSp === null) return { err: 'بانتظار تاريخ الذهب والبرنت المخزن' };
      const v = 85 + 35 * Math.max(0, nz(ctx.goldSp)) * 10 + 22 * Math.max(0, nz(ctx.brentSp)) * 10;
      return { value: round(clamp(v, 60, 220), 0), detail: 'دفعة الذهب ' + round((nz(ctx.goldSp)) * 100, 1) + '% وبرنت ' + round((nz(ctx.brentSp)) * 100, 1) + '%' };
    }
    case 'GEO_REDSEA': {
      if (ctx.brentSp === null) return { err: 'بانتظار تاريخ البرنت المخزن' };
      const fr = ctx.freightEst ? ctx.freightEst.value / 4000 : 0.5;
      const v = 25 + 55 * Math.max(0, nz(ctx.brentSp)) * 10 + 10 * fr;
      return { value: round(clamp(v, 10, 95), 0), detail: 'دفعة برنت ' + round((nz(ctx.brentSp)) * 100, 1) + '% فوق متوسط 6 أشهر' };
    }
    case 'GEO_REGION': {
      if (ctx.brentSp === null && ctx.goldSp === null) return { err: 'بانتظار تاريخ البرنت والذهب المخزن' };
      const v = 30 + 40 * Math.max(0, nz(ctx.brentSp)) * 10 + 15 * Math.max(0, nz(ctx.goldSp)) * 10;
      return { value: round(clamp(v, 10, 95), 0), detail: 'برنت ' + pctS(nz(ctx.brentSp)) + ' / ذهب ' + pctS(nz(ctx.goldSp)) + ' فوق متوسط 6 أشهر' };
    }
    case 'GEO_TRADEWAR': {
      if (ctx.usdSp === null && ctx.steelSp === null) return { err: 'بانتظار تاريخ مؤشر الدولار والصلب المخزن' };
      const v = 35 + 30 * Math.max(0, nz(ctx.usdSp)) * 10 + 12 * Math.max(0, nz(ctx.steelSp)) * 10 + 12 * Math.max(0, nz(ctx.alumSp)) * 10;
      return { value: round(clamp(v, 10, 95), 0), detail: 'دولار +' + round((nz(ctx.usdSp)) * 100, 0) + '% / صلب +' + round((nz(ctx.steelSp)) * 100, 0) + '%' };
    }
    case 'GEO_SANCTION': {
      if (ctx.copperSp === null && ctx.alumSp === null) return { err: 'بانتظار تاريخ النحاس والألمنيوم المخزن' };
      const v = 22 + 28 * Math.max(0, nz(ctx.copperSp)) * 10 + 25 * Math.max(0, nz(ctx.alumSp)) * 10;
      return { value: round(clamp(v, 10, 90), 0), detail: 'نحاس ' + pctS(nz(ctx.copperSp)) + ' / ألمنيوم ' + pctS(nz(ctx.alumSp)) + ' (معادن خاضعة لقيود)' };
    }
    case 'GEO_SUPPLY': {
      if (ctx.copperSp === null && ctx.steelSp === null) return { err: 'بانتظار تاريخ النحاس والصلب المخزن' };
      const v = (Math.max(0, nz(ctx.copperSp)) + Math.max(0, nz(ctx.steelSp)) + Math.max(0, nz(ctx.brentSp))) / 3 * 2.2;
      return { value: round(clamp(v, 0, 3), 2), detail: 'متوسط دفعات المعادن والطاقة' };
    }
    case 'GEO_ENERGY': {
      const v = 40 + (safeNum(ctx.brent && ctx.brent.value, 70) - 70) * 1.1;
      return { value: round(clamp(v, 10, 95), 0), detail: 'برنت ' + round(safeNum(ctx.brent && ctx.brent.value, 70), 1) + ' دولار' };
    }
    case 'GEO_CYBER': {
      const v = 45 + 15 * Math.max(0, nz(ctx.goldSp)) * 10;
      return { value: round(clamp(v, 30, 75), 0), detail: 'أساس 45 + تعديل النفور من المخاطرة' };
    }
    case 'GEO_FXWARS': {
      if (ctx.usdSp === null && ctx.egpVol === null) return { err: 'بانتظار تاريخ مؤشر الدولار/الصرف المخزن' };
      const v = 35 + 35 * Math.max(0, nz(ctx.usdSp)) * 10 + 20 * clamp((nz(ctx.egpVol) * 100) / 5, 0, 1);
      return { value: round(clamp(v, 10, 95), 0), detail: 'دولار +' + round((nz(ctx.usdSp)) * 100, 0) + '% / تقلب الجنيه ' + round((nz(ctx.egpVol)) * 100, 1) + '%' };
    }
    case 'GEO_CHINA': {
      if (ctx.alumSp === null && ctx.copperSp === null) return { err: 'بانتظار تاريخ الألمنيوم والنحاس المخزن' };
      const v = 30 + 20 * Math.max(0, nz(ctx.alumSp)) * 10 + 20 * Math.max(0, nz(ctx.copperSp)) * 10 + 15 * Math.max(0, nz(ctx.brentSp)) * 10;
      return { value: round(clamp(v, 10, 90), 0), detail: 'ألمنيوم +نحاس +شحن: دفعات سلاسل الإمداد الآسيوية' };
    }
    case 'GEO_INSURANCE': {
      const fr = ctx.freightEst ? ctx.freightEst.value : (ctx.brent ? 2500 + (ctx.brent.value - 70) * 55 : 2500);
      const v = 20 + (fr / 3000) * 45;
      return { value: round(clamp(v, 10, 95), 0), detail: 'تقدير الشحن ' + Math.round(fr).toLocaleString('en-US') + '$' };
    }
    case 'POL_ELECT': {
      const EVENTS = [ // الدورات المستقبلية المعلنة — قابلة للتعديل اليدوي عبر إدخال قيمة يدوية
        { n: 'رئاسية 2028', y: 2028, m: 12 },
        { n: 'برلمانية 2030', y: 2030, m: 11 }, { n: 'رئاسية 2033', y: 2033, m: 12 },
      ];
      const now = new Date();
      let best = null;
      for (const ev of EVENTS) {
        const d = new Date(Date.UTC(ev.y, ev.m - 1, 1));
        const months = (d.getUTCFullYear() - now.getUTCFullYear()) * 12 + (d.getUTCMonth() - now.getUTCMonth());
        if (months >= 0 && (best === null || months < best.months)) best = { n: ev.n, months };
      }
      if (!best) return { value: 30, detail: 'لا دورات مستقبلية معلنة في الجدول' };
      const v = best.months <= 1 ? 90 : clamp(90 - (best.months - 1) * 2.6, 30, 90);
      return { value: round(v, 0), detail: 'أقرب دورة قادمة: ' + best.n + ' — بعد ' + best.months + ' شهرًا' };
    }
    case 'POL_EXPRO': {
      const rl = riskLatest(db, 'POL_RULE');
      if (!rl) return { err: 'بانتظار رتبة سيادة القانون الآلية (دورة أو دورتان)' };
      ctx.ruleEst = rl.value;
      return { value: round(clamp(95 - rl.value, 15, 60), 0), detail: 'عكسي من سيادة القانون ' + Math.round(rl.value) + '/100' };
    }
    case 'POL_PERMITS': {
      const ge = riskLatest(db, 'POL_EFFECT');
      if (!ge) return { err: 'بانتظار رتبة فعالية الحكومة الآلية' };
      ctx.effectEst = ge.value;
      return { value: round(clamp(ge.value * 0.9 + 10, 20, 90), 0), detail: 'من فعالية الحكومة ' + Math.round(ge.value) + '/100' };
    }
    case 'POL_FXCTRL': {
      const res = riskLatest(db, 'ECO_RESERVES');
      if (!res) return { err: 'بانتظار قيمة الاحتياطي الآلية (دورة أو دورتان)' };
      const base = res.value >= 45 ? 32 : res.value <= 15 ? 78 : 78 - (res.value - 15) / 30 * 46;
      const v = base + 10 * Math.max(0, nz(ctx.usdSp)) * 10;
      ctx.fxctrlEst = { value: round(clamp(v, 20, 90), 0) };
      return { value: ctx.fxctrlEst.value, detail: 'احتياطي ' + round(res.value, 1) + ' مليار $ + دفعة الدولار' };
    }
    case 'SEC_IMPORT': {
      const fx = ctx.fxctrlEst ? ctx.fxctrlEst.value : null;
      if (fx === null) { const v = 55; ctx.importEst = { value: v }; return { value: v, detail: 'أساس القطاع 55% (ضوابط الصرف غير محسوبة بعد)' }; }
      const v = 55 + (fx - 35) * 0.35;
      ctx.importEst = { value: round(clamp(v, 35, 85), 0) };
      return { value: ctx.importEst.value, detail: 'أساس 55% + ضغط الضوابط ' + Math.round(fx) };
    }
    case 'SEC_CODE': {
      const last = Date.UTC(2022, 7, 1); // آخر إصدار كبير لكود المصاعد المصري — أغسطس 2022
      const months = (Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1) - last) / (30.44 * 86400000);
      const v = 30 + 50 * clamp((months - 36) / 12, 0, 1.2);
      return { value: round(clamp(v, 25, 90), 0), detail: Math.round(months) + ' شهرًا منذ إصدار 2022 — الدورة 48 شهرًا' };
    }
    case 'SEC_SKILLS': {
      const dm = riskLatest(db, 'SEC_DEMAND');
      const v = 50 + (dm && fin(dm.value) ? clamp(dm.value, 0, 25) : 0) * 0.48;
      return { value: round(clamp(v, 30, 80), 0), detail: dm ? 'من نمو الطلب الداخلي ' + round(dm.value, 0) + '%' : 'أساس 50 (نمو الطلب غير محسوب بعد)' };
    }
    case 'SEC_FXEXPO': {
      const im = ctx.importEst ? ctx.importEst.value : (riskLatest(db, 'SEC_IMPORT') || {}).value;
      if (!fin(im)) return { err: 'بانتظار تقدير نسبة الاستيراد' };
      return { value: round(clamp(im * 1.15, 25, 90), 0), detail: 'من اعتماد الاستيراد ' + Math.round(im) + '%' };
    }
    case 'SEC_STEEL': {
      const w = ctx.steel ? ctx.steel.value : null;
      const fx = ctx.usdEgp ? ctx.usdEgp.value : null;
      if (!fin(w) || !fin(fx)) return { err: 'بانتظار الصلب العالمي وسعر الصرف الحي — شغّل تعبئة المؤشرات' };
      const v = w * fx * 1.32;
      return { value: round(v, 0), detail: 'عالمي ' + Math.round(w) + '$ × صرف ' + round(fx, 2) + ' × 1.32' };
    }
    case 'SEC_AUTOMATION': {
      const otisH = liveHistory(db, 'OTIS', 8); const koneH = liveHistory(db, 'KONE.HE', 8);
      const s1 = spikePct(otisH, 6), s2 = spikePct(koneH, 6);
      if (s1 === null && s2 === null) return { err: 'بانتظار تاريخ أسهم أوتس/كونه المخزن' };
      const v = 3.5 + 25 * (Math.max(0, nz(s1)) + Math.max(0, nz(s2)));
      return { value: round(clamp(v, 1, 10), 1), detail: 'زخم أوتس/كونه فوق متوسط 6 أشهر' };
    }
    default: return { err: 'لا معادلة تقدير لهذا الكود' };
  }
}

/* ================= جلب البنك الدولي =================
   wbLatest يجلب السلسلة الكاملة (per_page=300) ثم يلتقط أحدث قيمة غير فارغة —
   أدق من mrnev الذي يفشل مع السلاسل القديمة/الأرشيفية. سلسلة بدائل wb[] تُجرَّب بالترتيب. */
const WB_OK = /^https:\/\/api\.worldbank\.org\//;
async function wbSeriesOf(wbCode, src3) {
  const url = 'https://api.worldbank.org/v2/country/EGY/indicator/' + encodeURIComponent(wbCode) + '?format=json&per_page=300&date=2000:2026' + (src3 ? '&source=3' : '');
  const j = await jget(url, 25000);
  const arr = Array.isArray(j) && Array.isArray(j[1]) ? j[1] : [];
  const out = [];
  for (const r of arr) { if (r && r.value !== null && r.value !== undefined && r.date) out.push({ year: parseInt(r.date, 10), value: Number(r.value) }); }
  out.sort((a, b) => a.year - b.year);
  return out;
}
async function wbLatestMulti(def) {
  const codes = Array.isArray(def.wb) ? def.wb : [def.wb];
  const errs = [];
  for (const c of codes) {
    try {
      const rows = await wbSeriesOf(c, def.src3);
      const last = rows.length ? rows[rows.length - 1] : null;
      if (!last) throw new Error('لا قيمة غير فارغة');
      return { value: last.value, date: String(last.year), wb: c, rows };
    } catch (e) { errs.push(c + ': ' + String(e.message || e).slice(0, 60)); }
  }
  throw new Error('كل رموز البنك الدولي فشلت — ' + errs.join(' | '));
}
async function wbSeries(wbCode, src3) { return wbSeriesOf(wbCode, src3); }

/* ================= ضمان الكتالوج والكتابة ================= */
function ensureCatalog(db, only) {
  let added = 0;
  for (const d of AUTO_CATALOG) {
    if (only && d.code !== only) continue;
    const ex = db.prepare('SELECT id, active FROM RiskIndicator WHERE code = ?').get(d.code);
    if (ex) continue;
    db.prepare("INSERT INTO RiskIndicator (id, code, nameAr, category, subCategory, unit, direction, weight, greenMax, yellowMax, onlineSymbol, sourceNote, impactNote, active, createdAt) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)")
      .run('RI-AUTO-' + d.code, d.code, d.nameAr, d.cat, d.sub, d.unit, d.dir, d.w, d.g, d.y, '', d.note, 'v130: يُحسب آليًا — ' + d.note, 1, new Date().toISOString());
    added++;
  }
  return added;
}
function writeValue(db, def, value, note, whenIso) {
  const ind = db.prepare('SELECT id FROM RiskIndicator WHERE code = ?').get(def.code);
  if (!ind) throw new Error('المؤشر غير موجود في الكتالوج: ' + def.code);
  const day = String(whenIso).slice(0, 10);
  const notePrefix = note.slice(0, 11);
  const ex = db.prepare("SELECT id FROM RiskIndicatorValue WHERE indicatorId = ? AND substr(date,1,10) = ? AND source = 'AUTO' AND note LIKE ?").get(ind.id, day, notePrefix + '%');
  if (ex) {
    db.prepare('UPDATE RiskIndicatorValue SET value = ?, note = ?, createdAt = ? WHERE id = ?').run(value, note.slice(0, 160), new Date().toISOString(), ex.id);
    return { id: ex.id, updated: true };
  }
  const id = 'RIV-A-' + def.code + '-' + Date.now().toString(36) + Math.floor(Math.random() * 1296).toString(36);
  db.prepare('INSERT INTO RiskIndicatorValue (id, indicatorId, date, value, note, source, createdAt) VALUES (?,?,?,?,?,?,?)')
    .run(id, ind.id, whenIso, value, note.slice(0, 160), 'AUTO', new Date().toISOString());
  return { id, updated: false };
}
function latestManual(db, indId) {
  const r = db.prepare("SELECT date FROM RiskIndicatorValue WHERE indicatorId = ? AND (source IS NULL OR source = '' OR source != 'AUTO') ORDER BY date DESC LIMIT 1").get(indId);
  return r ? String(r.date).slice(0, 10) : null;
}
function reactivate(db, code) {
  const r = db.prepare('UPDATE RiskIndicator SET active = 1 WHERE code = ? AND active = 0').run(code);
  return r.changes > 0;
}

/* ================= الدورة الرئيسية ================= */
function heldByManual(db, def, holdDays) {
  const ind = db.prepare('SELECT id FROM RiskIndicator WHERE code = ?').get(def.code);
  if (!ind) return false;
  const m = latestManual(db, ind.id);
  if (!m) return false;
  const ageDays = (Date.now() - new Date(m + 'T00:00:00Z').getTime()) / 86400000;
  return ageDays <= holdDays;
}
async function resolveOne(db, def, ctx, opts) {
  if (def.method === 'WB') {
    const w = await wbLatestMulti(def);
    let v = w.value;
    if (def.scale) v = v * def.scale;
    if (def.pct && v <= 1) v = v * 100;
    if (def.deficit) v = -v;
    return { value: round(v, 4), detail: 'البنك الدولي ' + w.date + ' — ' + w.wb, method: 'WB' };
  }
  if (def.method === 'INTERNAL') {
    let r = null;
    if (def.code === 'ECO_CUST_LATE') r = internalCustLate(db);
    else if (def.code === 'SEC_RENEWAL') r = internalRenewal(db);
    else if (def.code === 'SEC_DEMAND') r = internalDemand(db);
    else if (def.code === 'SEC_COMP') r = internalWinRate(db);
    else if (def.code === 'POL_TAXCHURN') r = internalLawChurn(db, ['VAT', 'TAX', 'CUSTOMS'], ['ضريبة', 'ضرائب', 'جمرك']);
    else if (def.code === 'POL_LABORCHURN') r = internalLawChurn(db, ['MINIMUM_WAGE', 'LABOR', 'INSURANCE'], ['عمل', 'تأمينات', 'أجور']);
    if (!r) return { err: 'لا حساب داخلي معرف' };
    if (r.err) return { err: r.err, method: 'INTERNAL' };
    const base = r.value !== undefined ? r.value : clamp(30 + (r.count || 0) * 7, 25, 90);
    return { value: round(base, 2), detail: r.detail || '', method: 'INTERNAL' };
  }
  const est = estimateOne(def.code, ctx, db);
  if (est.err) return { err: est.err, method: 'EST' };
  return { value: round(est.value, 4), detail: est.detail || '', method: 'EST' };
}
async function runCycle(dbPath, args) {
  const force = !!(args && args.force);
  const withHistory = !!(args && args.withHistory);
  const only = args && Array.isArray(args.codes) ? args.codes : null;
  const db = openDb(dbPath, false);
  const holdDays = Number(getSetting(db, 'riskAutoHoldDays', '30')) || 30;
  // v131: لا مؤشر يدوي فقط أبدًا — ترحيل: مسح كل مفاتيح الإيقاف القديمة (v130) من القاعدة
  const clearedLegacy = [];
  for (const d0 of AUTO_CATALOG) {
    if (getSetting(db, 'riskAutoOff:' + d0.code, '0') === '1') { setSetting(db, 'riskAutoOff:' + d0.code, '0'); clearedLegacy.push(d0.code); }
  }
  if (getSetting(db, 'riskAutoGlobal', '1') === '0') { setSetting(db, 'riskAutoGlobal', '1'); clearedLegacy.push('GLOBAL'); }
  ensureCatalog(db, null);
  const ctx = ctxOf(db);
  const items = [];
  let okCount = 0, held = 0, fbCount = 0;
  // ترتيب الحل: WB أولًا (يشمل درجات الحكم WGI) ثم INTERNAL ثم EST — وداخل كل مستوى التبعيات الأعمق أولًا (v131)
  const order = { WB: 0, INTERNAL: 1, EST: 2 };
  const defs = AUTO_CATALOG.filter((d) => !only || only.includes(d.code)).slice().sort((a, b) => (order[a.method] - order[b.method]) || (depDepth(b.code) - depDepth(a.code)));
  const needEst = defs.some((d) => d.method === 'EST');
  if (needEst) await ensureProxies(db, ctx);
  await ensureMacro(db, ctx);
  for (const def of defs) {
    const item = { code: def.code, name: def.nameAr, cat: def.cat, method: def.method, unit: def.unit, ok: false, deps: depsOf(def.code) };
    if (!force && heldByManual(db, def, holdDays)) { item.status = 'manual-hold'; item.message = 'قيمة يدوية حديثة محترمة (ضمن ' + holdDays + ' يومًا) — ثم تستأنف الآلية'; items.push(item); held++; continue; }
    try {
      let r = await resolveOne(db, def, ctx, {});
      if (r.err) {
        // v131: سلسلة الاحتياط المضمونة — لا يبقى أي مؤشر بلا قيمة أبدًا:
        // 1) آخر قيمة آلية مخزنة (استمرار آخر معلومة) 2) القيمة الاحتياطية المعلنة لكل مؤشر
        const ind0 = db.prepare('SELECT id FROM RiskIndicator WHERE code = ?').get(def.code);
        const lastAuto = ind0 ? db.prepare("SELECT value FROM RiskIndicatorValue WHERE indicatorId = ? AND source = 'AUTO' ORDER BY date DESC LIMIT 1").get(ind0.id) : null;
        const fbDef = Number(FALLBACKS[def.code]);
        if (lastAuto && fin(Number(lastAuto.value))) {
          r = { value: Number(lastAuto.value), detail: 'احتياطي — استمرار آخر قيمة آلية مخزنة (' + r.err.slice(0, 80) + ')', method: 'FALLBACK-CONTINUE' };
        } else if (Number.isFinite(fbDef)) {
          r = { value: fbDef, detail: 'احتياطي أساسي معلن (' + r.err.slice(0, 80) + ')', method: 'FALLBACK-BASELINE' };
        } else { item.status = 'no-data'; item.message = r.err; items.push(item); continue; }
        item.fallback = true; fbCount++;
      }
      if (def.src3 && fin(r.value)) ctx.govVals.push(r.value); // ذاكرة داخل الدورة لتقديرات التصنيف والملكية
      if (def.code === 'ECO_CORE_INFL' && fin(r.value) && !ctx.infl) ctx.infl = { value: r.value, year: null }; // يغذي الكهرباء/PMI فورًا
      if (def.code === 'ECO_FREIGHT' && fin(r.value) && !ctx.freightEst) ctx.freightEst = { value: r.value, date: new Date().toISOString() }; // v131: يغذي البحر الأحمر والتأمين البحري فورًا عند الاحتياط
      if (def.code === 'POL_FXCTRL' && fin(r.value) && !ctx.fxctrlEst) ctx.fxctrlEst = { value: r.value }; // v131: يغذي SEC_IMPORT فورًا عند الاحتياط
      const w = writeValue(db, def, r.value, 'AUTO:' + r.method + ':' + (r.detail || ''), new Date().toISOString());
      item.ok = true; item.value = r.value; item.detail = r.detail; item.source = r.method; item.wrote = w.updated ? 'updated' : 'inserted';
      const react = getSetting(db, 'riskAutoReactivate', '1') !== '0';
      item.reactivated = react ? reactivate(db, def.code) : false;
      okCount++;
      await sleep(150); // مهلة لطيفة بين أي عمليتي شبكة/كتابة
    } catch (e) {
      item.status = 'error'; item.message = String(e.message || e).slice(0, 160);
    }
    items.push(item);
  }
  let hist = null;
  if (withHistory) hist = await importHistory(db, only, args && args.force);
  const summary = { at: new Date().toISOString(), holdDays, ok: okCount, held, fallbacks: fbCount, skipped: 0, total: items.length, items };
  if (clearedLegacy.length) summary.legacyManualOnlyCleared = clearedLegacy;
  db.exec('BEGIN');
  try {
    setSetting(db, 'riskAutoLastCycle', JSON.stringify({ at: summary.at, ok: okCount, held, fallbacks: fbCount, total: items.length }));
    for (const it of items) {
      if (it.ok || it.status) setSetting(db, 'riskAutoLast:' + it.code, JSON.stringify({ at: summary.at, ok: it.ok, status: it.status || (it.ok ? 'ok' : 'error'), value: it.value === undefined ? null : it.value, detail: it.detail || it.message || '', method: it.method || '', fallback: !!it.fallback }));
    }
    db.exec('COMMIT');
  } catch (e) { try { db.exec('ROLLBACK'); } catch (e2) {} throw e; }
  db.close();
  writeStateFile(dbPath, summary);
  if (hist) summary.history = hist;
  return summary;
}
async function runOne(dbPath, args) {
  const code = String((args && args.code) || '').toUpperCase();
  const def = AUTO_BY_CODE[code];
  if (!def) throw new Error('المؤشر غير معروف للأتمتة: ' + code);
  const r = await runCycle(dbPath, { force: !!(args && args.force), codes: [code] });
  return { at: r.at, items: r.items.filter((x) => x.code === code) };
}
async function importHistory(db, only, force) {
  const targets = AUTO_CATALOG.filter((d) => d.method === 'WB' && (!only || only.includes(d.code)));
  let series = 0, points = 0;
  const details = [];
  for (const def of targets) {
    const ind = db.prepare('SELECT id FROM RiskIndicator WHERE code = ?').get(def.code);
    if (!ind) continue;
    const ex = db.prepare("SELECT COUNT(*) n FROM RiskIndicatorValue WHERE indicatorId = ? AND source = 'AUTO' AND note LIKE 'AUTO:HISTORY:%'").get(ind.id).n;
    if (ex > 0 && !force) { details.push({ code: def.code, skipped: 'مستورد مسبقًا (' + ex + ' نقطة)' }); continue; }
    try {
      const rows = await wbSeries(def.wb, def.src3);
      const nowIso = new Date().toISOString();
      db.exec('BEGIN');
      for (const r of rows) {
        let v = r.value;
        if (def.pct && v <= 1) v = v * 100;
        if (def.deficit) v = -v;
        const when = r.year + '-12-31T00:00:00.000Z';
        const exd = db.prepare("SELECT id FROM RiskIndicatorValue WHERE indicatorId = ? AND substr(date,1,4) = ? AND source = 'AUTO' AND note LIKE 'AUTO:HISTORY:%'").get(ind.id, String(r.year));
        if (exd) db.prepare('UPDATE RiskIndicatorValue SET value = ? WHERE id = ?').run(round(v, 4), exd.id);
        else db.prepare('INSERT INTO RiskIndicatorValue (id, indicatorId, date, value, note, source, createdAt) VALUES (?,?,?,?,?,?,?)')
          .run('RIV-H-' + def.code + '-' + r.year, ind.id, when, round(v, 4), 'AUTO:HISTORY:WB:' + def.wb + ':' + r.year, 'AUTO', nowIso);
        points++;
      }
      db.exec('COMMIT');
      series++; details.push({ code: def.code, points: rows.length });
      await sleep(350);
    } catch (e) {
      try { db.exec('ROLLBACK'); } catch (e2) {}
      details.push({ code: def.code, error: String(e.message || e).slice(0, 120) });
    }
  }
  return { series, points, details };
}
async function runHistory(dbPath, args) {
  const only = args && args.code ? [String(args.code).toUpperCase()] : null;
  const db = openDb(dbPath, false);
  ensureCatalog(db, null);
  const r = await importHistory(db, only, !!(args && args.force));
  db.close();
  return r;
}
function readToggles(db) {
  // v131: لا يوجد وضع «يدوي فقط» بعد الآن — الدالة تُبقى للتوافق وتعيد دائمًا false
  const out = {};
  for (const def of AUTO_CATALOG) out[def.code] = false;
  return out;
}
function runToggle(dbPath, args) {
  const db = openDb(dbPath, false);
  ensureCatalog(db, null);
  // v131: الأتمتة إجبارية لكل المؤشرات — لا إيقاف كلي ولا إيقاف لمؤشر أبدًا.
  // التبديل الوحيد المتاح: مدة احترام القيمة اليدوية (holdDays). أي طلب إيقاف قديم يُتجاهل
  // ويُمسح مع ملاحظة صريحة — فاليدوي = قيمة مؤقتة تُحترم خلال المدة ثم تستأنف الآلية.
  if (args && args.holdDays !== undefined) { const hd = clamp(Math.round(Number(args.holdDays) || 30), 0, 365); setSetting(db, 'riskAutoHoldDays', String(hd)); }
  const clearedLegacy = [];
  for (const def of AUTO_CATALOG) { if (getSetting(db, 'riskAutoOff:' + def.code, '0') === '1') { setSetting(db, 'riskAutoOff:' + def.code, '0'); clearedLegacy.push(def.code); } }
  if (getSetting(db, 'riskAutoGlobal', '1') === '0') { setSetting(db, 'riskAutoGlobal', '1'); clearedLegacy.push('GLOBAL'); }
  const st = { at: new Date().toISOString(), global: true, holdDays: Number(getSetting(db, 'riskAutoHoldDays', '30')) || 30, manualOnly: readToggles(db), clearedLegacyManualOnly: clearedLegacy, note: 'الأتمتة إجبارية لكل المؤشرات (v131) — لا مؤشر يدوي فقط أبدًا؛ اليدوي قيمة تُحترم خلال مدة الاحترام فقط' };
  db.close();
  writeStateFile(dbPath, st);
  return st;
}
function runStatus(dbPath) {
  const db = openDb(dbPath, true);
  ensureCatalog(db, null);
  const items = [];
  for (const def of AUTO_CATALOG) {
    const ind = db.prepare('SELECT id, active FROM RiskIndicator WHERE code = ?').get(def.code);
    let lastAuto = null, lastManual = null, values = 0;
    if (ind) {
      const a = db.prepare("SELECT value, date, note FROM RiskIndicatorValue WHERE indicatorId = ? AND source = 'AUTO' ORDER BY date DESC LIMIT 1").get(ind.id);
      if (a) lastAuto = { value: Number(a.value), date: String(a.date).slice(0, 16).replace('T', ' '), note: String(a.note || '') };
      const m = latestManual(db, ind.id);
      if (m) lastManual = m;
      values = db.prepare('SELECT COUNT(*) n FROM RiskIndicatorValue WHERE indicatorId = ?').get(ind.id).n;
    }
    let last = null;
    try { const s = getSetting(db, 'riskAutoLast:' + def.code, ''); if (s) last = JSON.parse(s); } catch (e) {}
    // v131: حالة التبعيات — هل المؤشرات التي يعتمد عليها لها قيم مخزنة؟
    const deps = depsOf(def.code);
    const depState = deps.map((c) => {
      const di = db.prepare('SELECT id FROM RiskIndicator WHERE code = ?').get(c);
      const v = di ? db.prepare('SELECT COUNT(*) n FROM RiskIndicatorValue WHERE indicatorId = ? AND value IS NOT NULL').get(di.id).n : 0;
      return { code: c, hasValue: v > 0 };
    });
    items.push({ code: def.code, name: def.nameAr, cat: def.cat, sub: def.sub, unit: def.unit, method: def.method, active: ind ? !!ind.active : false, values, lastAuto, lastManual, last: last || null, manualOnly: false, fallback: !!(last && last.fallback), deps, depState });
  }
  const st = { ok: true, action: 'status', at: new Date().toISOString(), global: true, holdDays: Number(getSetting(db, 'riskAutoHoldDays', '30')) || 30, autoEnforced: true, items, at2: null };
  let lastCycle = null;
  try { const s = getSetting(db, 'riskAutoLastCycle', ''); if (s) lastCycle = JSON.parse(s); } catch (e) {}
  st.lastCycle = lastCycle;
  db.close();
  return st;
}
function writeStateFile(dbPath, summary) {
  try {
    const logsDir = path.join(path.dirname(path.dirname(dbPath)), 'logs');
    try { fs.mkdirSync(logsDir, { recursive: true }); } catch (e) {}
    fs.writeFileSync(path.join(logsDir, 'indicators-auto-state.json'), JSON.stringify(summary, null, 1));
  } catch (e) { /* أفضل جهد — الملف اختياري */ }
}

/* ================= التشغيل من سطر الأوامر ================= */
(async () => {
  const argv = process.argv.slice(2);
  const dbPath = argv[0];
  const action = argv[1] || 'status';
  let args = {};
  try { args = argv[2] ? JSON.parse(argv[2]) : {}; } catch (e) { console.error('JSON الوسائط غير صالح: ' + e.message); process.exit(2); }
  if (!dbPath) { console.error('مسار القاعدة مفقود'); process.exit(2); }
  try {
    let out;
    if (action === 'cycle') out = await runCycle(dbPath, args);
    else if (action === 'one') out = await runOne(dbPath, args);
    else if (action === 'history') out = await runHistory(dbPath, args);
    else if (action === 'toggle') out = runToggle(dbPath, args);
    else if (action === 'status') out = runStatus(dbPath);
    else throw new Error('إجراء غير معروف: ' + action + ' — المتاح: cycle/one/history/toggle/status');
    out.ok = out.ok !== false;
    out.action = out.action || action;
    process.stdout.write(JSON.stringify(out));
  } catch (e) {
    process.stdout.write(JSON.stringify({ ok: false, action, reason: String(e.message || e).slice(0, 200) }));
    process.exit(1);
  }
})();
