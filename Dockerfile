# One container for the backend: Node API (public port) + Python geometry service (internal port 8001).
# Used by Render (free web service, Docker runtime). The frontend is deployed separately on Vercel.
FROM node:22-slim

RUN apt-get update && apt-get install -y --no-install-recommends python3 python3-venv \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Python geometry service (no PyTorch: the app uses precomputed reconstructions)
COPY requirements.txt ./
RUN python3 -m venv /opt/venv \
    && /opt/venv/bin/pip install --no-cache-dir -r requirements.txt
ENV PATH="/opt/venv/bin:$PATH"

# Node backend
COPY backend/package.json backend/package-lock.json ./backend/
RUN cd backend && npm ci --omit=dev

COPY core ./core
COPY data ./data
COPY backend/src ./backend/src
COPY backend/schema.postgres.sql ./backend/
COPY deploy/start.sh ./deploy/start.sh

ENV NODE_ENV=production \
    GEOMETRY_URL=http://127.0.0.1:8001 \
    PORT=10000
EXPOSE 10000
CMD ["sh", "deploy/start.sh"]
