#!/bin/sh
# Start the Python geometry service in the background, then the Node API in the foreground.
set -e
cd /app
python3 -m uvicorn core.api:app --host 127.0.0.1 --port 8001 &
cd /app/backend
exec node src/start.js
