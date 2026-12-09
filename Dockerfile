# syntax=docker/dockerfile:1

# ---------------------------------------------------------------------------
# leadflow-meta – Multi-Stage-Build
#   deps       → alle Abhängigkeiten (für Build und Tests)
#   build      → TypeScript-Server + React-Frontend kompilieren
#   prod-deps  → nur Laufzeit-Abhängigkeiten
#   runtime    → schlankes Image, läuft als Nicht-Root-User
# ---------------------------------------------------------------------------

ARG NODE_VERSION=24

FROM node:${NODE_VERSION}-bookworm-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

FROM deps AS build
COPY . .
RUN npm run build

FROM node:${NODE_VERSION}-bookworm-slim AS prod-deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

FROM node:${NODE_VERSION}-bookworm-slim AS runtime
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3000 \
    DATABASE_PATH=/app/data/leadflow.sqlite \
    CAMPAIGNS_CONFIG_PATH=/app/config/campaigns.json
WORKDIR /app

COPY --from=prod-deps --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/dist ./dist
COPY --chown=node:node package.json ./

# Datenverzeichnis für SQLite (wird als Volume eingehängt)
RUN mkdir -p /app/data /app/config && chown -R node:node /app/data /app/config
USER node

EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "dist/server/index.js"]
