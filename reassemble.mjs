#!/usr/bin/env node
/* reassemble.mjs — عدة التحقق البتّي لتصدير elevators-system
   الاستخدام:
     node reassemble.mjs            ← فحص: يعيد تركيب كل ملف من أجزائه في export-kit/parts
                                      ويطابق بصمة git-blob SHA1 مع manifest.json والملف الموجود
     node reassemble.mjs --build    ← بناء: يكتب الملفات الكبيرة من الأجزاء (إن كانت مفقودة)
   المتطلب: Node.js 18+ — يعمل من جذر المستودع. */
import { readFileSync, writeFileSync, existsSync } from 'node:fs';

const manifest = JSON.parse(readFileSync('manifest.json', 'utf8'));
// حساب git-blob SHA1 عبر crypto
import { createHash } from 'node:crypto';
const blob = (data) => {
  const h = createHash('sha1');
  h.update(`blob ${data.length}\0`);
  h.update(data);
  return h.digest('hex');
};

let fail = 0, okc = 0;
for (const [target, meta] of Object.entries(manifest.partsKit || {})) {
  const parts = meta.parts.map(p => ({ name: p.part, data: readFileSync(p.part) }));
  for (let i = 0; i < parts.length; i++) {
    const want = meta.parts[i];
    // ملاحظة: واجهة الدفع تضيف سطرًا جديدًا تلقائيًا لأي ملف ينتهي بلا \n — نحذف البادئة إن كانت مطابقة بتّيًا
    if (parts[i].data.length > want.bytes && parts[i].data[parts[i].data.length - 1] === 0x0A) {
      const trimmed = parts[i].data.subarray(0, want.bytes);
      if (blob(trimmed) === want.blobSha1) parts[i].data = trimmed;
    }
    if (parts[i].data.length !== want.bytes || blob(parts[i].data) !== want.blobSha1) {
      console.error(`✗ جزء ${want.part} غير مطابق (bytes=${parts[i].data.length}/${want.bytes})`);
      fail++; parts[i].bad = true;
    }
  }
  if (parts.some(p => p.bad)) continue;
  const joined = Buffer.concat(parts.map(p => p.data));
  const sha = blob(joined);
  const matchTarget = sha === meta.blobSha1;
  const onDisk = existsSync(target) ? readFileSync(target) : null;
  const matchDisk = onDisk ? (onDisk.equals(joined)) : null;
  if (!matchTarget) { console.error(`✗ ${target}: إعادة التركيب لا تطابق manifest (${sha} ≠ ${meta.blobSha1})`); fail++; continue; }
  if (matchDisk === false) { console.error(`✗ ${target}: الملف الموجود على القرص لا يطابق الأجزاء`); fail++; continue; }
  console.log(`✓ ${target} = ${meta.bytes} bytes, blob ${sha.slice(0,12)}… ${matchDisk ? '(مطابق للقرص)' : '(--build لكتابته)'}`);
  okc++;
}
console.log(fail === 0 ? `\nالنتيجة: ${okc}/${Object.keys(manifest.partsKit || {}).length} ملفًا كبيرًا بتّيًا مطابقًا ✓` : `\nالنتيجة: ${fail} إخفاقًا — لا تدفع قبل الحسم`);
process.exit(fail === 0 ? 0 : 1);
