#!/usr/bin/env node
/* reassemble.mjs — عدة التحقق البتّي لتصدير elevators-system (v131)
   الاستخدام:
     node reassemble.mjs            ← فحص: يتحقق من كل ملف في manifest.files (بصمة git-blob SHA1)
                                       ويبني ما ينقصه من manifest.partsKit عند توفر الأجزاء
     node reassemble.mjs --build    ← بناء: يكتب الملفات المفقودة من الأجزاء (إن كانت مكتملة)
     node reassemble.mjs --list     ← عرض جدول الملفات والأجزاء دون فحص
   المتطلب: Node.js 18+ — يعمل من جذر المستودع.
   المنطق:
     - الملفات الموجودة محليًا تُفحص بالبصمة (القرص هو الحقيقة المطلقة).
     - الملفات المفقودة ذات partsKit تُبنى من الأجزاء وتُفحص بعد البناء.
     - الملفات المفقودة بلا أجزاء (تُسلّم عبر حزمة v131 ZIP) تُعلَّم تحذيرًا لا فشلًا. */
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
const blob = (data) => {
  const h = createHash('sha1');
  h.update(`blob ${data.length}\0`);
  h.update(data);
  return h.digest('hex');
};

const manifest = JSON.parse(readFileSync('manifest.json', 'utf8'));
const files = manifest.files || [];
const partsKit = manifest.partsKit || {};
const BUILD = process.argv.includes('--build');
if (process.argv.includes('--list')) {
  for (const f of files) console.log(`${f.bytes}\t${f.blobSha1}\t${f.path}`);
  for (const [t, meta] of Object.entries(partsKit)) console.log(`parts: ${t} × ${meta.parts.length}`);
  process.exit(0);
}
let fail = 0, okc = 0, built = 0, pkg = 0;
for (const f of files) {
  if (existsSync(f.path)) {
    const data = readFileSync(f.path);
    if (data.length !== f.bytes || blob(data) !== f.blobSha1) { console.error(`✗ غير مطابق: ${f.path} (${data.length}/${f.bytes} بايت، بصمة ${blob(data).slice(0, 12)} ≠ ${f.blobSha1.slice(0, 12)})`); fail++; continue; }
    okc++;
    console.log(`✓ ${f.path} — ${f.bytes} بايت`);
    continue;
  }
  const kit = partsKit[f.path];
  if (kit && kit.parts) {
    try {
      const data = Buffer.concat(kit.parts.map((p) => readFileSync(p.part)));
      if (data.length !== f.bytes || blob(data) !== f.blobSha1) { console.error(`✗ الأجزاء لا تعيد ${f.path} بدقة (حجم ${data.length}/${f.bytes})`); fail++; continue; }
      if (BUILD) writeFileSync(f.path, data);
      built++;
      console.log(`${BUILD ? '🔨 بُني وأُثبت' : '🧩 قابل للبناء من الأجزاء'}: ${f.path} — ${f.bytes} بايت — بصمة مطابقة ${f.blobSha1.slice(0, 12)}…`);
    } catch (e) { console.error(`✗ فشل بناء ${f.path} من الأجزاء: ${e.message}`); fail++; }
    continue;
  }
  pkg++;
  console.log(`📦 يُسلَّم عبر حزمة v131 (غير مطلوب في الريبو): ${f.path} — ${f.bytes} بايت`);
}
console.log('—'.repeat(50));
console.log(`النتيجة: ${okc} ملف مطابق ✓ | ${built} من الأجزاء 🧩 | ${pkg} عبر الحزمة 📦 | ${fail} فاشل ✗`);
process.exit(fail > 0 ? 1 : 0);
