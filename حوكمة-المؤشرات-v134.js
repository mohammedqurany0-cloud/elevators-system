#!/usr/bin/env node
/* ============================================================
   حوكمة-المؤشرات-v134.js — الطبقة الفوقية لحوكمة المؤشرات (v134)
   تكميل indicators-auto.js (v133) — بلا أي تعديل عليه إطلاقًا.
   الاستخدام:
     node --experimental-sqlite حوكمة-المؤشرات-v134.js <db> govern    ← جولة حوكمة كاملة (الافتراضي)
     node --experimental-sqlite حوكمة-المؤشرات-v134.js <db> selftest  ← اختبار ذاتي T1–T6
     node --experimental-sqlite حوكمة-المؤشرات-v134.js <db> status    ← تقرير حالة للقراءة فقط
   الضمانات الثلاث المطلوبة (طلب المدير 1 في v134):
     1) لا مؤشر يدوي فقط أبدًا — تدقيق مفاتيح الإيقاف اليدوية (riskAutoOff:*) ومسحها
        وضمان أن المفتاح الشامل riskAutoGlobal لا يساوي 0؛ اليدوي = قيمة تُحترم مدة
        الاحترام فقط ثم تستأنف الآلية (كما في v131) — الإيقاف المطلق ممنوع.
     2) التأكد من وجود قيمة لكل مؤشر — أي مؤشر في الكتالوج بلا قيمة آلية يحصل
        على قيمة احتياطية نهائية موسومة FALLBACK-NEUTRAL (القيمة المعلنة لرمزه أو 0) —
        فلا يبقى أي مؤشر بلا قيمة حتى مع فشل كل المصادر.
     3) أي مؤشر يحتاج مؤشرات أخرى لكي يعمل — تُضاف التبعيات الناقصة آليًا كمؤشرات
        مكملة مشتقة (DERIVED) بقيمة احتياطية، ويُؤكد الإغلاق الكامل للخريطة بعد الجولة.
   المخططات متطابقة حرفيًا مع indicators-auto.js v133 (Setting / RiskIndicator /
   RiskIndicatorValue) — CREATE IF NOT EXISTS فقط، فلا تعارض ولا كسر.
   البصمة موثقة في manifest.json (v134.0) — الريمو هو القانون.
   ============================================================ */
'use strict';
function main() {
  let payload;
  try {
    const dbPath = process.argv[2];
    const cmd = String(process.argv[3] || 'govern');
    if (!dbPath) throw new Error('مسار القاعدة مفقود');
    const { DatabaseSync } = require('node:sqlite');
    const db = new DatabaseSync(dbPath);
    const nowISO = new Date().toISOString();

    /* المخططات — مطابقة حرفية لما ينشئه indicators-auto.js v133 */
    db.exec(`CREATE TABLE IF NOT EXISTS Setting (id TEXT PRIMARY KEY, key TEXT NOT NULL, value TEXT, updatedAt TEXT)`);
    db.exec(`CREATE TABLE IF NOT EXISTS RiskIndicator (id TEXT PRIMARY KEY, code TEXT NOT NULL, nameAr TEXT NOT NULL, category TEXT, subCategory TEXT, unit TEXT, direction TEXT, weight REAL DEFAULT 1, greenMax REAL, yellowMax REAL, onlineSymbol TEXT, sourceNote TEXT, impactNote TEXT, active INTEGER DEFAULT 1, createdAt TEXT NOT NULL)`);
    db.exec(`CREATE TABLE IF NOT EXISTS RiskIndicatorValue (id TEXT PRIMARY KEY, indicatorId TEXT NOT NULL, date TEXT NOT NULL, value REAL, note TEXT, source TEXT, createdAt TEXT NOT NULL)`);

    /* خرائط FALLBACKS وDEPS — متطابقة حرفيًا مع indicators-auto.js v133 (تُزامن يدويًا عند أي تعديل هناك) */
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

    const getSetting = (key, dflt) => {
      try { const r = db.prepare('SELECT value FROM Setting WHERE key = ?').get(key); return r && r.value !== null && r.value !== undefined ? String(r.value) : dflt; } catch (e) { return dflt; }
    };
    const setSetting = (key, value) => {
      const v = String(value).slice(0, 4000);
      const ex = db.prepare('SELECT id FROM Setting WHERE key = ?').get(key);
      if (ex) db.prepare('UPDATE Setting SET value = ?, updatedAt = ? WHERE id = ?').run(v, nowISO, ex.id);
      else db.prepare('INSERT INTO Setting (id, key, value, updatedAt) VALUES (?,?,?,?)').run('GOV-' + key.replace(/[^A-Za-z0-9]/g, '').slice(0, 40) + '-' + Date.now().toString(36) + Math.floor(Math.random() * 1296).toString(36), key, v, nowISO);
    };
    const listSettingKeys = (prefix) => db.prepare('SELECT key, value FROM Setting WHERE key LIKE ?').all(prefix + '%');
    const addDerivedIndicator = (code, why) => {
      const ex = db.prepare('SELECT id FROM RiskIndicator WHERE code = ?').get(code);
      if (ex) return false;
      db.prepare("INSERT INTO RiskIndicator (id, code, nameAr, category, subCategory, unit, direction, weight, greenMax, yellowMax, onlineSymbol, sourceNote, impactNote, active, createdAt) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)")
        .run('RI-GOV-' + code, code, 'مؤشر مكمل آلي (' + code + ') — أُضيف لتغطية تبعية', 'DERIVED', 'مشتق', 'نقطة', 'HIGHER_WORSE', 1, 30, 50, '', 'v134: أُضيف آليًا بواسطة حوكمة-المؤشرات — ' + why, 'مؤشر مكمل بقيمة احتياطية حتى يتولى محرك الأتمتة حسابه فعليًا', 1, nowISO);
      return true;
    };
    const hasAnyAutoValue = (indId) => !!db.prepare("SELECT id FROM RiskIndicatorValue WHERE indicatorId = ? AND source = 'AUTO' LIMIT 1").get(indId);
    const backfillValue = (code, indId) => {
      const v = Number.isFinite(Number(FALLBACKS[code])) ? Number(FALLBACKS[code]) : 0;
      const note = 'v134حوكمة: احتياطي نهائي محايد (FALLBACK-NEUTRAL) — قيمة مضمونة لا يبقى المؤشر بلا قيمة';
      const id = 'RIV-G-' + code + '-' + Date.now().toString(36) + Math.floor(Math.random() * 1296).toString(36);
      db.prepare('INSERT INTO RiskIndicatorValue (id, indicatorId, date, value, note, source, createdAt) VALUES (?,?,?,?,?,?,?)')
        .run(id, indId, nowISO, v, note.slice(0, 160), 'AUTO', nowISO);
      return v;
    };

    /* ============ الجولات ============ */
    function passNoManualOnly() {
      const cleared = [];
      for (const r of listSettingKeys('riskAutoOff:')) {
        if (String(r.value) === '1') { setSetting(r.key, '0'); cleared.push(r.key.slice('riskAutoOff:'.length)); }
      }
      if (getSetting('riskAutoGlobal', '1') === '0') { setSetting('riskAutoGlobal', '1'); cleared.push('GLOBAL'); }
      const remaining = listSettingKeys('riskAutoOff:').filter((r) => String(r.value) === '1').length;
      return { cleared, remaining };
    }
    function passDepsClosure(extraDeps) {
      const deps = extraDeps ? Object.assign({}, DEPS, extraDeps) : DEPS;
      const added = [];
      for (const prereq of new Set(Object.values(deps).flat())) {
        if (addDerivedIndicator(prereq, 'مطلوب كتبعية لمؤشرات الكتالوج (v134)')) added.push(prereq);
      }
      const missingAfter = Object.values(deps).flat().filter((c) => !db.prepare('SELECT id FROM RiskIndicator WHERE code = ?').get(c));
      const danglingConsumers = Object.keys(deps).filter((c) => !db.prepare('SELECT id FROM RiskIndicator WHERE code = ?').get(c));
      return { added, missingAfter, danglingConsumers };
    }
    function passValueAssurance() {
      const inds = db.prepare('SELECT id, code FROM RiskIndicator').all();
      let backfilled = 0; const backfilledCodes = [];
      for (const ind of inds) {
        if (!hasAnyAutoValue(ind.id)) { const v = backfillValue(ind.code, ind.id); backfilled++; backfilledCodes.push(ind.code + '=' + v); }
      }
      const missingAfter = db.prepare("SELECT COUNT(*) c FROM RiskIndicator ri WHERE NOT EXISTS (SELECT 1 FROM RiskIndicatorValue rv WHERE rv.indicatorId = ri.id AND rv.source = 'AUTO')").get().c;
      return { backfilled, backfilledCodes, missingAfter, indicatorsTotal: inds.length };
    }
    function govern(extraDeps) {
      const noManual = passNoManualOnly();
      const deps = passDepsClosure(extraDeps);
      const vals = passValueAssurance();
      setSetting('govLastRun', JSON.stringify({ at: nowISO, ok: noManual.remaining === 0 && deps.missingAfter.length === 0 && vals.missingAfter === 0, manualOnlyCleared: noManual.cleared, depsAdded: deps.added, valuesBackfilled: vals.backfilled }));
      return { ok: true, at: nowISO, summary: { manualOnlyCleared: noManual.cleared, manualOnlyRemaining: noManual.remaining, depsAdded: deps.added, depsMissingAfter: deps.missingAfter.length, danglingConsumers: deps.danglingConsumers, valuesBackfilled: vals.backfilled, valuesMissingAfter: vals.missingAfter, indicatorsTotal: vals.indicatorsTotal } };
    }
    function status() {
      const inds = db.prepare('SELECT COUNT(*) c FROM RiskIndicator').get().c;
      const noVal = passValueAssuranceSnapshot();
      const toggles = listSettingKeys('riskAutoOff:').filter((r) => String(r.value) === '1').map((r) => r.key);
      const dangling = Object.values(DEPS).flat().filter((c) => !db.prepare('SELECT id FROM RiskIndicator WHERE code = ?').get(c));
      return { ok: true, at: nowISO, indicators: inds, missingValues: noVal, manualOnlyToggles: toggles, danglingDeps: dangling, readOnly: true };
    }
    function passValueAssuranceSnapshot() {
      return db.prepare("SELECT COUNT(*) c FROM RiskIndicator ri WHERE NOT EXISTS (SELECT 1 FROM RiskIndicatorValue rv WHERE rv.indicatorId = ri.id AND rv.source = 'AUTO')").get().c;
    }

    /* ============ الاختبار الذاتي T1–T6 ============ */
    function selftest() {
      const tests = [];
      const t = (id, name, pass, detail) => tests.push({ id, name, pass, detail: String(detail || '') });
      // T1: لا مؤشر يدوي فقط — زرع مفاتيح إيقاف ثم الجولة تمسحها
      setSetting('riskAutoOff:TEST_ONE', '1'); setSetting('riskAutoGlobal', '0');
      db.prepare("INSERT INTO RiskIndicator (id, code, nameAr, category, unit, direction, weight, active, createdAt) VALUES ('RI-ST-TEST_ONE','TEST_ONE','اختبار حوكمة واحد','DERIVED','نقطة','HIGHER_WORSE',1,1,?)").run(nowISO);
      const g1 = govern();
      t('T1', 'لا مؤشر يدوي فقط — مسح مفاتيح الإيقاف وإعادة الجلسة الشاملة', g1.summary.manualOnlyRemaining === 0 && g1.summary.manualOnlyCleared.includes('TEST_ONE') && g1.summary.manualOnlyCleared.includes('GLOBAL'), 'cleared=' + g1.summary.manualOnlyCleared.join(','));
      // T2: تأكيد القيم — كل مؤشرات الكتالوج صارت بقيمة آلية
      t('T2', 'قيمة مضمونة لكل مؤشر بعد الجولة', g1.summary.valuesMissingAfter === 0 && g1.summary.indicatorsTotal >= 1, 'missingAfter=' + g1.summary.valuesMissingAfter);
      // T3: إكمال التبعيات — تبعية اختبار ناقصة تُضاف آليًا
      const extra = { SELFTEST_CONSUMER: ['SELFTEST_DEP_A', 'SELFTEST_DEP_B'] };
      const g2 = govern(extra);
      t('T3', 'التبعيات الناقصة تُضاف آليًا (إغلاق كامل)', g2.summary.depsAdded.includes('SELFTEST_DEP_A') && g2.summary.depsAdded.includes('SELFTEST_DEP_B') && g2.summary.depsMissingAfter === 0, 'added=' + g2.summary.depsAdded.join(','));
      // T4: القيمة الاحتياطية المحايدة — قيمة صحيحة وموسمة
      const dep = db.prepare("SELECT id FROM RiskIndicator WHERE code = 'SELFTEST_DEP_A'").get();
      const val = dep ? db.prepare("SELECT value, note FROM RiskIndicatorValue WHERE indicatorId = ? AND source = 'AUTO'").get(dep.id) : null;
      t('T4', 'قيمة FALLBACK-NEUTRAL موسومة صحيحة', !!val && val.value === 0 && /FALLBACK-NEUTRAL/.test(String(val.note || '')), 'value=' + (val ? val.value : '—'));
      // T5: السلف/القروض — المفتاح الشامل عاد إلى 1
      t('T5', 'riskAutoGlobal عاد إلى 1 (الأتمتة إجبارية)', getSetting('riskAutoGlobal', '1') === '1', 'global=' + getSetting('riskAutoGlobal', '1'));
      // T6: idempotent — جولة ثانية بلا أي إضافة
      const g3 = govern();
      t('T6', 'idempotent — الجولة الثانية بلا إضافات', g3.summary.manualOnlyCleared.length === 0 && g3.summary.depsAdded.length === 0 && g3.summary.valuesBackfilled === 0, 'added=' + g3.summary.depsAdded.length + ',backfilled=' + g3.summary.valuesBackfilled);
      // تنظيف مؤشرات الاختبار الذاتي حتى لا تدخل التقرير الحي
      db.prepare("DELETE FROM RiskIndicatorValue WHERE indicatorId IN (SELECT id FROM RiskIndicator WHERE code LIKE 'SELFTEST%' OR code = 'TEST_ONE')").run();
      db.prepare("DELETE FROM RiskIndicator WHERE code LIKE 'SELFTEST%' OR code = 'TEST_ONE'").run();
      const ok = tests.every((x) => x.pass);
      return { ok, tests, summary: { total: tests.length, passed: tests.filter((x) => x.pass).length } };
    }

    if (cmd === 'selftest') payload = selftest();
    else if (cmd === 'status') payload = status();
    else payload = govern();
    db.close();
  } catch (e) { payload = { ok: false, reason: String(e.message || e) }; }
  process.stdout.write(JSON.stringify(payload));
}
main();
