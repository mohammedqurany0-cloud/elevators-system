#!/bin/bash
# ===== نظام المصاعد v107 — مشغّل macOS / Linux =====
# الحزمة مكتملة وجاهزة: تطبيق مبني + قاعدة بيانات + بوابة أمان.
# يتطلب Node.js 20+ مثبتًا على الجهاز (المستخدمون على Windows لا يحتاجون هذا الملف).
set -e
ROOT="$(cd "$(dirname "$0")" && pwd)"

# قاعدة البيانات: نسخة محلية أول مرة ثم بياناتك الدائمة
mkdir -p "$ROOT/logs" "$ROOT/db/backups"
if [ ! -f "$ROOT/db/custom.db" ]; then
  cp "$ROOT/db/custom.db.default" "$ROOT/db/custom.db"
fi
export DATABASE_URL="file:$ROOT/db/custom.db"
export PORT="${PORT:-3000}"

echo "[1/2] Starting the security gateway (login + protection + self-repair)..."
echo "      Login: admin / admin123 (change it immediately from Settings)"
echo "[2/2] Gateway listens on http://localhost:$PORT — the app server runs internally on 4310."
echo "      Logs: logs/gateway.log — security events: logs/gateway-audit.log"
exec node "$ROOT/gateway.js"
