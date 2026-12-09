/* فحص سلامة قاعدة البيانات SQLite (يُستدعى من gateway.js بعملية منفصلة)
   الاستخدام: node --experimental-sqlite db-check.js <path-to-db>
   المخرجات: JSON في stdout: {"ok":true,"tables":N,"integrity":"ok"} أو {"ok":false,"reason":"..."} */
'use strict';
try {
  const { DatabaseSync } = require('node:sqlite');
  const dbPath = process.argv[2];
  if (!dbPath) { console.log(JSON.stringify({ ok: false, reason: 'no path' })); process.exit(0); }
  const db = new DatabaseSync(dbPath, { readOnly: true });
  const row = db.prepare('PRAGMA integrity_check').get();
  const tables = db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").get();
  let users = null;
  try { users = db.prepare('SELECT COUNT(*) AS n FROM User').get().n; } catch (e) { users = null; }
  const integrity = row ? (row.integrity_check || row[Object.keys(row)[0]] || 'unknown') : 'unknown';
  db.close();
  console.log(JSON.stringify({ ok: integrity === 'ok', integrity, tables: tables ? tables.n : null, users }));
} catch (e) {
  console.log(JSON.stringify({ ok: false, reason: String(e.message || e) }));
}
