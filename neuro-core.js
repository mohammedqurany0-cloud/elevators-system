/* ============================================================
   neuro-core.js — الشبكة العصبية الحية (v113)
   الاستخدام:
     node --experimental-sqlite neuro-core.js <db> build <docs-dir>
     node --experimental-sqlite neuro-core.js <db> query '<نص>'
   ماذا تفعل:
   1) فهرس عصبي لكل المستندات والبنود والمكونات: كيانات من كل جداول الأعمال
      + ملفات الوثائق + مدخل المعرفة، متجهات n-gram مجزّأة (256 بُعدًا)，
      روابط تشابه (cosine) وعناقيد (union-find) — فهرس حي يُعاد بناؤه دوريًا.
   2) شبكة عصبية مصغّرة حقيقية (MLP 6→5→1) تُدرَّب SGD على آخر 24 شهرًا من
      الفواتير والأقساط والزيارات وتتنبأ بإجمالي الشهر التالي — تدريب حي كل دورة.
   3) البحث الدلالي: استعلام نصي ← أقرب الكيانات في كل الأنواع.
   قراءة فقط — الكاش في logs/neuro-cache.json، ولا شيء يُكتب في القاعدة.
   ============================================================ */
'use strict';
const DIMS = 256;
function hashBigrams(s) {
  const out = new Map();
  const t = String(s || '').toLowerCase().replace(/[\u064B-\u0652\u0640]/g, '').replace(/\s+/g, ' ').trim();
  if (!t) return out;
  const grams = [];
  for (let i = 0; i < t.length - 1; i++) grams.push(t.slice(i, i + 2));
  for (const g of grams) {
    let h = 0;
    for (let i = 0; i < g.length; i++) h = (h * 131 + g.charCodeAt(i)) >>> 0;
    const d = h % DIMS;
    out.set(d, (out.get(d) || 0) + 1);
  }
  // تطبيع L2
  let n = 0;
  for (const w of out.values()) n += w * w;
  n = Math.sqrt(n) || 1;
  for (const [d, w] of out) out.set(d, w / n);
  return out;
}
function cosine(a, b) {
  const [s, l] = a.size <= b.size ? [a, b] : [b, a];
  let d = 0;
  for (const [k, w] of s) { const w2 = l.get(k); if (w2) d += w * w2; }
  return d;
}
function num(x) { const v = Number(x); return Number.isFinite(v) ? v : 0; }
function rows(db, sql) { try { return db.prepare(sql).all(); } catch (e) { return []; } }
function monthKey(s) { const m = String(s || '').match(/^(\d{4})-(\d{2})/); return m ? m[1] + '-' + m[2] : null; }
function harvestEntities(dbPath, docsDir) {
  const ents = [];
  const push = (t, ref, text) => { const s = String(text || '').trim(); if (s && s.length > 1 && ents.length < 4200) ents.push({ t, ref: String(ref || '').slice(0, 60), text: s.slice(0, 260) }); };
  const { DatabaseSync } = require('node:sqlite');
  let db = null;
  try { db = new DatabaseSync(dbPath, { readOnly: true }); } catch (e) { db = null; }
  if (db) {
    for (const r of rows(db, 'SELECT code, name, address, notes FROM Customer LIMIT 900')) push('customer', r.code, r.name + ' — ' + (r.address || '') + ' ' + (r.notes || ''));
    for (const r of rows(db, 'SELECT code, type, status, notes FROM Elevator LIMIT 600')) push('elevator', r.code, 'مصعد ' + (r.type || '') + ' حالة ' + (r.status || '') + ' ' + (r.notes || ''));
    for (const r of rows(db, 'SELECT code, title, description FROM Estimate LIMIT 400')) push('estimate', r.code, (r.title || '') + ' ' + (r.description || ''));
    for (const r of rows(db, 'SELECT DISTINCT itemName AS n FROM EstimateItem LIMIT 700')) push('estimate-item', 'بنود', r.n);
    for (const r of rows(db, 'SELECT code, name, category FROM Part LIMIT 500')) push('part', r.code, (r.name || '') + ' ' + (r.category || ''));
    for (const r of rows(db, 'SELECT code, name, category FROM PriceCatalogItem LIMIT 500')) push('price-item', r.code, (r.name || '') + ' ' + (r.category || ''));
    for (const r of rows(db, 'SELECT number, building, phone FROM Contract LIMIT 400')) push('contract', r.number, (r.building || '') + ' ' + (r.phone || ''));
    for (const r of rows(db, 'SELECT code, name, jobTitle, specialization FROM Employee LIMIT 250')) push('employee', r.code, (r.name || '') + ' ' + (r.jobTitle || '') + ' ' + (r.specialization || ''));
    for (const r of rows(db, 'SELECT id, findings, notes FROM Visit WHERE findings IS NOT NULL AND findings != "" LIMIT 250')) push('visit', String(r.id), (r.findings || '') + ' ' + (r.notes || ''));
    for (const r of rows(db, 'SELECT code, name, area FROM MaintenanceLine LIMIT 120')) push('line', r.code, (r.name || '') + ' ' + (r.area || ''));
    for (const r of rows(db, 'SELECT id, name, description FROM EstimateTemplate LIMIT 60')) push('template', String(r.id), (r.name || '') + ' ' + (r.description || ''));
    for (const r of rows(db, 'SELECT symbol, label FROM EconomicIndicator LIMIT 120')) push('indicator', r.symbol, (r.label || '') + ' ' + (r.symbol || ''));
    for (const r of rows(db, 'SELECT DISTINCT kind AS n FROM MacroSeries LIMIT 40')) push('macro', 'سلاسل', String(r.n));
    db.close();
  }
  try {
    const fs = require('fs');
    const kbPath = require('path').join(require('path').dirname(dbPath), 'kb-corpus.json');
    if (fs.existsSync(kbPath)) {
      const kb = JSON.parse(fs.readFileSync(kbPath, 'utf8'));
      const arr = Array.isArray(kb) ? kb : (kb.entries || kb.docs || []);
      let k = 0;
      for (const e of arr) { if (k++ > 300) break; push('kb', String(e.id || e.key || 'kb'), (e.title || e.q || '') + ' ' + (e.body || e.a || e.text || '')); }
    }
    if (docsDir && fs.existsSync(docsDir)) {
      for (const f of fs.readdirSync(docsDir)) {
        if (!/\.md$/.test(f)) continue;
        try {
          const txt = fs.readFileSync(require('path').join(docsDir, f), 'utf8');
          const parts = txt.split(/\n#{1,3}\s/).slice(0, 8);
          parts.forEach((p, i) => push('doc', f + '#' + i, p.replace(/[#|>\-]/g, ' ').replace(/\s+/g, ' ').trim()));
        } catch (e) {}
      }
    }
  } catch (e) {}
  return ents;
}
function buildIndex(ents) {
  const byDim = new Map();
  const vecs = [];
  for (const e of ents) {
    const v = hashBigrams(e.t + ' ' + e.text);
    vecs.push(v);
    for (const d of v.keys()) { if (!byDim.has(d)) byDim.set(d, []); byDim.get(d).push(vecs.length - 1); }
  }
  const links = [];
  const parent = new Map(ents.map((_, i) => [i, i]));
  const find = (x) => { while (parent.get(x) !== x) { parent.set(x, parent.get(parent.get(x))); x = parent.get(x); } return x; };
  const union = (a, b) => { const ra = find(a), rb = find(b); if (ra !== rb) parent.set(ra, rb); };
  let linked = 0;
  for (let i = 0; i < ents.length; i++) {
    const cand = new Map();
    for (const d of vecs[i].keys()) for (const j of byDim.get(d) || []) { if (j !== i) cand.set(j, (cand.get(j) || 0) + 1); }
    const scored = [];
    for (const [j, shared] of cand) { if (shared >= 3) { const c = cosine(vecs[i], vecs[j]); if (c > 0.18) scored.push([j, c]); } }
    scored.sort((a, b) => b[1] - a[1]);
    for (const [j, c] of scored.slice(0, 3)) { links.push({ a: i, b: j, w: Math.round(c * 1000) / 1000 }); union(i, j); linked++; }
  }
  const clusters = new Map();
  for (let i = 0; i < ents.length; i++) { const r = find(i); clusters.set(r, (clusters.get(r) || 0) + 1); }
  return { vecs, links, clusterCount: clusters.size, linked };
}
function trainMlp(db) {
  // ميزات شهرية 24 شهرًا: [إجمالي الفواتير، نسبة التحصيل، أقساط مستحقة، أقساط محصلة، زيارات منفذة، تكلفة قطع]
  const now = new Date();
  const months = [];
  for (let i = 23; i >= 0; i--) { const d = new Date(now.getFullYear(), now.getMonth() - i, 1); months.push(d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0')); }
  const inv = new Map(), inst = new Map(), vis = new Map();
  for (const r of rows(db, 'SELECT date, total, paidAmount FROM SalesInvoice LIMIT 20000')) {
    const m = monthKey(r.date); if (!m) continue;
    const o = inv.get(m) || { t: 0, p: 0 }; o.t += num(r.total); o.p += num(r.paidAmount); inv.set(m, o);
  }
  for (const r of rows(db, 'SELECT dueDate, amount, paidAmount FROM Installment LIMIT 20000')) {
    const m = monthKey(r.dueDate); if (!m) continue;
    const o = inst.get(m) || { a: 0, p: 0 }; o.a += num(r.amount); o.p += num(r.paidAmount); inst.set(m, o);
  }
  for (const r of rows(db, 'SELECT doneDate, partsCost FROM Visit WHERE doneDate IS NOT NULL LIMIT 20000')) {
    const m = monthKey(r.doneDate); if (!m) continue;
    const o = vis.get(m) || { c: 0, cost: 0 }; o.c++; o.cost += num(r.partsCost); vis.set(m, o);
  }
  const X = [], Y = [];
  for (let i = 0; i < months.length - 1; i++) {
    const m = months[i], nx = months[i + 1];
    const iv = inv.get(m) || { t: 0, p: 0 }, inx = inst.get(m) || { a: 0, p: 0 }, vv = vis.get(m) || { c: 0, cost: 0 };
    X.push([iv.t, iv.t ? iv.p / iv.t : 0, inx.a, inx.p, vv.c, vv.cost]);
    Y.push((inv.get(nx) || { t: 0 }).t);
  }
  if (!X.length) return null;
  const scale = X[0].map((_, j) => Math.max(1e-9, ...X.map(r => Math.abs(r[j]))));
  const yMax = Math.max(1e-9, ...Y);
  const Xn = X.map(r => r.map((v, j) => v / scale[j]));
  const Yn = Y.map(v => v / yMax);
  // MLP 6→5→1، tanh، SGD
  let W1 = Array.from({ length: 5 }, () => Array.from({ length: 6 }, () => (Math.random() - 0.5) * 0.6));
  let b1 = [0, 0, 0, 0, 0], W2 = Array.from({ length: 5 }, () => (Math.random() - 0.5) * 0.6), b2 = 0;
  const tanh = Math.tanh;
  const lr = 0.05;
  let loss0 = null, loss1 = null;
  for (let ep = 0; ep < 800; ep++) {
    let se = 0;
    for (let s = 0; s < Xn.length; s++) {
      const h = W1.map((w, k) => tanh(w.reduce((a, wv, j) => a + wv * Xn[s][j], b1[k])));
      const y = W2.reduce((a, wv, k) => a + wv * h[k], b2);
      const e = y - Yn[s]; se += e * e;
      const d2 = 2 * e;
      const dh = h.map((hv, k) => d2 * W2[k] * (1 - hv * hv));
      for (let k = 0; k < 5; k++) {
        W2[k] -= lr * d2 * h[k];
        for (let j = 0; j < 6; j++) W1[k][j] -= lr * dh[k] * Xn[s][j];
        b1[k] -= lr * dh[k];
      }
      b2 -= lr * d2;
    }
    const mse = se / Xn.length;
    if (ep === 0) loss0 = mse;
    if (ep === 799) loss1 = mse;
  }
  // تنبؤ الشهر التالي من ميزات الشهر الأخير
  const lastM = months[months.length - 1];
  const iv = inv.get(lastM) || { t: 0, p: 0 }, inx = inst.get(lastM) || { a: 0, p: 0 }, vv = vis.get(lastM) || { c: 0, cost: 0 };
  const xin = [iv.t, iv.t ? iv.p / iv.t : 0, inx.a, inx.p, vv.c, vv.cost].map((v, j) => v / scale[j]);
  const h = W1.map((w, k) => tanh(w.reduce((a, wv, j) => a + wv * xin[j], b1[k])));
  const pred = (W2.reduce((a, wv, k) => a + wv * h[k], b2)) * yMax;
  return {
    architecture: '6→5→1 (tanh, SGD)', epochs: 800, samples: Xn.length,
    loss0: Math.round(loss0 * 1e6) / 1e6, loss1: Math.round(loss1 * 1e6) / 1e6,
    improvement: loss0 > 0 ? Math.round((1 - loss1 / loss0) * 100) : 0,
    weights: 6 * 5 + 5 + 5 + 1, predictionNextMonth: Math.max(0, Math.round(pred)),
    monthsUsed: months.length,
  };
}
function main() {
  let payload;
  try {
    const dbPath = process.argv[2], mode = String(process.argv[3] || 'build'), arg4 = process.argv[4];
    if (mode === 'build') {
      const ents = harvestEntities(dbPath, arg4);
      const t0 = Date.now();
      const idx = buildIndex(ents);
      const { DatabaseSync } = require('node:sqlite');
      let mlp = null;
      try { const db = new DatabaseSync(dbPath, { readOnly: true }); mlp = trainMlp(db); db.close(); } catch (e) { mlp = null; }
      const byType = {};
      for (const e of ents) byType[e.t] = (byType[e.t] || 0) + 1;
      const cache = {
        builtAt: new Date().toISOString(), entities: ents.map((e, i) => ({ t: e.t, ref: e.ref, text: e.text, v: Array.from(idx.vecs[i]) })),
      };
      const fs = require('fs'), path = require('path');
      const cachePath = path.join(process.cwd(), 'logs', 'neuro-cache.json');
      fs.mkdirSync(path.dirname(cachePath), { recursive: true });
      fs.writeFileSync(cachePath, JSON.stringify(cache));
      payload = {
        ok: true, mode: 'build', entities: ents.length, byType, links: idx.links.length, linkedEntities: idx.linked,
        clusters: idx.clusterCount, mlp, ms: Date.now() - t0, builtAt: cache.builtAt, cache: 'logs/neuro-cache.json',
      };
    } else if (mode === 'query') {
      const fs = require('fs'), path = require('path');
      const cachePath = path.join(process.cwd(), 'logs', 'neuro-cache.json');
      if (!fs.existsSync(cachePath)) throw new Error('لا فهرس بعد — شغّل البناء أولًا');
      const cache = JSON.parse(fs.readFileSync(cachePath, 'utf8'));
      const q = hashBigrams(arg4 || '');
      if (!q.size) throw new Error('استعلام فارغ');
      const res = [];
      for (const e of cache.entities) {
        const v = new Map(e.v);
        let d = 0; for (const [k, w] of q) { const w2 = v.get(k); if (w2) d += w * w2; }
        if (d > 0.12) res.push({ t: e.t, ref: e.ref, text: e.text, score: Math.round(d * 1000) / 1000 });
      }
      res.sort((a, b) => b.score - a.score);
      payload = { ok: true, mode: 'query', q: String(arg4 || ''), results: res.slice(0, 12), indexBuiltAt: cache.builtAt, indexSize: cache.entities.length };
    } else throw new Error('وضع غير معروف');
  } catch (e) { payload = { ok: false, reason: String(e.message || e) }; }
  process.stdout.write(JSON.stringify(payload));
}
main();
