# FinderApp on one free container (Render, Koyeb, Hugging Face Spaces...): Next.js site + FastAPI matcher + Obscura browser.
# No volume. Optional DATABASE_URL (Neon Postgres) remembers which products were already searched. Obscura runs WITHOUT --stealth (owner rule: no getting around Amazon's bot checks).

FROM h4ckf0r0day/obscura:0.2.8 AS obscura

FROM node:22-bookworm-slim AS web
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
ENV BACKEND_URL=http://127.0.0.1:8001
# Build stamp (top right of every page). Render passes RENDER_GIT_COMMIT to Docker builds as a build argument.
ARG RENDER_GIT_COMMIT
ENV RENDER_GIT_COMMIT=${RENDER_GIT_COMMIT}
RUN BUILD_TIME="$(date -u +%Y-%m-%dT%H:%M:%SZ)" npm run build

FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends python3 python3-venv ca-certificates tini \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY backend/requirements.txt backend/requirements.txt
RUN python3 -m venv /venv && /venv/bin/pip install --no-cache-dir -r backend/requirements.txt
COPY --from=obscura /obscura /usr/local/bin/obscura
COPY --from=obscura /obscura-worker /usr/local/bin/obscura-worker
COPY backend/ backend/
COPY --from=web /app/.next/standalone ./
COPY --from=web /app/.next/static ./.next/static
COPY --from=web /app/public ./public
COPY start.sh ./start.sh
ENV NODE_ENV=production BACKEND_URL=http://127.0.0.1:8001 FETCHER=obscura SEARCH_MODE=cascade \
    OBSCURA_BIN=/usr/local/bin/obscura OBSCURA_STORAGE_DIR=/tmp/obscura-profile PORT=10000 HOSTNAME=0.0.0.0
EXPOSE 10000
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["sh", "/app/start.sh"]
