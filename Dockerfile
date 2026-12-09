# syntax=docker/dockerfile:1

# ---------------------------------------------------------------------------
# leadflow-meta – Multi-Stage-Build
#   toolchain  → Node + Compiler für native Module (better-sqlite3)
#   deps       → alle Abhängigkeiten (für Build und Tests)
#   build      → TypeScript-Server + React-Frontend kompilieren
#   prod-deps  → nur Laufzeit-Abhängigkeiten
#   runtime    → schlankes Image, läuft als Nicht-Root-User
# ---------------------------------------------------------------------------

ARG NODE_VERSION=24

FROM node:${NODE_VERSION}-bookworm-slim AS toolchain
# Nicht für jede Node-Version/Architektur gibt es vorkompilierte better-sqlite3-Binaries;
# dann wird das Modul gebaut. Die Werkzeuge landen nicht im Laufzeit-Image.
RUN apt-get update \
 && apt-get install -y --no-install-recommends python3 make g++ \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /app

FROM toolchain AS deps
COPY package.json package-lock.json ./
RUN npm ci

FROM deps AS build
COPY . .
RUN npm run build

FROM toolchain AS prod-deps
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
