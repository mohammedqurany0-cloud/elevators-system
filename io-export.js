/* ============================================================
   io-export.js — محرك القراءة الشامل لكل الجداول (v113: data-io)
   الاستخدام:
     node --experimental-sqlite io-export.js <db> tables
     node --experimental-sqlite io-export.js <db> rows '<json {table, cap?}>'
   قراءة فقط — يستبعد جداول النظام الحساسة (AuthSession) تلقائيًا من العرض.
   ============================================================ */
'use strict';
function main() {
  let payload;
  try {
    const dbPath = process.argv[2], mode = String(process.argv[3] || 'tables'), argsJson = String(process.argv[4] || '{}');
    let a; try { a = JSON.parse(argsJson); } catch (e) { a = {}; }
    const { DatabaseSync } = require('node:sqlite');
    const db = new DatabaseSync(dbPath, { readOnly: true });
    if (mode === 'tables') {
      const t = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_prisma%'").all();
      const hidden = new Set(['AuthSession']);
      const tables = [];
      for (const r of t) {
        if (hidden.has(r.name)) continue;
        let n = 0;
        try { n = db.prepare('SELECT COUNT(*) AS c FROM "' + r.name.replace(/"/g, '') + '"').get().c; } catch (e) { n = -1; }
        tables.push({ name: r.name, count: n });
      }
      db.close();
      payload = { ok: true, tables, at: new Date().toISOString() };
    } else if (mode === 'rows') {
      const name = String(a.table || '');
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name) || name === 'AuthSession') throw new Error('اسم جدول غير صالح');
      const exists = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name = ?").get(name);
      if (!exists) throw new Error('جدول غير موجود: ' + name);
      const cap = Math.min(50000, Math.max(1, Number(a.cap) || 50000));
      const cols = db.prepare('PRAGMA table_info("' + name + '")').all().map(c => c.name);
      const rows = db.prepare('SELECT * FROM "' + name + '" LIMIT ' + cap).all();
      db.close();
      payload = { ok: true, table: name, cols, count: rows.length, truncated: rows.length >= cap, rows };
    } else {
      db.close();
      throw new Error('وضع غير معروف');
    }
  } catch (e) { payload = { ok: false, reason: String(e.message || e) }; }
  process.stdout.write(JSON.stringify(payload));
}
main();
