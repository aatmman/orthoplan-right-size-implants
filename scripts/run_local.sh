#!/usr/bin/env bash
# Run the whole OrthoPlan app on this Mac (no internet servers needed, except the AI chat which uses Groq/Gemini keys
# from .env if present). Press Ctrl+C in this window to stop everything.
#
#   1) Geometry + sizing service (Python, core/)       http://127.0.0.1:8011
#   2) X-ray -> 3D model service (Python, PyTorch)     http://127.0.0.1:7861
#   3) Backend API + database (Node)                   http://127.0.0.1:4100
#   4) Website (React)                                 http://localhost:5176   <- open this
set -uo pipefail
# Database: by default this local run uses its own SQLite file (data/platform.db), so it works offline and never
# clashes with the deployed site. Add --cloud to use the shared Supabase database instead (needs SUPABASE_URL and
# SUPABASE_SERVICE_KEY in .env, and the deployed Render backend should not be in use at the same time).
DB_MODE=local
[ "${1:-}" = "--cloud" ] && DB_MODE=supabase
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
LOG="$ROOT/logs"; mkdir -p "$LOG"
cd "$ROOT"

busy() { lsof -nP -iTCP:"$1" -sTCP:LISTEN >/dev/null 2>&1; }
for p in 8011 7861 4100 5176; do
  if busy $p; then echo "Port $p is already in use. Close the other program (or an old run of this script) first."; exit 1; fi
done

# Always repack (takes a few seconds) so the model service matches the latest code in deploy/model-service + ml/.
.venv-ml/bin/python deploy/model-service/build_bundle.py > "$LOG/build.log" 2>&1 || { echo "Packing the model service failed, see logs/build.log"; exit 1; }

PIDS=()
cleanup() { [ -n "${CLEANED:-}" ] && return; CLEANED=1; echo; echo "Stopping..."; kill "${PIDS[@]}" 2>/dev/null; wait 2>/dev/null; echo "Stopped."; }
trap cleanup EXIT
trap 'exit 0' INT TERM

echo "[1/4] Geometry service..."
.venv/bin/python -m uvicorn core.api:app --host 127.0.0.1 --port 8011 > "$LOG/geometry.log" 2>&1 & PIDS+=($!)

echo "[2/4] X-ray -> 3D model service..."
KEYFILE="$ROOT/.model_service_key"   # same key as scripts/serve_models_online.sh, so both can share the model service
[ -s "$KEYFILE" ] || { openssl rand -hex 24 > "$KEYFILE"; chmod 600 "$KEYFILE"; }
KEY="$(cat "$KEYFILE")"
( cd dist/model-service && SPACE_API_KEY="$KEY" exec "$ROOT/.venv-ml/bin/python" -m uvicorn app:app --host 127.0.0.1 --port 7861 ) > "$LOG/models.log" 2>&1 & PIDS+=($!)

echo "[3/4] Backend..."
( cd backend && DB_MODE="$DB_MODE" PORT=4100 GEOMETRY_URL=http://127.0.0.1:8011 MODEL_SERVICE_URL=http://127.0.0.1:7861 MODEL_SERVICE_KEY="$KEY" exec node src/start.js ) > "$LOG/backend.log" 2>&1 & PIDS+=($!)

echo "[4/4] Website..."
API_TARGET=http://127.0.0.1:4100 npm --prefix frontend run dev -- --port 5176 --strictPort > "$LOG/frontend.log" 2>&1 & PIDS+=($!)

ok() { curl -fs "$1" >/dev/null 2>&1; }
for i in $(seq 1 60); do
  ok http://127.0.0.1:8011/health && ok http://127.0.0.1:7861/health && ok http://127.0.0.1:4100/api/health && ok http://localhost:5176 && break
  sleep 1
done
echo
for x in "Geometry|http://127.0.0.1:8011/health" "3D models|http://127.0.0.1:7861/health" "Backend|http://127.0.0.1:4100/api/health" "Website|http://localhost:5176"; do
  n=${x%%|*}; u=${x#*|}; if ok "$u"; then echo "  OK    $n"; else echo "  NOT READY  $n  (see logs/)"; fi
done
echo
echo "Open http://localhost:5176  ·  sign in: surgeon@metro.demo / Demo@1234"
echo "Keep this window open. Ctrl+C stops everything."
open http://localhost:5176 2>/dev/null || true
wait
