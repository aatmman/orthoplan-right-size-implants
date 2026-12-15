#!/usr/bin/env bash
# One-time setup of the OrthoPlan model server on an Oracle Cloud (Ubuntu) VM. Safe to run again (updates + restarts).
# Run inside the copied folder:   bash setup_server.sh
set -euo pipefail
cd "$(dirname "$0")"

echo "== 1/5 Installing Docker (if needed)"
if ! command -v docker >/dev/null; then
  sudo apt-get update -y
  sudo apt-get install -y docker.io docker-compose-v2 || sudo apt-get install -y docker.io docker-compose-plugin
  sudo systemctl enable --now docker
fi

echo "== 2/5 Opening ports 80 and 443 in the server's own firewall"
# Oracle's Ubuntu images block everything except SSH in iptables, even when the cloud Security List allows it.
for p in 80 443; do
  sudo iptables -C INPUT -p tcp --dport $p -j ACCEPT 2>/dev/null || sudo iptables -I INPUT -p tcp --dport $p -j ACCEPT
done
sudo sh -c 'command -v netfilter-persistent >/dev/null || DEBIAN_FRONTEND=noninteractive apt-get install -y iptables-persistent; netfilter-persistent save' >/dev/null

echo "== 3/5 Settings"
IP=$(curl -s -4 https://ifconfig.me || curl -s -4 https://api.ipify.org)
if [ ! -f .env ]; then
  KEY=$(openssl rand -hex 24)
  printf 'SPACE_API_KEY=%s\nSITE_ADDRESS=%s.sslip.io\n' "$KEY" "${IP//./-}" > .env
  chmod 600 .env
  echo "   Created .env with a new secret key."
fi
SITE=$(grep '^SITE_ADDRESS=' .env | cut -d= -f2)

echo "== 4/5 Building and starting (first time: 5-15 minutes)"
sudo docker compose up -d --build

echo "== 5/5 Waiting for the service to answer"
for i in $(seq 1 60); do
  if curl -fs "https://$SITE/health" >/dev/null 2>&1; then break; fi
  sleep 5
done
if curl -fs "https://$SITE/health" >/dev/null 2>&1; then
  echo
  echo "READY. Put these two values on Render (orthoplan-api -> Environment):"
  echo "   MODEL_SERVICE_URL = https://$SITE"
  echo "   MODEL_SERVICE_KEY = (run:  grep SPACE_API_KEY .env  and copy the text after '=')"
else
  echo "Not answering on https://$SITE yet. Check: ports 80/443 open in the Oracle Security List, then:"
  echo "   sudo docker compose logs --tail 50"
fi
