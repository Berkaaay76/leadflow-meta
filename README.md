# leadflow-meta

Ein kleiner Dienst, der neue **Meta Lead Ads** (Facebook/Instagram) per Webhook empfängt, den
vollständigen Lead bei Meta abruft, ihn der richtigen Kampagne zuordnet und in einem
übersichtlichen Dashboard anzeigt.

> **Status:** in Entwicklung. Webhook, Signaturprüfung, Duplikatschutz, Kampagnen-Zuordnung,
> Lead-Abruf über die Graph API, verständliche Fehlermeldungen und das Dashboard sind fertig und
> getestet. Es fehlt noch der End-to-End-Test mit einem echten Meta-Konto.

## Inhalt

- [Schnellstart](#schnellstart)
- [Konfiguration](#konfiguration)
- [Kampagnen-Zuordnung](#kampagnen-zuordnung)
- [Meta-Einrichtung](#meta-einrichtung)
- [So funktioniert die Verarbeitung](#so-funktioniert-die-verarbeitung)
- [Fehler sichtbar machen](#fehler-sichtbar-machen)
- [Dashboard](#dashboard)
- [API](#api)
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

| Variable                                | Pflicht   | Beschreibung                                                                        |
| --------------------------------------- | --------- | ----------------------------------------------------------------------------------- |
| `META_APP_ID`                           | empfohlen | Prüft Token (Ablauf, Rechte) und Webhook-Abo; für `npm run meta:token`              |
| `META_APP_SECRET`                       | ja¹       | Prüft die Signatur eingehender Webhooks, signiert Graph-Aufrufe (`appsecret_proof`) |
| `META_VERIFY_TOKEN`                     | ja¹       | Bestätigt die Webhook-URL gegenüber Meta                                            |
| `META_PAGE_ACCESS_TOKEN`                | ja¹       | Ruft die vollständigen Leads über die Graph API ab                                  |
| `META_GRAPH_API_VERSION`                | nein      | Standard `v27.0`                                                                    |
| `DASHBOARD_USER` / `DASHBOARD_PASSWORD` | nein      | Schützt das Dashboard per Basic Auth                                                |
| `NGROK_AUTHTOKEN` / `NGROK_DOMAIN`      | lokal     | Tunnel für die lokale Entwicklung                                                   |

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

## Fehler sichtbar machen

Der Dienst stürzt bei Problemen mit Meta nicht still ab. Er sagt, **was fehlt und was zu tun ist**,
und zwar an drei Stellen:

1. **Beim Start** prüft er die Meta-Anbindung und schreibt jedes Problem mit Lösungshinweis ins
   Log.
2. **Am Lead:** Scheitert der Abruf, bleibt der Lead gespeichert und trägt einen Fehlergrund, z. B.
   _„Der Zugangsschlüssel ist abgelaufen. Erzeuge einen dauerhaften Seiten-Token (npm run
   meta:token) …“_. Die Originalmeldung von Meta mit Fehlercode hängt zur Fehlersuche an.
3. **Auf Abruf** zeigen `npm run meta:check` bzw. `GET /api/meta/status` den Zustand der Anbindung:

```
Meta-Anbindung (Graph API v27.0)

  ✔ Konfiguration      Alle Zugangsdaten gesetzt, 2 Kampagnen konfiguriert.
  ✖ Zugangsschlüssel   Es fehlen Berechtigungen: leads_retrieval.
                       → Im Graph API Explorer die fehlenden Berechtigungen hinzufügen …
  ✔ Seite              Token gehört zur Seite „Leadflow Testseite“ (1000…).
  ✔ Webhook-URL        Meta sendet leadgen-Webhooks an https://…/webhooks/meta.
  ✖ Seiten-Abo         Die App ist nicht für die Seite abonniert – Meta sendet keine Lead-Webhooks.
```

| Meta-Fehler                 | Code           | Meldung im Dienst                                                   |
| --------------------------- | -------------- | ------------------------------------------------------------------- |
| Token abgelaufen/widerrufen | 190, 102       | Token neu erzeugen (`npm run meta:token`), Dienst neu starten       |
| Berechtigung fehlt          | 10, 2xx        | Fehlendes Recht (meist `leads_retrieval`) oder Leads Access Manager |
| Lead nicht sichtbar         | 100/33         | Lead gelöscht oder gehört zu einer anderen Seite                    |
| Rate Limit                  | 4, 17, 32, 613 | Später erneut abrufen                                               |
| Meta/Netzwerk gestört       | 1, 2, 5xx      | Wird automatisch wiederholt (2×, mit Backoff)                       |

Nach dem Beheben holt `POST /api/leads/refetch-failed` alle fehlgeschlagenen Abrufe nach.
Die Prüfreihenfolge, wenn gar keine Leads ankommen, steht in
**[docs/troubleshooting.md](docs/troubleshooting.md)**.

**Sicherheit beim Abruf:** Der Token geht als `Authorization`-Header raus, nie in der URL. Jeder
Aufruf ist zusätzlich mit `appsecret_proof` signiert, sodass ein abgegriffener Token allein nicht
genügt.

## Dashboard

Das Dashboard zeigt alle Leads mit Name, Kontakt, Formular, Kampagne, Eingangszeit und Status. Es
ist für Desktop und Handy gebaut (Seitenleiste bzw. Menü, Tabelle bzw. Liste) und hat ein helles
und ein dunkles Farbschema (Standard: wie das Betriebssystem). Es hat drei Bereiche:

- **Übersicht (`/`):** Kennzahlen für 7, 14 oder 30 Tage mit Vergleich zum Vorzeitraum,
  Zuordnungs- und Abrufquote, ein Tagesdiagramm nach Kampagne (mit Tooltip, Legende und
  Tabellenansicht), die Verteilung auf die Kampagnen und die neuesten Leads.
- **Leads (`/leads`):** Reiter je Kampagne und „Nicht zugeordnet“, Suche nach Name, E-Mail und
  Telefon (<kbd>⌘</kbd>/<kbd>Strg</kbd>+<kbd>K</kbd>), Statusfilter und seitenweise Anzeige. Die
  Filter stehen in der URL, gefilterte Ansichten lassen sich also teilen.
- **Verbindung (`/verbindung`):** die Prüfung der Meta-Anbindung als Schrittfolge (Konfiguration,
  Token, Seite, Webhook-URL, Seiten-Abo), mit Lösungshinweisen, der Schaltfläche „Seite jetzt
  abonnieren“ und der hinterlegten Kampagnen-Zuordnung.

Dazu kommt:

- **Nicht zugeordnet** ist überall gelb markiert. Der Grund steht direkt darunter (fremde Seite,
  unbekanntes Formular, keine Konfiguration) und wird in der Detailansicht erklärt.
- **Live:** Neue Leads erscheinen ohne Neuladen, über Server-Sent Events (`/api/events`), mit
  kurzer Hervorhebung und Hinweis.
- **Detailansicht:** Kontakt mit E-Mail-, Anruf- und Kopier-Schaltflächen, alle
  Formularantworten, die Zuordnung mit Begründung, ein Verlauf (ausgefüllt → Webhook → zugeordnet
  → abgerufen) und die technischen IDs. Bei einem fehlgeschlagenen Abruf erscheinen die
  Fehlermeldung und „Erneut abrufen“.
- **Hinweise:** Ein Problem mit der Meta-Anbindung oder fehlgeschlagene Abrufe stehen oben auf
  jeder Seite, mit der passenden Aktion.
- **Leerzustand:** Ohne Leads erklärt das Dashboard die drei Schritte bis zum ersten Test-Lead.

Ist `DASHBOARD_USER`/`DASHBOARD_PASSWORD` gesetzt, ist das Dashboard per Basic Auth geschützt. Der
Webhook, der Health-Check und die Datenschutzseite bleiben öffentlich.

## API

| Methode & Pfad                   | Zweck                                                                |
| -------------------------------- | -------------------------------------------------------------------- |
| `GET /webhooks/meta`             | Verifizierung der Callback-URL durch Meta                            |
| `POST /webhooks/meta`            | Lead-Meldungen von Meta (signiert)                                   |
| `GET /api/health`                | Liveness-Check (Docker), ohne Login                                  |
| `GET /api/meta/status`           | Zustand der Meta-Anbindung (`?refresh=true` ohne Cache)              |
| `POST /api/meta/subscribe`       | App für `leadgen`-Webhooks der Seite abonnieren                      |
| `GET /api/overview`              | Kennzahlen und Tagesverlauf (`days` 1–90, `tz` Minuten zu UTC)       |
| `GET /api/events`                | Live-Aktualisierung (Server-Sent Events)                             |
| `GET /api/leads`                 | Leads, neueste zuerst (`campaign`, `status`, `q`, `limit`, `offset`) |
| `GET /api/leads/:id`             | Ein Lead mit allen Formularfeldern                                   |
| `POST /api/leads/:id/refetch`    | Einen Lead erneut bei Meta abrufen                                   |
| `POST /api/leads/refetch-failed` | Alle fehlgeschlagenen Abrufe wiederholen                             |

## Entwicklung

Voraussetzung: Node.js 24 (siehe `.nvmrc`).

```bash
npm install
npm run dev        # Fastify (Port 3000) + Vite-Dev-Server mit Hot Reload (Port 5173)
npm test           # Tests (Vitest)
npm run check      # Lint + Formatierung + Typecheck + Tests – läuft auch in der CI
```

### Hilfsskripte

```bash
npm run meta:token -- --write   # Explorer-Token → dauerhafter Seiten-Token in .env
npm run meta:check              # Meta-Anbindung prüfen (Exit-Code 1 bei Fehlern)
npm run demo:seed               # erfundene Demo-Leads über vier Wochen (--reset / --clear)
```

Die Demo-Leads dienen nur der Entwicklung (Präfix `demo-`, Adressen unter `example.com`). Für
Screenshots und Video werden echte Test-Leads aus dem Lead Ads Testing Tool verwendet.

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

| Anforderung                | Testdatei                                                                                                                        |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| 2 – Echtheit prüfen        | [`tests/signature.test.ts`](tests/signature.test.ts)                                                                             |
| 4 – Keine Dubletten        | [`tests/deduplication.test.ts`](tests/deduplication.test.ts)                                                                     |
| 5 – Richtig zuordnen       | [`tests/campaign-resolver.test.ts`](tests/campaign-resolver.test.ts)                                                             |
| 1, 3 – Webhook & Abruf     | [`tests/webhook.test.ts`](tests/webhook.test.ts), [`tests/lead-fetch.integration.test.ts`](tests/lead-fetch.integration.test.ts) |
| 3, 6 – Graph API & Fehler  | [`tests/graph-client.test.ts`](tests/graph-client.test.ts)                                                                       |
| 6 – Fehler sichtbar machen | [`tests/meta-status.test.ts`](tests/meta-status.test.ts)                                                                         |
| 7 – Speichern & anzeigen   | [`tests/dashboard-api.test.ts`](tests/dashboard-api.test.ts)                                                                     |

Die Tests laufen gegen eine In-Memory-SQLite-Datenbank und eine simulierte Graph API. Es braucht
also weder ein Meta-Konto noch ein Netzwerk.

## Projektstruktur

```
├── src/
│   ├── server/          Fastify-Setup, Konfiguration, Health-Check, Dashboard-Login
│   ├── meta/            Meta-spezifisch: Webhook, Signatur, Graph-API-Client, Fehler, Status-Check
│   ├── leads/           Fachlogik: Kampagnen-Zuordnung, Lead-Service, Datenzugriff
│   └── db/              SQLite-Verbindung und Migrationen
├── web/                 React-Dashboard (Vite + Tailwind CSS)
├── config/              Kampagnen-Zuordnung (Vorlage; echte Datei wird nicht committet)
├── scripts/             Hilfsskripte: Webhook-Simulation, Meta-Prüfung, Token, Demo-Daten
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
