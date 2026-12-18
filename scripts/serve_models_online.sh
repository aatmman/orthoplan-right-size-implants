#!/usr/bin/env bash
# Put this Mac's X-ray -> 3D model service online for the deployed website (Vercel -> Render -> this Mac).
#
# What it does:
#   1) starts the model service on this Mac (port 7861), unless it is already running with the same key
#   2) keeps the Mac awake (caffeinate) while this window is open
#   3) opens a free Cloudflare "quick tunnel" (a public https address that forwards to port 7861)
#   4) writes that address + the access key into Supabase (table app_config); the Render backend reads it
#      within ~20 seconds, so there is nothing to copy by hand, even when the address changes
#   5) checks the tunnel every 30 s and reopens it if it drops
# Ctrl+C stops it and marks the model service offline.
#
# Needs: SUPABASE_URL and SUPABASE_SERVICE_KEY in the project's .env (same values as on Render),
#        and cloudflared (install once: brew install cloudflared).
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
LOG="$ROOT/logs"; mkdir -p "$LOG"
PORT="${MODEL_PORT:-7861}"
cd "$ROOT"

envval() { [ -f "$ROOT/.env" ] && grep -E "^$1=" "$ROOT/.env" | tail -1 | cut -d= -f2- | sed -e 's/^"//' -e 's/"$//' -e "s/^'//" -e "s/'$//"; }
SB_URL="${SUPABASE_URL:-$(envval SUPABASE_URL)}"; SB_URL="${SB_URL%/}"
SB_KEY="${SUPABASE_SERVICE_KEY:-$(envval SUPABASE_SERVICE_KEY)}"
if [ -z "$SB_URL" ] || [ -z "$SB_KEY" ]; then
  echo "Add SUPABASE_URL and SUPABASE_SERVICE_KEY to $ROOT/.env first (same values as on Render)."; exit 1
fi
command -v cloudflared >/dev/null || { echo "cloudflared is missing. Install it once with:  brew install cloudflared"; exit 1; }

KEYFILE="$ROOT/.model_service_key"
[ -s "$KEYFILE" ] || { openssl rand -hex 24 > "$KEYFILE"; chmod 600 "$KEYFILE"; }
KEY="$(cat "$KEYFILE")"

sb_headers=(-H "apikey: $SB_KEY" -H "Content-Type: application/json" -H "Prefer: resolution=merge-duplicates,return=minimal")
[[ "$SB_KEY" == sb_* ]] || sb_headers+=(-H "Authorization: Bearer $SB_KEY")
publish() { # $1 = url ("" = offline)
  local now; now="$(date -u +%Y-%m-%dT%H:%M:%S.000Z)"
  curl -fsS -m 20 -X POST "$SB_URL/rest/v1/app_config?on_conflict=key" "${sb_headers[@]}" \
    -d "[{\"key\":\"model_service_url\",\"value\":\"$1\",\"updated_at\":\"$now\"},{\"key\":\"model_service_key\",\"value\":\"$KEY\",\"updated_at\":\"$now\"}]" >/dev/null
}

LOCK="$LOG/serve_models.pid"
if [ -f "$LOCK" ] && kill -0 "$(cat "$LOCK")" 2>/dev/null; then
  echo "Already running in another window (process $(cat "$LOCK")). Stop that one first."; exit 1
fi
echo $$ > "$LOCK"

PIDS=()
cleanup() {
  [ -n "${CLEANED:-}" ] && return; CLEANED=1
  echo; echo "Stopping... (marking the model service offline)"
  publish "" 2>/dev/null || true
  kill "${PIDS[@]}" 2>/dev/null; wait 2>/dev/null; rm -f "$LOCK"; echo "Stopped."
}
trap cleanup EXIT
trap 'exit 0' INT TERM

# 1) model service
# Always repack (takes a few seconds) so the model service matches the latest code in deploy/model-service + ml/.
.venv-ml/bin/python deploy/model-service/build_bundle.py > "$LOG/build.log" 2>&1 || { echo "Packing the model service failed, see logs/build.log"; exit 1; }
keyok() { # 401 = running with a different key
  local code; code="$(curl -s -o /dev/null -w "%{http_code}" -m 10 -X POST -H "x-api-key: $KEY" -F "image=@/dev/null;filename=x.png" "http://127.0.0.1:$PORT/classify")"
  [ "$code" != "401" ]
}
if lsof -nP -iTCP:"$PORT" -sTCP:LISTEN >/dev/null 2>&1; then
  if keyok; then echo "[1/3] Model service already running on port $PORT (reusing it)."
  else echo "Port $PORT is used by a model service started with a different key. Stop that run first (Ctrl+C in its window), then run this again."; exit 1; fi
else
  echo "[1/3] Starting the model service..."
  ( cd dist/model-service && SPACE_API_KEY="$KEY" exec "$ROOT/.venv-ml/bin/python" -m uvicorn app:app --host 127.0.0.1 --port "$PORT" ) > "$LOG/models.log" 2>&1 & PIDS+=($!)
  for i in $(seq 1 90); do curl -fs "http://127.0.0.1:$PORT/health" >/dev/null 2>&1 && break; sleep 1; done
fi
curl -fs "http://127.0.0.1:$PORT/health" >/dev/null 2>&1 || { echo "Model service did not start, see logs/models.log"; exit 1; }

# 2) stay awake while this runs
caffeinate -dimsu -w $$ & PIDS+=($!)

# 3-5) tunnel + publish + watch
# Check the public address through Cloudflare's DNS (1.1.1.1). Asking the Mac's own DNS too early makes macOS
# remember "not found" for a few minutes, even though the tunnel works for everyone else.
pubcheck() {
  local h="${URL#https://}" ip
  ip="$(dig +short "$h" @1.1.1.1 2>/dev/null | grep -E '^[0-9.]+$' | head -1)"
  [ -n "$ip" ] && curl -fs -m 15 --resolve "$h:443:$ip" "$URL/health" >/dev/null 2>&1
}

TUN_PID=""
open_tunnel() {
  [ -n "$TUN_PID" ] && kill "$TUN_PID" 2>/dev/null
  : > "$LOG/tunnel.log"
  cloudflared tunnel --no-autoupdate --url "http://127.0.0.1:$PORT" > "$LOG/tunnel.log" 2>&1 & TUN_PID=$!; PIDS+=($TUN_PID)
  URL=""
  for i in $(seq 1 60); do
    URL="$(grep -aEo 'https://[a-z0-9-]+\.trycloudflare\.com' "$LOG/tunnel.log" | head -1)"
    [ -n "$URL" ] && break; sleep 1
  done
  [ -n "$URL" ] || { echo "Could not open the tunnel (see logs/tunnel.log). Retrying in 15 s..."; sleep 15; return 1; }
  for i in $(seq 1 45); do pubcheck && break; sleep 2; done
  if publish "$URL"; then
    echo "[2/3] Online at $URL"
    echo "[3/3] Published to Supabase. The deployed site can use Build 3D in about 20 s."
  else
    echo "Could not write to Supabase (check SUPABASE_URL / SUPABASE_SERVICE_KEY, and that supabase/schema.sql was run)."
  fi
}

until open_tunnel; do :; done
echo "Keep this window open and the Mac plugged in. Ctrl+C stops it."
FAILS=0
while true; do
  sleep 30 & wait $!   # interruptible, so Ctrl+C / stop is immediate
  if kill -0 "$TUN_PID" 2>/dev/null && pubcheck; then
    FAILS=0; publish "$URL" >/dev/null 2>&1 || true   # heartbeat
  else
    FAILS=$((FAILS+1))
    if [ "$FAILS" -ge 5 ] || ! kill -0 "$TUN_PID" 2>/dev/null; then
      echo "$(date +%H:%M) Tunnel dropped, reopening..."; FAILS=0
      until open_tunnel; do :; done
    fi
  fi
done
