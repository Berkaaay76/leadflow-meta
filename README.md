# leadflow-meta

Ein kleiner Dienst, der neue **Meta Lead Ads** (Facebook/Instagram) per Webhook empfängt, den
vollständigen Lead bei Meta abruft, ihn der richtigen Kampagne zuordnet und in einem
übersichtlichen Dashboard anzeigt.

> **Status:** in Entwicklung. Webhook-Empfang, Signaturprüfung, Duplikatschutz und
> Kampagnen-Zuordnung sind fertig und getestet. Lead-Abruf über die Graph API und das Dashboard
> folgen.

## Inhalt

- [Schnellstart](#schnellstart)
- [Konfiguration](#konfiguration)
- [Kampagnen-Zuordnung](#kampagnen-zuordnung)
- [Meta-Einrichtung](#meta-einrichtung)
- [So funktioniert die Verarbeitung](#so-funktioniert-die-verarbeitung)
- [Entwicklung](#entwicklung)
- [Tests](#tests)
- [Projektstruktur](#projektstruktur)
- [Betrieb auf einem Server (Hetzner)](#betrieb-auf-einem-server-hetzner)

## Schnellstart

Voraussetzung: [Docker](https://docs.docker.com/get-docker/) mit Compose.

```bash
cp .env.example .env                                  # Werte eintragen, siehe docs/meta-setup.md
cp config/campaigns.example.json config/campaigns.json  # eigene Seiten- und Formular-IDs eintragen
docker compose up --build                             # Dashboard: http://localhost:3000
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

## Kampagnen-Zuordnung

Welche Formulare zu welcher Kampagne gehören, steht in `config/campaigns.json`. Eine Vorlage liegt
in [`config/campaigns.example.json`](config/campaigns.example.json):

```json
{
  "pageId": "100000000000001",
  "pageName": "Leadflow Testseite",
  "campaigns": [
    {
      "key": "kampagne-a",
      "name": "Kampagne A · Beratung",
      "forms": [{ "id": "200000000000001", "name": "Formular A – Beratungsanfrage" }]
    },
    {
      "key": "kampagne-b",
      "name": "Kampagne B · Rückruf",
      "forms": [{ "id": "200000000000002", "name": "Formular B – Rückrufwunsch" }]
    }
  ]
}
```

Regeln, in dieser Reihenfolge ([`campaign-resolver.ts`](src/leads/campaign-resolver.ts)):

1. Lead von einer **fremden Seite**: _nicht zugeordnet_, auch wenn die Formular-ID bekannt wäre.
   Die eigene Seite ist die Vertrauensgrenze.
2. Formular gehört zu einer Kampagne: **zugeordnet**.
3. **Unbekanntes Formular**: _nicht zugeordnet_.
4. Keine `campaigns.json` vorhanden: alle Leads _nicht zugeordnet_ (der Dienst läuft trotzdem).

Die Konfiguration wird beim Start geprüft. Doppelte Formular-IDs oder ungültige IDs brechen den
Start mit einer klaren Meldung ab, denn eine falsche Zuordnung wäre schlimmer als keine.

**Warum über das Formular und nicht über die Meta-Kampagne?** Test-Leads aus dem Lead Ads Testing
Tool gehören zu keiner Werbeanzeige und haben deshalb weder `ad_id` noch `campaign_id`. Die
Zuordnung über das Formular funktioniert für Test-Leads und echte Anzeigen gleichermaßen.

## Meta-Einrichtung

Die Schritt-für-Schritt-Anleitung mit allen benötigten Rechten und deren Begründung steht in
**[docs/meta-setup.md](docs/meta-setup.md)**.

## So funktioniert die Verarbeitung

```mermaid
sequenceDiagram
    participant Meta
    participant W as POST /webhooks/meta
    participant S as LeadService
    participant DB as SQLite
    participant G as Graph API

    Meta->>W: leadgen-Meldung (nur IDs) + X-Hub-Signature-256
    W->>W: HMAC-SHA256 über Roh-Body prüfen
    alt Signatur fehlt oder falsch
        W-->>Meta: 401
    else Signatur gültig
        W->>S: ingest(leadgen_id, page_id, form_id)
        S->>S: Kampagne zuordnen
        S->>DB: INSERT … ON CONFLICT (leadgen_id) DO NOTHING
        W-->>Meta: 200 OK (sofort)
        S-)G: GET /{leadgen_id} (im Hintergrund)
        G--)S: Name, E-Mail, Formularfelder
        S->>DB: Lead vervollständigen oder Fehlergrund speichern
    end
```

- **Schnell antworten:** Meta erwartet zügig ein `200 OK` und wiederholt die Meldung sonst bis zu
  36 Stunden lang. Der Abruf bei Meta läuft deshalb erst nach der Antwort.
- **Duplikatschutz in der Datenbank:** Die `leadgen_id` ist `UNIQUE`. Auch gleichzeitig
  eintreffende Meldungen erzeugen nur einen Datensatz, ohne Lücke zwischen „prüfen“ und
  „einfügen“. Jede Meldung wird zusätzlich in `webhook_events` protokolliert (`created` /
  `duplicate`).
- **Kein Lead geht verloren:** Scheitert der Abruf (z. B. abgelaufener Token), bleibt der Lead mit
  verständlichem Fehlergrund gespeichert. Trifft dieselbe Meldung erneut ein, wird der Abruf
  nachgeholt.

## Entwicklung

Voraussetzung: Node.js 24 (siehe `.nvmrc`).

```bash
npm install
npm run dev        # Fastify (Port 3000) + Vite-Dev-Server mit Hot Reload (Port 5173)
npm test           # Tests (Vitest)
npm run check      # Lint + Formatierung + Typecheck + Tests – läuft auch in der CI
```

### Webhooks lokal simulieren

Ohne Meta-Konto lässt sich der Webhook mit korrekt signierten Meldungen testen. Das Skript nutzt
`META_APP_SECRET` aus der `.env`:

```bash
npm run webhook:simulate -- --form a               # Lead aus Formular A → Kampagne A
npm run webhook:simulate -- --form b --twice       # doppelte Meldung → nur ein Lead
npm run webhook:simulate -- --form unknown         # unbekanntes Formular → nicht zugeordnet
npm run webhook:simulate -- --foreign-page         # fremde Seite → nicht zugeordnet
npm run webhook:simulate -- --bad-signature        # gefälschte Signatur → 401
```

## Tests

```bash
npm test
```

| Anforderung            | Testdatei                                                            |
| ---------------------- | -------------------------------------------------------------------- |
| 2 – Echtheit prüfen    | [`tests/signature.test.ts`](tests/signature.test.ts)                 |
| 4 – Keine Dubletten    | [`tests/deduplication.test.ts`](tests/deduplication.test.ts)         |
| 5 – Richtig zuordnen   | [`tests/campaign-resolver.test.ts`](tests/campaign-resolver.test.ts) |
| 1, 3 – Webhook & Abruf | [`tests/webhook.test.ts`](tests/webhook.test.ts)                     |

Die Tests laufen gegen eine In-Memory-SQLite-Datenbank und einen Fake statt der Graph API. Es
braucht also weder ein Meta-Konto noch ein Netzwerk.

## Projektstruktur

```
├── src/
│   ├── server/          Fastify-Setup, Konfiguration, Health-Check, Dashboard-Login
│   ├── meta/            Meta-spezifisch: Webhook-Route, Signaturprüfung, Payload-Schema
│   ├── leads/           Fachlogik: Kampagnen-Zuordnung, Lead-Service, Datenzugriff
│   └── db/              SQLite-Verbindung und Migrationen
├── web/                 React-Dashboard (Vite + Tailwind CSS)
├── config/              Kampagnen-Zuordnung (Vorlage; echte Datei wird nicht committet)
├── scripts/             Hilfsskripte, z. B. Webhook-Simulation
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
