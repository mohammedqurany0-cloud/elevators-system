/* ============================================================
   digitize.js — دليل الرقمنة والأرشفة (الطور 5) — قراءة فقط
   الاستخدام: node --experimental-sqlite digitize.js <db-path>
   لكل مصعد: ما هو موثق في القاعدة وما ينقصه (عقد/شهادة/تأمين/QR)
   ============================================================ */
'use strict';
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
    const elevs = rows(db, 'SELECT code, building, contractId, certificateExpiry, insuranceExpiry, qrToken, active FROM Elevator ORDER BY code');
    const items = elevs.map(e => {
      const miss = [];
      if (!e.contractId) miss.push('عقد');
      if (!e.certificateExpiry) miss.push('شهادة');
      if (!e.insuranceExpiry) miss.push('تأمين');
      if (!e.qrToken) miss.push('QR');
      return {
        code: String(e.code || ''), building: String(e.building || ''),
        contract: e.contractId !== null && e.contractId !== undefined ? true : false,
        certificate: e.certificateExpiry ? String(e.certificateExpiry).slice(0, 10) : null,
        insurance: e.insuranceExpiry ? String(e.insuranceExpiry).slice(0, 10) : null,
        qr: !!e.qrToken,
        missing: miss,
      };
    });
    const contracts = rows(db, 'SELECT COUNT(*) AS n FROM Contract').length ? db.prepare('SELECT COUNT(*) AS n FROM Contract').get().n : 0;
    const customers = rows(db, 'SELECT COUNT(*) AS n FROM Customer').length ? db.prepare('SELECT COUNT(*) AS n FROM Customer').get().n : 0;
    db.close();
    payload = {
      ok: true, at: new Date().toISOString(),
      counts: { مصاعد: items.length, عقود: Number(contracts), عملاء: Number(customers), 'بلا عقد مرتبط': items.filter(i => !i.contract).length, 'بلا شهادة': items.filter(i => !i.certificate).length, 'بلا تأمين': items.filter(i => !i.insurance).length, 'بلا QR': items.filter(i => !i.qr).length },
      items,
      naming: 'نمط الأرشفة المعتمد: ELV-<كود المصعد>-<نوع المستند>-<تاريخ> داخل مجلد مرقم بالمرجع الموجود في السندات والقيود',
    };
  } catch (e) { payload = { ok: false, reason: String(e.message || e) }; }
  process.stdout.write(JSON.stringify(payload));
}
main();
