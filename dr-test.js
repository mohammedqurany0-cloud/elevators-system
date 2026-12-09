/* ============================================================
   dr-test.js — اختبار الكارثة الفعلي (الطور 4: المخرج الحاكم)
   الاستخدام: node --experimental-sqlite dr-test.js <db-path> <backupsDir> <outJsonPath>
   ما يفعله فعليًا:
   1) يلتقط أحدث نسخة احتياطية من مجلد النسخ (حسب زمن التعديل)
   2) يستعيدها إلى ملف استعادة مؤقت ويقيس زمن الاستعادة
   3) يفحص سلامة النسخة المستعادة (PRAGMA integrity_check) ويعدّ سجلات الجداول الحرجة
   4) يحسب RTO الفعلي (استعادة + تحقق) ويكتب تقرير JSON دائمًا
   لا يلمس قاعدة الإنتاج إطلاقًا — الاستعادة في ملف منفصل ثم يُحذف بعد التحقق
   ============================================================ */
'use strict';
const fs = require('fs');
const path = require('path');

function rows(db, sql) {
  try { return db.prepare(sql).all.call(db.prepare(sql)); } catch (e) { return []; }
}

function main() {
  const dbPath = process.argv[2], backupsDir = process.argv[3], outPath = process.argv[4];
  const report = { ok: false, at: new Date().toISOString(), rtoSeconds: null, backupUsed: null, backupAgeHours: null, integrity: null, tables: {}, reason: null };
  try {
    if (!backupsDir || !fs.existsSync(backupsDir)) throw new Error('مجلد النسخ الاحتياطية غير موجود');
    const cands = fs.readdirSync(backupsDir).filter(f => f.endsWith('.db') && !f.startsWith('dr-test'))
      .map(f => ({ f, m: fs.statSync(path.join(backupsDir, f)).mtimeMs })).sort((a, b) => b.m - a.m);
    if (!cands.length) throw new Error('لا توجد نسخة احتياطية واحدة للاختبار — شغّل النسخ أولًا');
    const src = path.join(backupsDir, cands[0].f);
    report.backupUsed = cands[0].f;
    report.backupAgeHours = Math.round((Date.now() - cands[0].m) / 3600000 * 10) / 10;

    const t0 = Date.now();
    const tmp = path.join(path.dirname(dbPath), 'dr-test-restore.db');
    try { if (fs.existsSync(tmp)) fs.unlinkSync(tmp); } catch (e) {}
    fs.copyFileSync(src, tmp); // الاستعادة نفسها: نسخة متسقة (VACUUM INTO) تُنسخ كما هي
    const restoreMs = Date.now() - t0;

    const { DatabaseSync } = require('node:sqlite');
    const db = new DatabaseSync(tmp, { readOnly: true });
    const ic = db.prepare('PRAGMA integrity_check').get();
    report.integrity = ic ? String(ic.integrity_check || Object.values(ic)[0]) : 'unknown';
    for (const t of ['User', 'Customer', 'Contract', 'Elevator', 'Installment', 'Voucher', 'JournalEntry', 'JournalLine']) {
      report.tables[t] = rows(db, 'SELECT COUNT(*) AS n FROM ' + t).length ? db.prepare('SELECT COUNT(*) AS n FROM ' + t).get().n : 0;
    }
    db.close();
    try { fs.unlinkSync(tmp); } catch (e) {}

    report.restoreSeconds = Math.round(restoreMs / 100) / 10;
    report.rtoSeconds = Math.round((Date.now() - t0) / 100) / 10;
    report.ok = report.integrity === 'ok';
    report.target = 'RTO ≤ ساعتين (7200 ثانية)';
    report.passed = report.ok && report.rtoSeconds <= 7200;
  } catch (e) {
    report.reason = String(e.message || e);
  }
  try { fs.writeFileSync(outPath, JSON.stringify(report, null, 2)); } catch (e) {}
  process.stdout.write(JSON.stringify(report));
}
main();
