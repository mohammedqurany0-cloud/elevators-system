# PATCH-NOTES v130.0 — الأتمتة الكاملة للمؤشرات (سجل التغييرات الدقيق)

**التاريخ:** 2026-12-10 | **الأساس:** v129.2 (e8a7f8aa / 65e58647 / 36dc4cde) | **المبدأ:** لا حذف — إضافة وتصحيح فقط.

هذه الوثيقة تسجل **كل تغيير v130** على الملفات الكبيرة المسلّم عبر `elevators-system-v130.zip`، بحيث يمكن تطبيقها يدويًا على أي نسخة v129.2 سليمة. الملف الجديد `indicators-auto.js` موجود كاملًا في الريبو (6 أجزاء مُثبتة — `node reassemble.mjs --build`).

## 1) الملف الجديد: indicators-auto.js — 69,546 بايت — SHA1 `e1963fc3f3cadf72f8e3cc422be6344674ee8b08`

محرك الأتمتة الكاملة: كتالوج 44 مؤشرًا (13 بنك دولي/WGI + 5 داخلي + 26 تقدير آلي)، إجراءات `cycle/one/history/toggle/status`، احترام اليدوي (hold 30 يومًا + manual-only لكل مؤشر + إيقاف إجمالي)، استيراد تاريخي سنوي 2000..2026، تمهيد تاريخي ذاتي للمحددات (12 شهرًا في طلب واحد)، كتابة `source='AUTO'` بلا حذف أبدًا، حالة في `Setting` (riskAutoLast:*) وفي `logs/indicators-auto-state.json`.

## 2) gateway.js — 320,690 بايت — SHA1 `aa1f72a8e61182fc1d5e07e08e720f58a3a4faee` (4 تعديلات على أساس v129.2)

- **(أ) السطر 60:** `const VERSION = '130.0';` مع تعليق v130.
- **(ب) بعد `scheduleExec();` مباشرة (سطر ~1256):** استدعاء `scheduleRiskAuto();` ثم كتلة v130 كاملة قبل تعليق v120: الثوابت `RISK_AUTO_USER` / `RISK_AUTO_STATE_FILE`، `riskAutoRunning`، `riskAutoReadStateFile()` (قراءة ملف الحالة)، `riskAutoCycle(trigger)` (تعبئة حية عبر indFill ثم `runEngine('indicators-auto.js', [DB_PATH, 'cycle', ...])` بمهلة 170 ثانية وتحديث `loopsState.riskAuto` وتدقيق `risk_auto_cycle`)، و`scheduleRiskAuto()` (أول دورة بعد 90 ثانية ثم كل 60 دقيقة).
- **(ج) بعد نقطة `/api2/indicators/health` (سطر ~3448):** تعريف `readBody(rq)` (قراءة جسم POST آمنة بسقف 64KB) ثم 4 نقاط محمية بصلاحية `ind.fill`:
  - `GET /api2/risk-auto/status` — من ملف الحالة ثم المحرك عند الحاجة.
  - `POST /api2/risk-auto/run` — دورة كاملة أو مؤشر واحد `{code, force}`.
  - `POST /api2/risk-auto/toggle` — `{global?, code?, on, holdDays?}`.
  - `POST /api2/risk-auto/history` — استيراد السلاسل السنوية `{code?, force?}`.
  كل نقطة تُدقق بصلاحية `ind.fill` وتُسجل في `gateway-audit.log` (`risk_auto_run/one/toggle/history`).

## 3) enhance.js — 314,463 بايت — SHA1 `56d214df5c9bc4a5e58e02a16c3caeafe53d2528` (تعديلان)

- **(أ) مصفوفة تبويبات لوحة المؤشرات (سطر ~1220):** إضافة `['auto', '⚙️ الأتمتة الكاملة (v130)']`.
- **(ب) قبل `renderMode` (سطر ~1372):** دالة `renderAuto()` كاملة — KPIs (المؤشرات/بقيم آلية/نجح-تعذر/الحالة الإجمالية/يدوي فقط)، أزرار «شغّل الدورة الآن» و«إيقاف/استئناف الأتمتة» و«استيراد التاريخ الكامل (2000..2026)»، جدول 44 مؤشرًا (الكود/الاسم/الفئة/الطريقة/آخر قيمة/التفصيل/آخر تشغيل/يدوي؟/زر تبديل لكل سطر عبر `/api2/risk-auto/toggle`)، وتحديث `renderMode` لاستدعائها عند `mode === 'auto'`.

## 4) db-write.js — 102,892 بايت — SHA1 `bf2e2b0fe1abda09e1cad05ecb77f394e4bc59a5` (إصلاح خطأ واحد)

- **إصلاح `riskCatalog/setVal` (سطر ~627):** كان `INSERT INTO RiskIndicatorValue (id, indicatorId, value, date, note, createdAt)` **بلا عمود `source`** بينما مخطط القاعدة الفعلي يفرض `source NOT NULL` — أي أن كل كتابة عبر الزر كانت تفشل بـ «NOT NULL constraint failed» (خطأ إنتاجي حقيقي في v124). أصبح الإدراج بأعمدة سبعة مع `src = String(a.source || 'MANUAL').slice(0, 20)` والافتراضي «البوابة v130».

## 5) جدول البصمات المرجعي (v130 النهائي)

| الملف | بايت | git-blob SHA1 |
|---|---|---|
| indicators-auto.js | 69,546 | `e1963fc3f3cadf72f8e3cc422be6344674ee8b08` |
| gateway.js | 320,690 | `aa1f72a8e61182fc1d5e07e08e720f58a3a4faee` |
| enhance.js | 314,463 | `56d214df5c9bc4a5e58e02a16c3caeafe53d2528` |
| db-write.js | 102,892 | `bf2e2b0fe1abda09e1cad05ecb77f394e4bc59a5` |
| manifest.json | (انظر الملف) | — يُتحقق منه ذاتيًا عبر reassemble |

**الاختبار الحي المثبت (قاعدة اختبار فعلية):** دورة كاملة 39/44 قيمة مكتوبة؛ احترام اليدوي (manual-hold عند إدخال يدوي بعمر 0 يوم)؛ التخطي manual-only؛ `force=true` يتجاوز؛ استيراد تاريخ POL_STAB = 25 نقطة (2000..2025) من WGI؛ تبويب الواجهة؛ إقلاع البوابة v130.0 سليم.
