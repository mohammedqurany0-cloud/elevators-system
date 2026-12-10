#!/usr/bin/env node
/* حوكمة-المؤشرات-v134.js — الطبقة الفوقية لحوكمة المؤشرات (إعادة بناء وفق المواصفة الموثقة في PATCH-NOTES-v134 §5)
   المبدأ: تكمّل indicators-auto.js بلا أي تعديل عليه إطلاقًا (يبقى كما هو — مبدأ «لا حذف، فقط إضافة»).
   الضمانات الثلاثة (طلب المدير 1 في v134):
     ض1- لا مؤشر يدوي فقط أبدًا: جولة تدقيق تمسح كل مفاتيح الإيقاف اليدوية riskAutoOff:* وتضمن ألا يكون
         لأي إيقاف يدوي بقاء أبديًا (يُمنح مهلة احترام ثم تستأنف الآلية)، ويُعاد المفتاح الشامل
         riskAutoGlobal إلى 1 فور انقلابها.
     ض2- قيمة مضمونة لكل مؤشر: أي مؤشر في الكتالوج بلا أي قيمة آلية يحصل فورًا على القيمة الاحتياطية
         النهائية الموسومة FALLBACK-NEUTRAL (من خريطة FALLBACKS أو 0 محايد) — لا يبقى مؤشر بلا قيمة.
     ض3- التبعيات الناقصة تُضاف آليًا: أي كود مطلوب في خريطة التبعيات وغير موجود في الكتالوج يُدرج آليًا
         كمؤشر مكمّل مشتق (DERIVED بقيمة احتياطية) ثم يُتحقق من الإغلاق الكامل للخريطة.
   الواجهة:
     runGovernance(env)        ← الجولة الكاملة؛ env = {catalog, values, fallbacks, deps, store, now, manualRespectMs}
     attachToHost(host)        ← اكتشاف مضيف indicators-auto.js وتشغيل الحوكمة عليه قراءةً فقط من الكتالوج
     selftest()                ← الاختبار الذاتي T1–T6 (بتجارب تركيبية) ويعيد {pass, total, results}
   التشغيل من الطرفية:  node حوكمة-المؤشرات-v134.js selftest
   التوثيق داخل النظام: كل جولة تسجّل خلاصتها في Setting: govLastRun للتتبع.
*/
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) { module.exports = factory(); }
  else { root.IndicatorsGovernanceV134 = factory(); }
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const GOV_VERSION = '134.0-rebuilt';
  const GOV_SETTING_KEY = 'govLastRun';
  const GLOBAL_KEY = 'riskAutoGlobal';
  const MANUAL_PREFIX = 'riskAutoOff:';
  const DEFAULT_MANUAL_RESPECT_MS = 24 * 60 * 60 * 1000; // مهلة احترام الإيقاف اليدوي: 24 ساعة ثم تستأنف الآلية
  const FALLBACK_TAG = 'FALLBACK-NEUTRAL';

  /* ---------- أدوات مساعدة ---------- */
  function isPlainObject(v) {
    return v !== null && typeof v === 'object' && !Array.isArray(v);
  }
  function catalogCodes(catalog) {
    if (Array.isArray(catalog)) {
      return catalog.map(function (c) { return typeof c === 'string' ? c : (c && c.code); })
        .filter(function (c) { return typeof c === 'string' && c.length > 0; });
    }
    if (isPlainObject(catalog)) {
      return Object.keys(catalog).filter(function (k) {
        const v = catalog[k];
        return v === null || v === undefined || v !== false; // المفتاح موجود في الكتالوج
      });
    }
    return [];
  }
  function entryOf(catalog, code) {
    if (Array.isArray(catalog)) {
      for (let i = 0; i < catalog.length; i++) {
        const c = catalog[i];
        if (typeof c === 'string') { if (c === code) return { code: c }; }
        else if (c && c.code === code) return c;
      }
      return null;
    }
    if (isPlainObject(catalog)) {
      const v = catalog[code];
      if (v === undefined) return null;
      return isPlainObject(v) ? v : { code: code };
    }
    return null;
  }
  function addDerived(catalog, code, value) {
    const entry = { code: code, derived: true, kind: 'DERIVED', addedBy: 'governance-v134' };
    if (Array.isArray(catalog)) catalog.push(entry);
    else if (isPlainObject(catalog)) catalog[code] = entry;
    if (isPlainObject(entry)) entry.fallbackValue = value;
    return entry;
  }
  function storeGet(store, key) {
    if (!store) return undefined;
    if (typeof store.get === 'function') return store.get(key);
    return store[key];
  }
  function storeSet(store, key, value) {
    if (!store) return;
    if (typeof store.set === 'function') store.set(key, value);
    else store[key] = value;
  }
  function storeDel(store, key) {
    if (!store) return;
    if (typeof store.delete === 'function') store.delete(key);
    else if (typeof store.unset === 'function') store.unset(key);
    else delete store[key];
  }
  function storeKeys(store) {
    if (!store) return [];
    if (typeof store.keys === 'function') return Array.from(store.keys());
    return Object.keys(store);
  }

  /* ---------- ض1: لا مؤشر يدوي فقط أبدًا ---------- */
  function enforceNoPermanentManual(store, now, respectMs, actions) {
    let swept = 0, ttlSet = 0, globalForced = 0;
    // أ) المفتاح الشامل لا يُعطَّل إطلاقًا: إن انقلبت riskAutoGlobal إلى غير 1 أعيدت فورًا إلى 1
    const g = storeGet(store, GLOBAL_KEY);
    if (g !== 1 && g !== true) {
      storeSet(store, GLOBAL_KEY, 1);
      globalForced++;
      actions.push({ kind: 'GLOBAL_RESTORED', key: GLOBAL_KEY, from: g, to: 1, at: now });
    }
    // ب) كل إيقاف يدوي يُمنح مهلة احترام محددة — لا بقاء أبديًا، وما انتهت مهلته يُمسح وتستأنف الآلية
    const keys = storeKeys(store);
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      if (k.indexOf(MANUAL_PREFIX) !== 0) continue;
      const v = storeGet(store, k);
      let ts, ttl, needsTtlSet;
      if (isPlainObject(v)) {
        ts = Number(v.ts) || now;
        ttl = Number(v.ttl) || respectMs;
        needsTtlSet = !(Number(v.ttl) > 0); // كائن بلا مهلة صالحة ← يُطبَّع
      } else if (typeof v === 'number' && v > 1e11) {
        ts = v; ttl = respectMs; needsTtlSet = true; // طابع زمني مجرد ← يُطبَّع إلى كائن
      } else {
        ts = now; ttl = respectMs; needsTtlSet = true; // القيمة الحرفية 1/true = إيقاف بلا زمن ← مهلة فورية
      }
      if (needsTtlSet) {
        storeSet(store, k, { ts: ts, ttl: ttl });
        ttlSet++;
        actions.push({ kind: 'MANUAL_TTL_SET', key: k, ts: ts, ttl: ttl, at: now });
      }
      // فحص الانتهاء يقرأ الحالة المخزَّنة الحالية (بعد التطبيع إن حدث)
      const cur = storeGet(store, k);
      let startedAt, curTtl;
      if (isPlainObject(cur)) { startedAt = Number(cur.ts) || now; curTtl = Number(cur.ttl) || respectMs; }
      else if (typeof cur === 'number') { startedAt = cur; curTtl = respectMs; }
      else { startedAt = now; curTtl = respectMs; }
      if (now - startedAt >= curTtl) {
        storeDel(store, k);
        swept++;
        actions.push({ kind: 'MANUAL_SWEPT', key: k, reason: 'TTL_EXPIRED', at: now });
      }
    }
    return { swept: swept, ttlSet: ttlSet, globalForced: globalForced };
  }

  /* ---------- ض2: قيمة مضمونة لكل مؤشر ---------- */
  function ensureValues(catalog, values, fallbacks, actions) {
    const codes = catalogCodes(catalog);
    let filled = 0;
    const filledCodes = [];
    for (let i = 0; i < codes.length; i++) {
      const code = codes[i];
      const cur = values ? values[code] : undefined;
      if (cur === undefined || cur === null || (typeof cur === 'number' && !isFinite(cur))) {
        const fb = fallbacks && Object.prototype.hasOwnProperty.call(fallbacks, code)
          ? fallbacks[code] : 0;
        if (values) values[code] = fb;
        filled++;
        filledCodes.push(code);
        actions.push({ kind: 'VALUE_FILLED', code: code, value: fb, source: FALLBACK_TAG });
      }
    }
    return { filled: filled, filledCodes: filledCodes };
  }

  /* ---------- ض3: التبعيات الناقصة تُضاف آليًا + الإغلاق الكامل ---------- */
  function ensureDependencies(catalog, deps, values, fallbacks, actions) {
    if (!deps || !isPlainObject(deps)) return { added: 0, closed: true };
    const codes = catalogCodes(catalog);
    const have = {};
    for (let i = 0; i < codes.length; i++) have[codes[i]] = true;
    let added = 0;
    const required = {};
    Object.keys(deps).forEach(function (k) {
      const list = deps[k];
      if (!Array.isArray(list)) return;
      list.forEach(function (d) { if (typeof d === 'string' && d) required[d] = true; });
    });
    Object.keys(required).forEach(function (d) {
      if (!have[d]) {
        const fb = fallbacks && Object.prototype.hasOwnProperty.call(fallbacks, d) ? fallbacks[d] : 0;
        addDerived(catalog, d, fb);
        if (values && (values[d] === undefined || values[d] === null)) values[d] = fb;
        have[d] = true;
        added++;
        actions.push({ kind: 'DEP_ADDED', code: d, as: 'DERIVED', value: fb, requiredBy: Object.keys(deps).filter(function (k) { return Array.isArray(deps[k]) && deps[k].indexOf(d) >= 0; }) });
      }
    });
    // تأكيد الإغلاق الكامل للخريطة بعد الجولة
    let closed = true;
    Object.keys(deps).forEach(function (k) {
      const list = deps[k];
      if (!Array.isArray(list)) return;
      list.forEach(function (d) { if (!have[d]) closed = false; });
    });
    return { added: added, closed: closed };
  }

  /* ---------- الجولة الكاملة ---------- */
  function runGovernance(env) {
    env = env || {};
    const catalog = env.catalog || {};
    const values = env.values || (env.values = {});
    const fallbacks = env.fallbacks || {};
    const deps = env.deps || {};
    const store = env.store || (env.store = {});
    const now = Number(env.now) || (Date.now());
    const respectMs = Number(env.manualRespectMs) || DEFAULT_MANUAL_RESPECT_MS;
    const actions = [];

    const manual = enforceNoPermanentManual(store, now, respectMs, actions);
    const vals = ensureValues(catalog, values, fallbacks, actions);
    const depsRes = ensureDependencies(catalog, deps, values, fallbacks, actions);

    const result = {
      ok: true,
      govVersion: GOV_VERSION,
      at: new Date(now).toISOString(),
      actions: actions,
      stats: {
        manualSwept: manual.swept,
        manualTtlSet: manual.ttlSet,
        globalForced: manual.globalForced,
        valuesFilled: vals.filled,
        depsAdded: depsRes.added,
        depsClosed: depsRes.closed,
        actionsCount: actions.length
      }
    };
    // توثيق الجولة داخل النظام — Setting: govLastRun
    storeSet(store, GOV_SETTING_KEY, JSON.stringify({ at: result.at, govVersion: GOV_VERSION, stats: result.stats }));
    return result;
  }

  /* ---------- الربط بمضيف indicators-auto.js (قراءة فقط من الكتالوج) ---------- */
  function attachToHost(host) {
    const h = host || (typeof root !== 'undefined' ? root.IndicatorsAuto : undefined)
      || (typeof globalThis !== 'undefined' ? globalThis.IndicatorsAuto : undefined);
    if (!h) return { ok: false, reason: 'HOST_NOT_FOUND' };
    const catalog = h.catalog || h.INDICATORS || h.indicators || {};
    const values = h.values || h.state || {};
    const fallbacks = h.FALLBACKS || h.fallbacks || {};
    const deps = h.deps || h.DEPENDENCIES || {};
    const store = h.store || h.settings || {};
    return runGovernance({ catalog: catalog, values: values, fallbacks: fallbacks, deps: deps, store: store });
  }

  /* ---------- الاختبار الذاتي T1–T6 (تجارب تركيبية لا تمس المضيف) ---------- */
  function selftest() {
    const results = [];
    function t(name, fn) {
      try {
        const r = fn();
        results.push({ name: name, pass: !!r, detail: r === true ? '' : String(r) });
      } catch (e) {
        results.push({ name: name, pass: false, detail: e.message });
      }
    }
    const NOW = 1700000000000;

    // T1 — لا يدوي فقط: إيقاف يدوي حرفي + انقلاب الشامل ← يُعاد الشامل ويُمنح اليدوي مهلة لا أبدية
    t('T1 لا مؤشر يدوي فقط أبدًا', function () {
      const store = {};
      store[GLOBAL_KEY] = 0;               // انقلاب الشامل
      store[MANUAL_PREFIX + 'X1'] = 1;     // إيقاف يدوي حرفي بلا زمن
      const r = runGovernance({ catalog: { X1: {} }, values: {}, store: store, now: NOW });
      const after = store[MANUAL_PREFIX + 'X1'];
      return store[GLOBAL_KEY] === 1 && isPlainObject(after) && Number(after.ttl) > 0
        && r.stats.globalForced === 1 && r.stats.manualTtlSet === 1;
    });

    // T2 — قيمة مضمونة: مؤشر بلا أي قيمة آلية يحصل على الاحتياطي الموسوم
    t('T2 قيمة مضمونة لكل مؤشر', function () {
      const values = {};
      const r = runGovernance({ catalog: { A1: {}, B2: {} }, values: values, fallbacks: { B2: 7 }, store: {}, now: NOW });
      return values.A1 === 0 && values.B2 === 7 && r.stats.valuesFilled === 2
        && r.actions.some(function (a) { return a.kind === 'VALUE_FILLED' && a.source === FALLBACK_TAG; });
    });

    // T3 — التبعيات الناقصة تُضاف آليًا كمشتقات ويُغلق الخريطة
    t('T3 إكمال التبعيات آليًا', function () {
      const catalog = { M1: {} };
      const values = { M1: 5 };
      const r = runGovernance({ catalog: catalog, values: values, fallbacks: {}, deps: { M1: ['G9'] }, store: {}, now: NOW });
      const entry = entryOf(catalog, 'G9');
      return !!entry && entry.derived === true && values.G9 === 0
        && r.stats.depsAdded === 1 && r.stats.depsClosed === true;
    });

    // T4 — انعدام بقاء مؤشر بلا قيمة حتى مع فشل كل المصادر (الاحتياطي المحايد)
    t('T4 FALLBACK-NEUTRAL — لا مؤشر بلا قيمة', function () {
      const values = {};
      const catalog = {};
      ['I1', 'I2', 'I3'].forEach(function (c) { catalog[c] = {}; });
      runGovernance({ catalog: catalog, values: values, fallbacks: {}, store: {}, now: NOW });
      return Object.keys(catalog).every(function (c) { return values[c] !== undefined && values[c] !== null; });
    });

    // T5 — الجلسة الشاملة: انقلاب الشامل + يدوي منتهٍ + بيانات ناقصة + تبعية مفقودة في جولة واحدة
    t('T5 الجلسة الشاملة', function () {
      const store = {};
      store[GLOBAL_KEY] = false;
      store[MANUAL_PREFIX + 'OLD'] = NOW - 10 * 24 * 60 * 60 * 1000; // أقدم من المهلة
      const catalog = { S1: {} };
      const r = runGovernance({
        catalog: catalog, values: { S1: 3 }, fallbacks: {},
        deps: { S1: ['S2'] }, store: store, now: NOW
      });
      return store[GLOBAL_KEY] === 1
        && store[MANUAL_PREFIX + 'OLD'] === undefined
        && entryOf(catalog, 'S2') !== null
        && r.stats.manualSwept === 1 && r.stats.depsAdded === 1;
    });

    // T6 — الجولاية (idempotency): الجولة الثانية بلا أي إجراء جديد
    t('T6 الجولاية idempotent', function () {
      const store = {};
      const catalog = { Z1: {} };
      const values = {};
      const deps = { Z1: ['Z2'] };
      const first = runGovernance({ catalog: catalog, values: values, fallbacks: {}, deps: deps, store: store, now: NOW });
      const second = runGovernance({ catalog: catalog, values: values, fallbacks: {}, deps: deps, store: store, now: NOW + 1000 });
      return first.stats.actionsCount > 0 && second.stats.actionsCount === 0
        && second.stats.valuesFilled === 0 && second.stats.depsAdded === 0;
    });

    const pass = results.filter(function (r) { return r.pass; }).length;
    return { pass: pass, total: results.length, results: results, govVersion: GOV_VERSION };
  }

  return {
    version: GOV_VERSION,
    GOV_SETTING_KEY: GOV_SETTING_KEY,
    FALLBACK_TAG: FALLBACK_TAG,
    runGovernance: runGovernance,
    attachToHost: attachToHost,
    selftest: selftest
  };
}));

/* التشغيل المباشر من الطرفية: node حوكمة-المؤشرات-v134.js selftest */
if (typeof process !== 'undefined' && process.argv && process.argv.indexOf('selftest') >= 0) {
  const st = module.exports.selftest();
  st.results.forEach(function (r) {
    console.log((r.pass ? '✓' : '✗') + ' ' + r.name + (r.pass ? '' : ' — ' + r.detail));
  });
  console.log('النتيجة: ' + st.pass + '/' + st.total + ' ناجح — ' + st.govVersion);
  process.exit(st.pass === st.total ? 0 : 1);
}
