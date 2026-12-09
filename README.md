# leadflow-meta

Ein kleiner Dienst, der neue **Meta Lead Ads** (Facebook/Instagram) per Webhook empfängt, den
vollständigen Lead bei Meta abruft, ihn der richtigen Kampagne zuordnet und in einem
übersichtlichen Dashboard anzeigt.

> **Status:** in Entwicklung. Das Projektgerüst (Server, Frontend, Docker, CI) steht. Webhook,
> Lead-Abruf, Zuordnung und Dashboard folgen.

## Inhalt

- [Schnellstart](#schnellstart)
- [Konfiguration](#konfiguration)
- [Meta-Einrichtung](#meta-einrichtung)
- [Entwicklung](#entwicklung)
- [Projektstruktur](#projektstruktur)
- [Betrieb auf einem Server (Hetzner)](#betrieb-auf-einem-server-hetzner)

## Schnellstart

Voraussetzung: [Docker](https://docs.docker.com/get-docker/) mit Compose.

```bash
cp .env.example .env          # Werte eintragen, siehe docs/meta-setup.md
docker compose up --build     # Dashboard: http://localhost:3000
```

Mit öffentlichem HTTPS-Tunnel, damit Meta den Webhook erreicht:

```bash
docker compose --profile tunnel up --build
```

Der ngrok-Inspector unter <http://localhost:4040> zeigt jede eingehende Anfrage von Meta.

## Konfiguration

Die gesamte Konfiguration läuft über Umgebungsvariablen in `.env`. Die Datei wird nie
committet. Eine kommentierte Vorlage liegt in [`.env.example`](.env.example).

| Variable                                | Pflicht | Beschreibung                                       |
| --------------------------------------- | ------- | -------------------------------------------------- |
| `META_APP_SECRET`                       | ja¹     | Prüft die Signatur eingehender Webhooks            |
| `META_VERIFY_TOKEN`                     | ja¹     | Bestätigt die Webhook-URL gegenüber Meta           |
| `META_PAGE_ACCESS_TOKEN`                | ja¹     | Ruft die vollständigen Leads über die Graph API ab |
| `META_GRAPH_API_VERSION`                | nein    | Standard `v27.0`                                   |
| `DASHBOARD_USER` / `DASHBOARD_PASSWORD` | nein    | Schützt das Dashboard per Basic Auth               |
| `NGROK_AUTHTOKEN` / `NGROK_DOMAIN`      | lokal   | Tunnel für die lokale Entwicklung                  |

¹ Der Dienst startet auch ohne diese Werte. Er meldet dann im Log und unter `/api/health`, was
fehlt, statt still abzustürzen.

## Meta-Einrichtung

Die Schritt-für-Schritt-Anleitung mit allen benötigten Rechten und deren Begründung steht in
**[docs/meta-setup.md](docs/meta-setup.md)**.

## Entwicklung

Voraussetzung: Node.js 24 (siehe `.nvmrc`).

```bash
npm install
npm run dev        # Fastify (Port 3000) + Vite-Dev-Server mit Hot Reload (Port 5173)
npm test           # Tests (Vitest)
npm run check      # Lint + Formatierung + Typecheck + Tests – läuft auch in der CI
```

## Projektstruktur

```
├── src/server/          Fastify-Server: Konfiguration, Health-Check, Auslieferung des Frontends
├── web/                 React-Dashboard (Vite + Tailwind CSS)
├── tests/               Tests (Vitest)
├── docs/                Meta-Einrichtung und weitere Dokumentation
├── deploy/              Produktions-Setup: Docker Compose + Caddy (automatisches HTTPS)
├── Dockerfile           Multi-Stage-Build, läuft als Nicht-Root-User
└── docker-compose.yml   Lokaler Betrieb inkl. optionalem ngrok-Tunnel
```

## Betrieb auf einem Server (Hetzner)

Für einen öffentlichen Server liegt in [`deploy/`](deploy) ein Compose-Setup mit
[Caddy](https://caddyserver.com) als Reverse Proxy bereit. Caddy besorgt automatisch ein
Let's-Encrypt-Zertifikat. Meta akzeptiert nur Webhook-URLs mit gültigem HTTPS.

```bash
# auf dem Server, im Repo-Verzeichnis; DNS-A-Record der Domain zeigt auf den Server
echo "DOMAIN=leads.example.com" >> .env
docker compose -f deploy/docker-compose.prod.yml --env-file .env up -d --build
```

Die SQLite-Datenbank liegt im Docker-Volume `leadflow-data`.
