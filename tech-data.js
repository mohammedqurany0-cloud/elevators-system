/* ============================================================
   tech-data.js — ملف المصعد الآمن لصفحة الفني (الطور 5) — قراءة فقط
   الاستخدام: node --experimental-sqlite tech-data.js <db-path> <token-or-code>
   يعمل برمز QR أو كود المصعد — حقول آمنة فقط (بلا أسماء عملاء أو مبالغ)
   المخرجات: JSON واحد على stdout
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
    const dbPath = process.argv[2], key = String(process.argv[3] || '').trim();
    if (!dbPath || !key) throw new Error('معطيات ناقصة');
    const { DatabaseSync } = require('node:sqlite');
    const db = new DatabaseSync(dbPath, { readOnly: true });
    const elev = rows(db, 'SELECT code, building, address, brandModel, serialNo, stops, certificateExpiry, insuranceExpiry, warrantyEnd, active, qrToken FROM Elevator WHERE qrToken = ? OR code = ? LIMIT 1', [key, key]);
    if (!elev.length) { db.close(); payload = { ok: false, reason: 'لا يوجد مصعد بهذا الرمز — تأكد من رمز QR أو الكود', notFound: true }; process.stdout.write(JSON.stringify(payload)); return; }
    const e = elev[0];
    const visits = rows(db, 'SELECT doneDate, status FROM Visit WHERE elevatorId IS NOT NULL AND elevatorId = (SELECT id FROM Elevator WHERE qrToken = ? OR code = ?) ORDER BY id DESC LIMIT 3', [key, key]);
    let emerg90 = 0;
    try {
      const em = rows(db, 'SELECT date FROM EmergencyVisit WHERE elevatorId = (SELECT id FROM Elevator WHERE qrToken = ? OR code = ?)', [key, key]);
      const cut = Date.now() - 90 * 86400000;
      for (const x of em) { const t = Date.parse(String(x.date || '')); if (Number.isFinite(t) && t >= cut) emerg90++; }
    } catch (err) {}
    let approvals = [];
    try {
      approvals = rows(db, 'SELECT steps, result, byUser, createdAt FROM ApprovalLog WHERE elevatorCode = ? ORDER BY id DESC LIMIT 5', [String(e.code)]);
    } catch (err) { approvals = []; }
    db.close();
    payload = {
      ok: true, at: new Date().toISOString(),
      elevator: {
        code: String(e.code || ''), building: String(e.building || ''), address: String(e.address || ''),
        brandModel: String(e.brandModel || ''), serialNo: String(e.serialNo || ''), stops: num(e.stops),
        certificateExpiry: e.certificateExpiry ? String(e.certificateExpiry).slice(0, 10) : null,
        insuranceExpiry: e.insuranceExpiry ? String(e.insuranceExpiry).slice(0, 10) : null,
        warrantyEnd: e.warrantyEnd ? String(e.warrantyEnd).slice(0, 10) : null,
        active: e.active === 0 || e.active === '0' ? false : true,
      },
      lastVisits: visits.map(v => ({ date: v.doneDate ? String(v.doneDate).slice(0, 10) : null, status: String(v.status || '?') })),
      emergencies90: emerg90,
      approvals: approvals.map(a => ({ steps: String(a.steps || ''), result: String(a.result || ''), byUser: String(a.byUser || ''), at: String(a.createdAt || '') })),
    };
  } catch (e) { payload = { ok: false, reason: String(e.message || e) }; }
  process.stdout.write(JSON.stringify(payload));
}
main();
