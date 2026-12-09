/* ============================================================
   auto-shield.js — جاهزية الأتمتة الشهرية (الطور 4) — قراءة فقط
   الاستخدام: node --experimental-sqlite auto-shield.js <db-path>
   المخرجات: JSON على stdout — يُستهلك من البوابة عبر /api2/autopilot
   يقرأ: PayrollRun (الرواتب)، TaxReturn (الإقرارات)، BankRecon (التسوية البنكية)
   القاعدة: أرقام حالة فقط بلا NaN — الجداول الفارغة = جاهزية صفر صادقة
   ============================================================ */
'use strict';
function num(x, f) { const v = Number(x); return Number.isFinite(v) ? v : (f === undefined ? 0 : f); }
function rows(db, sql, p) {
  try { const st = db.prepare(sql); return (p && p.length) ? st.all.apply(st, p) : st.all.call(st); }
  catch (e) { return []; }
}
function monthKey(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); }

function main() {
  let payload;
  try {
    const dbPath = process.argv[2];
    if (!dbPath) throw new Error('no db path');
    const { DatabaseSync } = require('node:sqlite');
    const db = new DatabaseSync(dbPath, { readOnly: true });
    const cur = monthKey(new Date());

    // الرواتب: هل شُغّل مسير الشهر الحالي؟
    const runs = rows(db, 'SELECT id, month, status, net, gross, paidDate, createdAt FROM PayrollRun ORDER BY id DESC LIMIT 24');
    const curRun = runs.find(r => String(r.month) === cur) || null;
    const payroll = {
      runsTotal: runs.length,
      currentMonth: cur,
      currentMonthDone: !!curRun,
      latestMonth: runs.length ? String(runs[0].month) : null,
      latestStatus: runs.length ? String(runs[0].status || '?') : null,
      latestNet: runs.length ? num(runs[0].net) : null,
    };

    // الإقرارات: عدد المُقدَّم وعدد المفتوح
    const rets = rows(db, 'SELECT id, kind, periodKey, status, filedAt, netVat FROM TaxReturn ORDER BY id DESC LIMIT 24');
    const openRets = rets.filter(r => String(r.status || '').toUpperCase() !== 'FILED');
    const tax = {
      returnsTotal: rets.length,
      filedTotal: rets.length - openRets.length,
      openTotal: openRets.length,
      latestPeriod: rets.length ? String(rets[0].periodKey || '?') : null,
      latestStatus: rets.length ? String(rets[0].status || '?') : null,
    };

    // التسوية البنكية: آخر مطابقة وعدد المفتوح
    const recons = rows(db, 'SELECT id, bankCode, asOf, status, statementBalance, ledgerBalance FROM BankRecon ORDER BY id DESC LIMIT 24');
    const openRec = recons.filter(r => String(r.status || '').toUpperCase() !== 'MATCHED');
    const bank = {
      reconsTotal: recons.length,
      openTotal: openRec.length,
      latestAsOf: recons.length ? String(recons[0].asOf || '?').slice(0, 10) : null,
      latestStatus: recons.length ? String(recons[0].status || '?') : null,
      latestGap: recons.length ? num(recons[0].statementBalance) - num(recons[0].ledgerBalance) : null,
    };

    db.close();
    payload = { ok: true, version: '110.0', engine: 'auto-shield', generatedAt: new Date().toISOString(), readiness: { payroll, tax, bank } };
  } catch (e) {
    payload = { ok: false, reason: String(e.message || e), readiness: null };
  }
  process.stdout.write(JSON.stringify(payload));
}
main();
