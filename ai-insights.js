/* ============================================================
   ai-insights.js — محرك الذكاء التنبؤي المحلي (الطور 3 + توسعة الطور 5)
   v111 — يعمل بعملية منفصلة مثل db-check.js:
     node --experimental-sqlite ai-insights.js <db-path>
   المخرجات: JSON واحد على stdout للبوابة (/api2/ai3).
   القواعد الثابتة:
   - قراءة فقط (readOnly) — لا يلمس البيانات أبدًا.
   - بلا إنترنت وبلا سحابة — كل الحساب محلي على الجهاز.
   - بداية باردة صادقة: إن كانت البيانات أقل من العتبة يصرّح
     النموذج بذلك وما يحتاجه، ولا يطلق أبدًا رقمًا زائفًا.
   - لا NaN ولا undefined في المخرجات إطلاقًا (دالة num()).
   ============================================================ */
'use strict';

const TH = {
  ELEV_MIN: 5,          // أقل عدد مصاعد لتفعيل نموذج الصيانة التنبؤية
  MOVE_MIN: 15,         // أقل زيارات+طوارئ لتفعيل النموذج (حركة فعلية)
  INST_MIN: 30,         // أقل عدد أقساط لتفعيل توقع التحصيل
  ANOM_MIN: 30,         // أقل سندات+قيود لتفعيل حارس الشواذ
  WINDOW_DAYS: 120,     // نافذة فحص الشواذ
  STOCK_MIN: 5,         // أقل حركات مخزون لتفعيل نموذج الصحة
  CUST_MIN: 3           // أقل عملاء لتفعيل نموذج الصحة
};

/* ---------- أدوات أمان رقمية: لا NaN إطلاقًا ---------- */
function num(x, f) { const v = Number(x); return Number.isFinite(v) ? v : (f === undefined ? 0 : f); }
function int(x, f) { const v = Math.round(num(x, f)); return v; }
function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }
function dstr(s) { if (!s) return null; const t = Date.parse(String(s)); return Number.isFinite(t) ? t : null; }
function days(a, b) { return Math.round((b - a) / 86400000); }
function today() { const d = new Date(); d.setHours(12, 0, 0, 0); return d.getTime(); }

/* ---------- قراءة جداول بأمان (جدول قد يكون فارغًا أو غائبًا) ---------- */
function rows(db, sql, p) {
  try { const st = db.prepare(sql); return (p && p.length) ? st.all.apply(st, p) : st.all.call(st); }
  catch (e) { return []; }
}

/* ============================================================
   النموذج 1 — الصيانة التنبؤية لكل مصعد
   درجة خطر 0–100 بأوزان موثقة:
   انتهاء الشهادة +35 / اقترابها (≤45ي) +25، (≤90ي) +10
   انتهاء التأمين +25 / اقترابه (≤45ي) +15
   كل طوارئ في 90 يومًا +12 (بحد أقصى 36)
   فجوة آخر زيارة منفذة: >45ي +20، >30ي +10، لا زيارات +20
   انتهاء الضمان +5
   ============================================================ */
function modelElevator(db, now) {
  const elevators = rows(db, 'SELECT id, code, building, certificateExpiry, insuranceExpiry, warrantyEnd, active, createdAt FROM Elevator');
  const visits = rows(db, "SELECT elevatorId, doneDate, status FROM Visit WHERE elevatorId IS NOT NULL");
  const emerg = rows(db, 'SELECT elevatorId, date FROM EmergencyVisit WHERE elevatorId IS NOT NULL');

  const haveElev = elevators.length, haveMove = visits.length + emerg.length;
  if (haveElev < TH.ELEV_MIN || haveMove < TH.MOVE_MIN) {
    return { id: 'elevator', icon: '🛗', title: 'الصيانة التنبؤية لكل مصعد', status: 'cold-start',
      needed: { have: { elevators: haveElev, movements: haveMove }, min: { elevators: TH.ELEV_MIN, movements: TH.MOVE_MIN },
        what: 'أدخل بيانات المصاعد الفعلية وسجل الزيارات والطوارئ من شاشات التشغيل — يبدأ النموذج تلقائيًا عند اكتمال العتبة.' } };
  }

  const nowT = now;
  const emByElev = new Map(); // عدد الطوارئ في آخر 90 يومًا
  for (const e of emerg) { const t = dstr(e.date); if (t === null) continue; if (nowT - t <= 90 * 86400000) emByElev.set(e.elevatorId, num(emByElev.get(e.elevatorId)) + 1); }
  const lastVisit = new Map(); // آخر زيارة منفذة (doneDate غير فارغ)
  for (const v of visits) { if (!v.doneDate) continue; const t = dstr(v.doneDate); if (t === null) continue; const cur = lastVisit.get(v.elevatorId); if (!cur || t > cur) lastVisit.set(v.elevatorId, t); }

  const items = [];
  for (const el of elevators) {
    if (el.active === 0 || el.active === '0' || el.active === false) continue;
    let s = 0; const f = [];
    const cert = dstr(el.certificateExpiry), ins = dstr(el.insuranceExpiry), war = dstr(el.warrantyEnd);
    if (cert !== null) { const dd = days(nowT, cert); if (dd < 0) { s += 35; f.push('الشهادة منتهية'); } else if (dd <= 45) { s += 25; f.push('الشهادة تنتهي خلال ' + dd + ' يومًا'); } else if (dd <= 90) { s += 10; f.push('الشهادة تنتهي خلال ' + dd + ' يومًا'); } }
    if (ins !== null) { const dd = days(nowT, ins); if (dd < 0) { s += 25; f.push('التأمين منتهٍ'); } else if (dd <= 45) { s += 15; f.push('التأمين ينتهي خلال ' + dd + ' يومًا'); } }
    const ne = int(emByElev.get(el.id)); if (ne > 0) { s += Math.min(36, 12 * ne); f.push(ne + ' طوارئ في 90 يومًا'); }
    const lv = lastVisit.get(el.id); const gap = lv === null ? null : days(nowT, lv);
    if (gap === null) { s += 20; f.push('لا توجد زيارة منفذة مسجلة'); } else if (gap > 45) { s += 20; f.push('آخر زيارة قبل ' + gap + ' يومًا'); } else if (gap > 30) { s += 10; f.push('آخر زيارة قبل ' + gap + ' يومًا'); }
    if (war !== null && days(nowT, war) < 0) { s += 5; f.push('الضمان منتهٍ'); }
    items.push({ code: String(el.code || el.id), building: String(el.building || '—'), score: clamp(int(s), 0, 100), factors: f });
  }
  items.sort((a, b) => b.score - a.score);
  const dist = { high: items.filter(i => i.score >= 70).length, med: items.filter(i => i.score >= 45 && i.score < 70).length, low: items.filter(i => i.score < 45).length };
  return { id: 'elevator', icon: '🛗', title: 'الصيانة التنبؤية لكل مصعد', status: 'ready',
    value: dist.high, unit: 'مصعد خطورة عالية',
    numbers: { مصاعد: items.length, 'خطورة عالية': dist.high, 'متوسطة': dist.med, 'منخفضة': dist.low },
    items: items.slice(0, 8),
    methodology: 'أوزان ثابتة موثقة: الشهادة 35، التأمين 25، الطوارئ 12 لكل حالة (بحد 36)، فجوة الزيارة 20، الضمان 5 — تظهر عوامل كل مصعد بشفافية.' };
}

/* ============================================================
   النموذج 2 — توقع التحصيل على مستوى القسط
   نسبة السداد التاريخية لكل عميل من أقساطه المدفوعة،
   وتوقع تحصيل 30 يومًا القادمة، وقائمة المخاطر الأعلى.
   ============================================================ */
function modelCollection(db, now) {
  const inst = rows(db, 'SELECT id, contractId, seq, dueDate, amount, paidAmount, status FROM Installment');
  if (inst.length < TH.INST_MIN) {
    return { id: 'collection', icon: '💰', title: 'توقع التحصيل على مستوى القسط', status: 'cold-start',
      needed: { have: { installments: inst.length }, min: { installments: TH.INST_MIN },
        what: 'أدخل العقود وولّد الأقساط وسجل السدادات الفعلية — النموذج يتعلم من سلوك السداد الحقيقي تلقائيًا.' } };
  }

  const contracts = new Map(); // contractId -> customerId
  for (const c of rows(db, 'SELECT id, customerId FROM Contract')) contracts.set(c.id, c.customerId);

  // نسبة السداد التاريخية لكل عميل
  const byCust = new Map(); // customerId -> {sum, paid}
  for (const i of inst) {
    const a = num(i.amount); if (a <= 0) continue;
    const cid = contracts.get(i.contractId); if (cid === undefined) continue;
    const b = byCust.get(cid) || { sum: 0, paid: 0 };
    b.sum += a; b.paid += (String(i.status) === 'PAID') ? Math.min(a, num(i.paidAmount, a)) : 0;
    byCust.set(cid, b);
  }
  const custRatio = new Map();
  for (const [cid, b] of byCust) if (b.sum > 0) custRatio.set(cid, clamp(b.paid / b.sum, 0.05, 1));
  let gSum = 0, gPaid = 0;
  for (const b of byCust.values()) { gSum += b.sum; gPaid += b.paid; }
  const globalRatio = gSum > 0 ? clamp(gPaid / gSum, 0.05, 1) : 0.75;

  const in30 = now + 30 * 86400000;
  let dueCount = 0, dueTotal = 0, expTotal = 0;
  const overdue = [];
  for (const i of inst) {
    if (String(i.status) === 'PAID') continue;
    const a = Math.max(0, num(i.amount) - num(i.paidAmount)); if (a <= 0) continue;
    const t = dstr(i.dueDate); if (t === null) continue;
    if (t >= now && t <= in30) { dueCount++; dueTotal += a; expTotal += a * globalRatio; }
    if (t < now) {
      const cid = contracts.get(i.contractId);
      const r = custRatio.has(cid) ? custRatio.get(cid) : null;
      const dd = days(t, now);
      overdue.push({ seq: int(i.seq), dueDate: String(i.dueDate).slice(0, 10), amount: int(a), daysOverdue: Math.max(0, dd), customerRatio: r === null ? null : int(r * 100), riskScore: a * Math.min(1, dd / 90) });
    }
  }
  overdue.sort((x, y) => y.riskScore - x.riskScore);
  for (const o of overdue) { delete o.riskScore; o.level = o.daysOverdue > 90 ? 'عالية' : o.daysOverdue > 30 ? 'متوسطة' : 'منخفضة'; }

  return { id: 'collection', icon: '💰', title: 'توقع التحصيل على مستوى القسط', status: 'ready',
    value: int(100 * expTotal / Math.max(1, dueTotal)), unit: '%',
    numbers: { 'متوقع التحصيل 30 يومًا': int(expTotal), 'مستحق 30 يومًا': int(dueTotal), 'أقساط مستحقة': dueCount, 'متأخر': overdue.length, 'إجمالي المتأخر': int(overdue.reduce((s, o) => s + o.amount, 0)), 'نسبة السداد العامة': int(globalRatio * 100) + '%' },
    items: overdue.slice(0, 8),
    methodology: 'نسبة السداد التاريخية لكل عميل من أقساطه المدفوعة (حدود 5%–100%)، والبديل النسخة العامة عند غياب التاريخ — القائمة مرتبة بالمبلغ × شدة التأخير.' };
}

/* ============================================================
   النموذج 3 — حارس شواذ القيود والسندات
   (أ) درجة z على المبلغ داخل كل نوع سند (|z|≥2.5)
   (ب) تكرار: نفس الجهة والمبلغ خلال 7 أيام
   (ج) ترحيل بساعة شاذة (قبل 6 ص أو بعد 11 م)
   (د) عدم توازن قيد (مدين ≠ دائن) — خطأ صلب دائمًا
   ============================================================ */
function modelAnomaly(db, now) {
  const since = new Date(now - TH.WINDOW_DAYS * 86400000).toISOString().slice(0, 10);
  const vch = rows(db, 'SELECT id, number, type, date, amount, partyName, createdAt FROM Voucher WHERE date >= ?', [since]);
  const lines = rows(db, 'SELECT l.id, l.entryId, l.accountId, l.debit, l.credit FROM JournalLine l JOIN JournalEntry e ON e.id = l.entryId WHERE e.date >= ?', [since]);

  if (vch.length + lines.length < TH.ANOM_MIN) {
    return { id: 'anomaly', icon: '🛡️', title: 'حارس شواذ القيود والسندات', status: 'cold-start',
      needed: { have: { vouchers: vch.length, journalLines: lines.length }, min: { total: TH.ANOM_MIN },
        what: 'سجل العمليات اليومية الفعلية (سندات قبض وصرف وقيود) — يبدأ الحارس بالفحص تلقائيًا عند اكتمال العتبة.' } };
  }

  const out = [];
  // (أ) z-score داخل كل نوع
  const byType = new Map();
  for (const v of vch) { const t = String(v.type || '?'); (byType.get(t) || byType.set(t, []).get(t)).push(num(v.amount)); }
  for (const [t, arr] of byType) {
    if (arr.length < 8) continue;
    const m = arr.reduce((a, b) => a + b, 0) / arr.length;
    const sd = Math.sqrt(arr.reduce((a, b) => a + (b - m) * (b - m), 0) / arr.length);
    if (!(sd > 0)) continue;
    for (const v of vch) { if (String(v.type || '?') !== t) continue; const z = (num(v.amount) - m) / sd; if (Math.abs(z) >= 2.5) out.push({ kind: 'مبلغ شاذ', ref: String(v.number || v.id), date: String(v.date || '').slice(0, 10), amount: int(v.amount), why: 'درجة z = ' + Number(z.toFixed(1)) + ' داخل نوع السند (' + t + ') — أكبر بكثير من نمطه المعتاد', severity: Math.abs(z) >= 4 ? 'عالية' : 'متوسطة' }); }
  }
  // (ب) تكرار نفس الجهة والمبلغ خلال 7 أيام — نافذة انزلاقية (المتجاورة لا تكفي؛ السندات المتداخلة تكسر الجوار)
  const keyed = vch.map(v => ({ k: String(v.partyName || '').trim() + '|' + num(v.amount), t: dstr(v.date), v })).filter(x => x.k !== '|' && x.t !== null).sort((a, b) => a.t - b.t);
  const seenDup = new Set();
  for (let i = 0; i < keyed.length; i++) {
    for (let j = i + 1; j < keyed.length && keyed[j].t - keyed[i].t <= 7 * 86400000; j++) {
      if (keyed[j].k === keyed[i].k && !seenDup.has(keyed[i].k)) {
        seenDup.add(keyed[i].k);
        out.push({ kind: 'تكرار محتمل', ref: String(keyed[i].v.number || keyed[i].v.id) + ' و' + String(keyed[j].v.number || keyed[j].v.id), date: String(keyed[i].v.date || '').slice(0, 10), amount: int(keyed[i].v.amount), why: 'نفس الجهة والمبلغ خلال 7 أيام — تحقق من عدم الازدواج', severity: 'متوسطة' });
        break;
      }
    }
  }
  // (ج) ساعة ترحيل شاذة
  for (const v of vch) { const t = dstr(v.createdAt); if (t === null) continue; const h = new Date(t).getHours(); if (h < 6 || h >= 23) out.push({ kind: 'توقيت شاذ', ref: String(v.number || v.id), date: String(v.date || '').slice(0, 10), amount: int(v.amount), why: 'رُحّل السند عند الساعة ' + h + ':00 — خارج ساعات العمل المعتادة', severity: 'منخفضة' }); }
  // (د) توازن القيود — خطأ صلب
  const ent = new Map();
  for (const l of lines) { const e = ent.get(l.entryId) || { d: 0, c: 0 }; e.d += num(l.debit); e.c += num(l.credit); ent.set(l.entryId, e); }
  for (const [id, e] of ent) { if (Math.abs(e.d - e.c) > 0.01) out.push({ kind: 'قيد غير متوازن', ref: String(id), date: '', amount: int(Math.abs(e.d - e.c)), why: 'مجموع المدين ' + int(e.d) + ' ≠ الدائن ' + int(e.c) + ' — يجب التصحيح قبل الإقفال', severity: 'عالية' }); }

  const order = { 'عالية': 0, 'متوسطة': 1, 'منخفضة': 2 };
  out.sort((a, b) => (order[a.severity] - order[b.severity]));
  return { id: 'anomaly', icon: '🛡️', title: 'حارس شواذ القيود والسندات', status: 'ready',
    value: out.length, unit: 'حالة للمراجعة',
    numbers: { 'سندات مفحوصة': vch.length, 'سطور قيود مفحوصة': lines.length, 'عالية': out.filter(x => x.severity === 'عالية').length, 'متوسطة': out.filter(x => x.severity === 'متوسطة').length, 'منخفضة': out.filter(x => x.severity === 'منخفضة').length },
    items: out.slice(0, 12),
    methodology: 'أربع قواعد ثابتة قابلة للتفتيش: z≥2.5 داخل نوع السند، تكرار جهة+مبلغ خلال 7 أيام، ترحيل خارج ساعات العمل، وعدم توازن القيد (خطأ صلب) — النافذة ' + TH.WINDOW_DAYS + ' يومًا.' };
}

/* ================== الرئيسية ================== */
/* ============================================================
   النموذج 4 — توقع التدفق النقدي 90 يومًا (توسعة الطور 5)
   أقساط غير مسددة مجدولة حسب الاستحقاق: متأخر، 30، 60، 90 يومًا،
   مع معامل تحصيل متوقع من نسبة السداد التاريخية العالمية.
   ============================================================ */
function modelCashflow(db, now) {
  const inst = rows(db, "SELECT dueDate, amount, status FROM Installment");
  const unpaid = inst.filter(i => String(i.status) !== 'PAID');
  if (inst.length < TH.INST_MIN) {
    return { id: 'cashflow', icon: '💵', title: 'توقع التدفق النقدي 90 يومًا', status: 'cold-start',
      needed: { have: { installments: inst.length }, min: { installments: TH.INST_MIN },
        what: 'ولّد الأقساط من العقود الفعلية — النموذج يبني التوقع من أقساط مجدولة حقيقية لا افتراضات.' } };
  }
  let paidSum = 0, totSum = 0;
  for (const i of inst) { const a = num(i.amount); if (a <= 0) continue; totSum += a; if (String(i.status) === 'PAID') paidSum += a; }
  const factor = totSum > 0 ? clamp(paidSum / totSum, 0.1, 1) : 0.5; // معامل التحصيل التاريخي
  const b = { od: 0, d30: 0, d60: 0, d90: 0 };
  const items = [];
  for (const i of unpaid) {
    const a = num(i.amount); if (a <= 0) continue;
    const t = dstr(i.dueDate); if (t === null) continue;
    const dd = days(now, t);
    if (dd < 0) { b.od += a; items.push({ due: String(i.dueDate).slice(0, 10), amount: a, bucket: 'متأخر ' + Math.abs(dd) + ' يومًا' }); }
    else if (dd <= 30) { b.d30 += a; items.push({ due: String(i.dueDate).slice(0, 10), amount: a, bucket: 'خلال 30 يومًا' }); }
    else if (dd <= 60) { b.d60 += a; items.push({ due: String(i.dueDate).slice(0, 10), amount: a, bucket: '31–60 يومًا' }); }
    else if (dd <= 90) { b.d90 += a; items.push({ due: String(i.dueDate).slice(0, 10), amount: a, bucket: '61–90 يومًا' }); }
  }
  items.sort((x, y) => Date.parse(x.due) - Date.parse(y.due));
  return { id: 'cashflow', icon: '💵', title: 'توقع التدفق النقدي 90 يومًا', status: 'ready',
    value: Math.round(b.d30 * factor), unit: 'جنيه متوقع تحصيلها خلال 30 يومًا',
    numbers: { 'متأخر': Math.round(b.od), 'خلال 30 يومًا': Math.round(b.d30), '31–60 يومًا': Math.round(b.d60), '61–90 يومًا': Math.round(b.d90), 'المتوقع 30ي': Math.round(b.d30 * factor) },
    items: items.slice(0, 8),
    methodology: 'معامل تحصيل تاريخي ' + Math.round(factor * 100) + '% (نسبة المسدد فعليًا من إجمالي الأقساط) مطبقًا على مجدول الاستحقاق — توزيع صريح لا تقدير سحابي.' };
}

/* ============================================================
   النموذج 5 — صحة المخزون وقطع الغيار (توسعة الطور 5)
   صافي الرصيد لكل صنف من حركة المخزون الفعلية مقارنة بالحد الأدنى.
   ============================================================ */
function modelStock(db, now) {
  const moves = rows(db, 'SELECT type, quantity, partId, itemName FROM StockMovement');
  if (moves.length < TH.STOCK_MIN) {
    return { id: 'stock', icon: '📦', title: 'صحة المخزون وقطع الغيار', status: 'cold-start',
      needed: { have: { movements: moves.length }, min: { movements: TH.STOCK_MIN },
        what: 'سجل حركة مخزون فعلية (إضافة وشراء وصرف) من شاشات المخزون — النموذج يحسب الرصيد من الحركة الحقيقية.' } };
  }
  const parts = rows(db, 'SELECT id, code, name, minStock FROM Part');
  const net = new Map(); // partId أو اسم الصنف -> {in, out, name}
  const isInflow = (t) => /in|إض|شراء|مرتج|عود/i.test(String(t || ''));
  for (const m of moves) {
    const key = m.partId !== null && m.partId !== undefined ? 'p:' + m.partId : 'n:' + String(m.itemName || '?');
    const rec = net.get(key) || { in: 0, out: 0, name: String(m.itemName || 'صنف') };
    const q = Math.abs(num(m.quantity));
    if (isInflow(m.type)) rec.in += q; else rec.out += q;
    net.set(key, rec);
  }
  const partById = new Map(parts.map(p => ['p:' + p.id, p]));
  const short = [], noMove = [];
  for (const [key, rec] of net) {
    const p = partById.get(key);
    const stk = Math.round(rec.in - rec.out), minS = p ? int(p.minStock) : 0;
    const name = p ? String(p.name || p.code || rec.name) : rec.name;
    if (minS > 0 && stk <= minS) short.push({ name, stock: stk, min: minS });
    else if (minS === 0 && !partById.has(key)) noMove.push(name);
  }
  for (const p of parts) {
    const key = 'p:' + p.id;
    if (!net.has(key) && int(p.minStock) > 0) noMove.push(String(p.name || p.code));
  }
  short.sort((a, b2) => (b2.min - b2.stock) - (a.min - a.stock));
  return { id: 'stock', icon: '📦', title: 'صحة المخزون وقطع الغيار', status: 'ready',
    value: short.length, unit: 'صنف عند أو تحت الحد الأدنى',
    numbers: { 'حركات مسجلة': moves.length, 'أصناف بها حركة': net.size, 'تحت الحد الأدنى': short.length, 'بدون أي حركة': noMove.length },
    items: short.slice(0, 8).map(s => ({ name: s.name, stock: s.stock, min: s.min })),
    methodology: 'الرصيد = مجموع الداخل − مجموع الخارج من حركة المخزون الفعلية، مقارنة بالحد الأدنى المثبت لكل صنف — بلا افتراض تسعير.' };
}

/* ============================================================
   النموذج 6 — صحة العملاء (توسعة الطور 5)
   درجة 0–100 لكل عميل: سداده التاريخي، أقساط متأخرة، طوارئ مصاعده، عقد سارٍ.
   ============================================================ */
function modelCustomers(db, now) {
  const custs = rows(db, 'SELECT id, name FROM Customer');
  if (custs.length < TH.CUST_MIN) {
    return { id: 'customers', icon: '🤝', title: 'صحة العملاء وولاؤهم', status: 'cold-start',
      needed: { have: { customers: custs.length }, min: { customers: TH.CUST_MIN },
        what: 'أدخل عملاء فعليين وعقودهم وسلوك السداد — النموذج يقيس من العلاقة الحقيقية لا من الأسماء فقط.' } };
  }
  const c2e = new Map(); // contractId -> customerId
  for (const c of rows(db, 'SELECT id, customerId FROM Contract')) c2e.set(c.id, c.customerId);
  const pay = new Map(), overdue = new Map();
  for (const i of rows(db, 'SELECT id, contractId, dueDate, amount, paidAmount, status FROM Installment')) {
    const cid = c2e.get(i.contractId); if (cid === undefined) continue;
    const a = num(i.amount); if (a <= 0) continue;
    const rec = pay.get(cid) || { sum: 0, paid: 0, od: 0 };
    rec.sum += a;
    if (String(i.status) === 'PAID') rec.paid += Math.min(a, num(i.paidAmount, a));
    else { const t = dstr(i.dueDate); if (t !== null && days(now, t) < 0) rec.od++; }
    pay.set(cid, rec);
  }
  const elevCust = new Map(); // elevatorId -> customerId
  for (const e of rows(db, 'SELECT id, customerId FROM Elevator WHERE customerId IS NOT NULL')) elevCust.set(e.id, e.customerId);
  const emByCust = new Map();
  for (const em of rows(db, 'SELECT elevatorId, date FROM EmergencyVisit')) {
    const cid = elevCust.get(em.elevatorId); if (cid === undefined) continue;
    const t = dstr(em.date); if (t === null || now - t > 90 * 86400000) continue;
    emByCust.set(cid, num(emByCust.get(cid)) + 1);
  }
  const activeCust = new Set();
  for (const c of rows(db, 'SELECT id, customerId, active, status FROM Contract')) {
    if ((c.active === 0 || c.active === '0') || String(c.status || '').toUpperCase() === 'TERMINATED') continue;
    if (c.customerId !== null && c.customerId !== undefined) activeCust.add(c.customerId);
  }
  const items = [];
  for (const c of custs) {
    const r = pay.get(c.id) || { sum: 0, paid: 0, od: 0 };
    let s = 60; const f = [];
    if (r.sum > 0) { const ratio = clamp(r.paid / r.sum, 0, 1); s += Math.round(ratio * 30) - 15; f.push('سداد تاريخي ' + Math.round(ratio * 100) + '%'); }
    if (r.od > 0) { s += Math.min(30, r.od * 5); f.push(r.od + ' قسط متأخر'); }
    const ne = int(emByCust.get(c.id)); if (ne > 0) { s += Math.min(30, ne * 10); f.push(ne + ' طوارئ في 90 يومًا'); }
    if (activeCust.has(c.id)) s += 10; else { s -= 20; f.push('لا عقد سارٍ'); }
    items.push({ name: String(c.name || 'عميل ' + c.id), score: clamp(int(s), 0, 100), factors: f });
  }
  items.sort((a, b2) => a.score - b2.score);
  const risky = items.filter(i => i.score < 50).length;
  return { id: 'customers', icon: '🤝', title: 'صحة العملاء وولاؤهم', status: 'ready',
    value: risky, unit: 'عميل بدرجة خطورة عالية',
    numbers: { 'عملاء': items.length, 'خطورة عالية': risky, 'متوسطة': items.filter(i => i.score >= 50 && i.score < 75).length, 'سليم': items.filter(i => i.score >= 75).length },
    items: items.slice(0, 8),
    methodology: 'قاعدة ثابتة: أساس 60، السداد التاريخي ±15 وفق النسبة، كل قسط متأخر +5 (بحد 30)، كل طوارئ 90 يومًا +10 (بحد 30)، عقد سارٍ +10 — تظهر عوامل كل عميل بشفافية.' };
}

function main() {
  let payload;
  const dbPath = process.argv[2];
  try {
    if (!dbPath) throw new Error('no db path');
    const { DatabaseSync } = require('node:sqlite');
    const db = new DatabaseSync(dbPath, { readOnly: true });
    const now = today();
    const models = [modelElevator(db, now), modelCollection(db, now), modelAnomaly(db, now), modelCashflow(db, now), modelStock(db, now), modelCustomers(db, now)];
    db.close();
    payload = { ok: true, version: '116.0', engine: 'ai-insights', generatedAt: new Date().toISOString(), models };
  } catch (e) {
    payload = { ok: false, reason: String(e.message || e), models: [] };
  }
  process.stdout.write(JSON.stringify(payload));
}
main();
