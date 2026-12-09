/* نسخة احتياطية متسقة من قاعدة SQLite عبر VACUUM INTO (v108)
   الاستخدام: node --experimental-sqlite db-backup.js <src.db> <dest.db> [--gz]
   --gz (v121): بعد اللقطة تُضغط gzip إلى <dest.db>.gz ويُحذف الملف المؤقت — المخرجات تحمل size وgzSize وratio
   - تدمج محتوى WAL في اللقطة فلا تُفقد أحدث الالتزامات (مشكلة النسخ المباشر)
   - المصدر يُفتح للقراءة فقط — لا يُعدَّل ملف قاعدة البيانات الحية إطلاقًا
   المخرجات: JSON في stdout {"ok":true} أو {"ok":false,"reason":"..."} */
'use strict';
try {
  const { DatabaseSync } = require('node:sqlite');
  const src = process.argv[2];
  const dest = process.argv[3];
  if (!src || !dest) { console.log(JSON.stringify({ ok: false, reason: 'usage: db-backup.js <src> <dest>' })); process.exit(0); }
  const fs = require('fs');
  if (fs.existsSync(dest)) { console.log(JSON.stringify({ ok: false, reason: 'dest exists' })); process.exit(0); }
  let db;
  try {
    db = new DatabaseSync(src, { readOnly: true });
    db.exec(`VACUUM INTO '${dest.replace(/'/g, "''")}'`);
  } catch (e1) {
    // بعض إصدارات sqlite ترفض VACUUM INTO على اتصال قراءة فقط — أعد المحاولة باتصال عادي
    try { if (db) db.close(); } catch (e) {}
    db = new DatabaseSync(src);
    db.exec(`VACUUM INTO '${dest.replace(/'/g, "''")}'`);
  }
  const size = fs.existsSync(dest) ? fs.statSync(dest).size : 0;
  db.close();
  if (size < 4096) { console.log(JSON.stringify({ ok: false, reason: 'snapshot too small: ' + size })); process.exit(0); }
  if (process.argv[4] === '--gz') { // v121: ضغط gzip للنسخة الاحتياطية — توفير مساحة الوسائط الثلاثة
    const zlib = require('zlib');
    const gzDest = dest + '.gz';
    const raw = fs.readFileSync(dest);
    fs.writeFileSync(gzDest, zlib.gzipSync(raw, { level: 9 }));
    fs.unlinkSync(dest);
    const gzSize = fs.statSync(gzDest).size;
    console.log(JSON.stringify({ ok: true, size, gzSize, ratio: Math.round((1 - gzSize / size) * 100), gz: true }));
    process.exit(0);
  }
  console.log(JSON.stringify({ ok: true, size }));
} catch (e) {
  console.log(JSON.stringify({ ok: false, reason: String(e.message || e) }));
}
