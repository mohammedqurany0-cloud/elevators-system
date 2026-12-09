/* ============================================================
   export-data.js — محرك تصدير بيانات المقايسات للنشر الثابت (v112)
   الاستخدام: node --experimental-sqlite export-data.js <db-path>
   قراءة فقط — والمخرجات بلا هواتف ولا بيانات اتصال أبدًا
   (قرار المستشار القانوني — العضو 26: النشر الثابت يكشف ما يوضع فيه).
   المخرجات: JSON واحد على stdout.
   ============================================================ */
'use strict';
function num(x, f) { const v = Number(x); return Number.isFinite(v) ? v : (f === undefined ? 0 : f); }
function rows(db, sql, p) {
  try { const st = db.prepare(sql); return (p && p.length) ? st.all.apply(st, p) : st.all.call(st); }
  catch (e) { return []; }
}
function main() {
  let payload;
  try {
    const dbPath = process.argv[2];
    if (!dbPath) throw new Error('no db path');
    const { DatabaseSync } = require('node:sqlite');
    const db = new DatabaseSync(dbPath, { readOnly: true });
    const est = rows(db, `SELECT e.code, e.title, substr(e.date,1,10) AS date, e.totalAmount, e.vatRate, e.vatAmount, e.status, c.name AS customer
                          FROM Estimate e LEFT JOIN Customer c ON c.id = e.customerId
                          ORDER BY e.createdAt DESC LIMIT 500`);
    const items = rows(db, `SELECT ei.estimateId, ei.itemName, ei.quantity, ei.unitPrice, ei.total
                            FROM EstimateItem ei LIMIT 3000`);
    db.close();
    const byEst = new Map();
    for (const it of items) {
      const k = String(it.estimateId);
      if (!byEst.has(k)) byEst.set(k, []);
      byEst.get(k).push({ name: String(it.itemName || ''), quantity: num(it.quantity), unitPrice: num(it.unitPrice), total: num(it.total) });
    }
    payload = {
      ok: true, at: new Date().toISOString(), privacy: 'بلا هواتف أو بيانات اتصال — قرار المستشار القانوني (العضو 26)',
      estimates: est.map(e => ({
        customer: String(e.customer || 'عميل غير مسجل'), title: String(e.title || ''), date: String(e.date || ''),
        total: num(e.totalAmount), vatRate: num(e.vatRate), vatAmount: num(e.vatAmount), status: String(e.status || ''),
        items: byEst.get(String(e.id)) || [],
      })),
    };
  } catch (e) { payload = { ok: false, reason: String(e.message || e) }; }
  process.stdout.write(JSON.stringify(payload));
}
main();
