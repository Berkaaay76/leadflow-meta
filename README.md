# leadflow-meta

Ein kleiner Dienst, der neue **Meta Lead Ads** (Facebook/Instagram) per Webhook empfängt, den
vollständigen Lead bei Meta abruft, ihn der richtigen Kampagne zuordnet und in einem
übersichtlichen Dashboard anzeigt.

Gebaut mit **Django 6**, **htmx** und **Tailwind CSS 4**, Datenbank **SQLite**, Betrieb in
**Docker**.

## Inhalt

- [Schnellstart](#schnellstart)
- [Konfiguration](#konfiguration)
- [Kampagnen-Zuordnung](#kampagnen-zuordnung)
- [Meta-Einrichtung und Rechte](#meta-einrichtung-und-rechte)
- [So funktioniert die Verarbeitung](#so-funktioniert-die-verarbeitung)
- [Fehler sichtbar machen](#fehler-sichtbar-machen)
- [Dashboard](#dashboard)
- [Entwicklung](#entwicklung)
- [Tests](#tests)
- [Projektstruktur](#projektstruktur)
- [Betrieb auf einem Server](#betrieb-auf-einem-server)
- [Was für den Live-Betrieb noch fehlt](#was-für-den-live-betrieb-noch-fehlt)
- [Risiken und Grenzen](#risiken-und-grenzen)
- [Troubleshooting während der Entwicklung](#troubleshooting-während-der-entwicklung)
- [Einsatz von KI-Werkzeugen](#einsatz-von-ki-werkzeugen)

## Schnellstart

Voraussetzung: [Docker](https://docs.docker.com/get-docker/) mit Compose.

```bash
cp .env.example .env                                    # Werte eintragen, siehe docs/meta-setup.md
cp config/campaigns.example.json config/campaigns.json  # eigene Seiten- und Formular-IDs eintragen
docker compose up --build                               # Dashboard: http://localhost:3000
```

Mit öffentlichem HTTPS-Tunnel, damit Meta den Webhook erreicht:

```bash
docker compose --profile tunnel up --build
```

Der ngrok-Inspector unter <http://localhost:4040> zeigt jede eingehende Anfrage von Meta. Beim
Start legt der Container die Datenbank an (`migrate`) und startet dann Gunicorn auf Port 3000.

## Konfiguration

Die gesamte Konfiguration läuft über Umgebungsvariablen in `.env`. Die Datei wird nie
committet, ebenso wenig `config/campaigns.json`. Eine kommentierte Vorlage liegt in
[`.env.example`](.env.example).

| Variable                                | Pflicht   | Beschreibung                                                                        |
| --------------------------------------- | --------- | ----------------------------------------------------------------------------------- |
| `DJANGO_SECRET_KEY`                     | ja        | Zufälliger Schlüssel für Django (`openssl rand -hex 32`)                            |
| `META_APP_ID`                           | empfohlen | Prüft Token (Ablauf, Rechte) und Webhook-Abo; für `meta_token`                      |
| `META_APP_SECRET`                       | ja¹       | Prüft die Signatur eingehender Webhooks, signiert Graph-Aufrufe (`appsecret_proof`) |
| `META_VERIFY_TOKEN`                     | ja¹       | Bestätigt die Webhook-URL gegenüber Meta                                            |
| `META_PAGE_ACCESS_TOKEN`                | ja¹       | Ruft die vollständigen Leads über die Graph API ab                                  |
| `META_GRAPH_API_VERSION`                | nein      | Standard `v27.0`                                                                    |
| `DASHBOARD_USER` / `DASHBOARD_PASSWORD` | nein      | Schützt das Dashboard per Basic Auth                                                |
| `TIME_ZONE`                             | nein      | Tagesgrenzen im Diagramm, Standard `Europe/Berlin`                                  |
| `NGROK_AUTHTOKEN` / `NGROK_DOMAIN`      | lokal     | Tunnel für die lokale Entwicklung                                                   |
| `DOMAIN`                                | Server    | Öffentliche Domain für Caddy und Django (`ALLOWED_HOSTS`)                           |

¹ Der Dienst startet auch ohne diese Werte. Er zeigt dann im Dashboard und unter `/api/health`,
was fehlt, statt still abzustürzen. Eine fehlerhafte Konfiguration (z. B. eine nicht numerische
App-ID) bricht den Start dagegen mit einer lesbaren Meldung ab.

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

Regeln, in dieser Reihenfolge ([`leads/campaigns.py`](leads/campaigns.py)):

1. Lead von einer **fremden Seite**: _nicht zugeordnet_, auch wenn die Formular-ID bekannt wäre.
   Die eigene Seite ist die Vertrauensgrenze.
2. Formular gehört zu einer Kampagne: **zugeordnet**.
3. **Unbekanntes Formular**: _nicht zugeordnet_.
4. Keine `campaigns.json` vorhanden: alle Leads _nicht zugeordnet_ (der Dienst läuft trotzdem).

Die Datei wird beim Start geprüft. Doppelte oder ungültige IDs brechen den Start mit einer klaren
Meldung ab, denn eine falsche Zuordnung wäre schlimmer als keine. Änderungen brauchen einen
Neustart (`docker compose restart app`).

**Warum über das Formular und nicht über die Meta-Kampagne?** Test-Leads aus dem Lead Ads Testing
Tool gehören zu keiner Werbeanzeige und haben deshalb weder `ad_id` noch `campaign_id`. Die
Zuordnung über das Formular funktioniert für Test-Leads und echte Anzeigen gleichermaßen.

## Meta-Einrichtung und Rechte

Die Schritt-für-Schritt-Anleitung steht in **[docs/meta-setup.md](docs/meta-setup.md)**. Kurz
die benötigten Rechte und warum:

| Berechtigung            | Wofür                                                                                 |
| ----------------------- | ------------------------------------------------------------------------------------- |
| `leads_retrieval`       | Lead-Inhalte (Name, E-Mail, Antworten) über `GET /{leadgen_id}` lesen                 |
| `pages_manage_metadata` | App per `POST /{page-id}/subscribed_apps` für die Webhooks der Seite abonnieren       |
| `pages_show_list`       | Verwaltete Seiten auflisten (`/me/accounts`) und so den Seiten-Token erhalten         |
| `pages_read_engagement` | Von Meta für den Lead-Abruf mit Seiten-Token vorausgesetzt                            |
| `pages_manage_ads`      | Lead-Formulare der Seite lesen (`/leadgen_forms`), z. B. um Formular-IDs zu ermitteln |

Nicht benötigt wird `ads_management`: Die Zuordnung läuft über das Formular, nicht über Anzeige
oder Kampagne.

## So funktioniert die Verarbeitung

```mermaid
sequenceDiagram
    participant Meta
    participant W as POST /webhooks/meta
    participant S as leads.services
    participant DB as SQLite
    participant G as Graph API

    Meta->>W: leadgen-Meldung (nur IDs) + X-Hub-Signature-256
    W->>W: HMAC-SHA256 über die Roh-Bytes prüfen
    alt Signatur fehlt oder falsch
        W-->>Meta: 401
    else Signatur gültig
        W->>S: ingest(leadgen_id, page_id, form_id)
        S->>S: Kampagne zuordnen
        S->>DB: Lead anlegen (leadgen_id ist UNIQUE)
        W-->>Meta: 200 OK (sofort)
        S-)G: GET /{leadgen_id} (im Hintergrund)
        G--)S: Name, E-Mail, Formularfelder
        S->>DB: Lead vervollständigen oder Fehlergrund speichern
    end
```

- **Schnell antworten:** Meta erwartet zügig ein `200 OK` und wiederholt die Meldung sonst bis zu
  36 Stunden lang. Der Abruf bei Meta läuft deshalb erst nach der Antwort, in einem kleinen
  Thread-Pool.
- **Duplikatschutz in der Datenbank:** Die `leadgen_id` ist `UNIQUE`. Auch gleichzeitig
  eintreffende Meldungen erzeugen nur einen Datensatz; die zweite läuft in den
  `IntegrityError` und wird als Duplikat verbucht. Jede Meldung landet zusätzlich in
  `WebhookEvent` (`created` / `duplicate`).
- **Kein Lead geht verloren:** Scheitert der Abruf (z. B. abgelaufener Token), bleibt der Lead mit
  verständlichem Fehlergrund gespeichert. Trifft dieselbe Meldung erneut ein, wird der Abruf
  nachgeholt.
- **Sicherer Abruf:** Der Token geht als `Authorization`-Header raus, nie in der URL. Jeder Aufruf
  ist zusätzlich mit `appsecret_proof` signiert. Vorübergehende Fehler (5xx, Netzwerk) werden
  zweimal mit kurzer Pause wiederholt, dauerhafte (z. B. Token ungültig) nicht.

## Fehler sichtbar machen

Bei Problemen mit Meta sagt der Dienst, **was fehlt und was zu tun ist**, und zwar an drei
Stellen:

1. **Am Lead:** Scheitert der Abruf, trägt der Lead einen Fehlergrund, z. B. _„Der
   Zugangsschlüssel (META_PAGE_ACCESS_TOKEN) ist abgelaufen. Erzeuge einen dauerhaften
   Seiten-Token (python manage.py meta_token) …“_. Die Originalmeldung von Meta mit Fehlercode
   hängt zur Fehlersuche an.
2. **Im Dashboard:** Ein Hinweis oben nennt die Zahl der unvollständig abgerufenen Leads, mit
   „Erneut abrufen“ für alle auf einmal.
3. **In der Kommandozeile** prüft `python manage.py meta_check` die ganze Anbindung:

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
| Token abgelaufen/widerrufen | 190, 102       | Token neu erzeugen (`meta_token`), Dienst neu starten               |
| Berechtigung fehlt          | 10, 2xx        | Fehlendes Recht (meist `leads_retrieval`) oder Leads Access Manager |
| App von Meta gesperrt       | 200/5258005    | Im App-Dashboard nachsehen – ein neuer Token hilft hier nicht       |
| Lead nicht sichtbar         | 100/33         | Lead gelöscht oder gehört zu einer anderen Seite                    |
| Rate Limit                  | 4, 17, 32, 613 | Später erneut abrufen                                               |
| Meta/Netzwerk gestört       | 1, 2, 5xx      | Wird automatisch wiederholt                                         |

Die Prüfreihenfolge, wenn gar keine Leads ankommen, steht in
**[docs/troubleshooting.md](docs/troubleshooting.md)**.

## Dashboard

Das Dashboard zeigt alle Leads mit Name, Kontakt, Formular, Kampagne, Eingangszeit und Status. Es
ist für Desktop und Handy gebaut (Seitenleiste bzw. Menü, Tabelle bzw. Liste) und hat ein helles
und ein dunkles Farbschema (Standard: wie das Betriebssystem).

- **Übersicht (`/`):** Kennzahlen für 7, 14 oder 30 Tage mit Vergleich zum Vorzeitraum,
  Zuordnungs- und Abrufquote, ein Tagesdiagramm nach Kampagne (mit Tooltip, Legende und
  Tabellenansicht), die Verteilung auf die Kampagnen und die neuesten Leads.
- **Leads (`/leads`):** Reiter je Kampagne und „Nicht zugeordnet“, Suche nach Name, E-Mail und
  Telefon (<kbd>⌘</kbd>/<kbd>Strg</kbd>+<kbd>K</kbd>), Statusfilter und seitenweise Anzeige. Die
  Filter stehen in der URL, gefilterte Ansichten lassen sich teilen.
- **Detailansicht:** Kontakt mit E-Mail-, Anruf- und Kopier-Schaltflächen, alle
  Formularantworten, die Zuordnung mit Begründung, ein Verlauf (ausgefüllt → Webhook → zugeordnet
  → abgerufen) und die technischen IDs.
- **Nicht zugeordnet** ist überall gelb markiert, der Grund steht dabei.
- **Live:** Neue Leads erscheinen ohne Neuladen, mit kurzer Hervorhebung und Hinweis.
- **Leerzustand:** Ohne Leads erklärt das Dashboard die drei Schritte bis zum ersten Test-Lead.

**Technik:** Die Seiten rendert Django auf dem Server. htmx tauscht beim Filtern, Blättern und
Öffnen eines Leads nur die betroffenen Teile aus und hält die URL aktuell. Für die
Live-Aktualisierung fragt die Seite alle 5 Sekunden `/teile/live` ab; der Server antwortet mit
`204`, solange sich nichts geändert hat. Das wenige JavaScript (Farbschema, Dialoge, Hinweise)
steht in [`dashboard/static/dashboard/app.js`](dashboard/static/dashboard/app.js).

Ist `DASHBOARD_USER`/`DASHBOARD_PASSWORD` gesetzt, ist das Dashboard per Basic Auth geschützt. Der
Webhook, der Health-Check und die Datenschutzseite bleiben öffentlich.

### Endpunkte

| Methode & Pfad               | Zweck                                               |
| ---------------------------- | --------------------------------------------------- |
| `GET /webhooks/meta`         | Verifizierung der Callback-URL durch Meta           |
| `POST /webhooks/meta`        | Lead-Meldungen von Meta (signiert, ohne CSRF-Token) |
| `GET /api/health`            | Liveness-Check für Docker, ohne Login               |
| `GET /datenschutz.html`      | Datenschutzhinweise (für die Meta-App erforderlich) |
| `/`, `/leads`                | Dashboard                                           |

## Entwicklung

Voraussetzung: Python 3.12 und [uv](https://docs.astral.sh/uv/).

```bash
uv sync                                   # Abhängigkeiten in .venv
uv run python manage.py tailwind          # CSS bauen (lädt beim ersten Mal das Tailwind-CLI)
uv run python manage.py migrate
uv run python manage.py runserver 3000
```

Für Änderungen an Templates läuft `uv run python manage.py tailwind --watch` nebenher. Lokal
reicht `DJANGO_DEBUG=true` in der `.env`; dann ist auch kein `DJANGO_SECRET_KEY` nötig.

```bash
uv run ruff check . && uv run ruff format --check .   # Lint und Formatierung (wie in der CI)
uv run pytest                                         # Tests
```

### Befehle

```bash
python manage.py meta_token --write   # Explorer-Token → dauerhafter Seiten-Token in .env
python manage.py meta_check           # Meta-Anbindung prüfen (Exit-Code 1 bei Fehlern)
python manage.py seed_demo            # erfundene Demo-Leads über vier Wochen (--reset / --clear)
python manage.py simulate_webhook     # signierte Test-Meldung an den laufenden Dienst
```

Im Container jeweils mit `docker compose exec app` davor. Die Demo-Leads dienen nur der
Entwicklung (Präfix `demo-`, Adressen unter `example.com`). Für Screenshots und Video werden
echte Test-Leads aus dem Lead Ads Testing Tool verwendet.

### Webhooks lokal simulieren

Ohne Meta-Konto lässt sich der Webhook mit korrekt signierten Meldungen testen. Der Befehl nutzt
`META_APP_SECRET` aus der `.env`:

```bash
python manage.py simulate_webhook --form a            # Lead aus Formular A → Kampagne A
python manage.py simulate_webhook --form b --twice    # doppelte Meldung → nur ein Lead
python manage.py simulate_webhook --form unknown      # unbekanntes Formular → nicht zugeordnet
python manage.py simulate_webhook --foreign-page      # fremde Seite → nicht zugeordnet
python manage.py simulate_webhook --bad-signature     # gefälschte Signatur → 401
```

## Tests

```bash
uv run pytest
```

| Anforderung                  | Tests                                                                                                  |
| ---------------------------- | ------------------------------------------------------------------------------------------------------ |
| 1 – Webhook-Verifizierung    | [`tests/test_webhook.py`](tests/test_webhook.py) (`TestVerifizierung`)                                 |
| 2 – Ungültige Signatur       | [`tests/test_signature.py`](tests/test_signature.py), `TestSignaturpruefung`                           |
| 3 – Vollständigen Lead holen | [`tests/test_webhook.py`](tests/test_webhook.py), [`tests/test_graph.py`](tests/test_graph.py)         |
| 4 – Keine Dubletten          | [`tests/test_deduplication.py`](tests/test_deduplication.py)                                           |
| 5 – Richtig zuordnen         | [`tests/test_campaigns.py`](tests/test_campaigns.py)                                                   |
| 6 – Fehler verständlich      | [`tests/test_meta_status.py`](tests/test_meta_status.py), [`tests/test_graph.py`](tests/test_graph.py) |
| 7, 8 – Speichern & anzeigen  | [`tests/test_dashboard.py`](tests/test_dashboard.py)                                                   |

Die Tests laufen gegen eine temporäre SQLite-Datenbank und eine simulierte Graph API
(`httpx.MockTransport`). Es braucht also weder ein Meta-Konto noch Netzwerk. Der Dedup-Test
schickt dieselbe Meldung aus vier Threads gleichzeitig.

## Projektstruktur

```
├── leadflow/        Django-Projekt: Einstellungen, Konfiguration aus .env, Basic Auth, Health-Check
├── meta/            Meta-spezifisch: Webhook, Signatur, Graph-API-Client, Lead-Abruf, Status-Prüfung
├── leads/           Fachlogik: Modelle, Kampagnen-Zuordnung, Verarbeitung, Demo-Daten
├── dashboard/       Oberfläche: Views, Templates (htmx), Tailwind-Quelle, Icons, Schrift
├── config/          Kampagnen-Zuordnung (Vorlage; die echte Datei wird nicht committet)
├── public/          Datenschutzseite und Favicon
├── tests/           Tests (pytest)
├── docs/            Meta-Einrichtung und Fehlersuche
├── deploy/          Produktion: Docker Compose + Caddy (automatisches HTTPS)
├── Dockerfile       Mehrstufiger Build, läuft als Nicht-Root-User
└── docker-compose.yml   Lokaler Betrieb inkl. optionalem ngrok-Tunnel
```

## Betrieb auf einem Server

Für einen öffentlichen Server (z. B. Hetzner Cloud) liegt in [`deploy/`](deploy) ein
Compose-Setup mit [Caddy](https://caddyserver.com) als Reverse Proxy. Caddy besorgt automatisch
ein Let's-Encrypt-Zertifikat; Meta akzeptiert nur Webhook-URLs mit gültigem HTTPS.

```bash
# auf dem Server, im Repo-Verzeichnis; der DNS-A-Record der Domain zeigt auf den Server
echo "DOMAIN=leads.example.com" >> .env
docker compose -f deploy/docker-compose.prod.yml --env-file .env up -d --build
```

Die SQLite-Datenbank liegt im Docker-Volume `leadflow-data`.

## Was für den Live-Betrieb noch fehlt

Der Prototyp läuft mit einer eigenen Testseite und Standard Access. Für den Einsatz mit
Kundenseiten fehlt:

- **App-Prüfung (App Review):** `leads_retrieval`, `pages_manage_metadata`, `pages_show_list`,
  `pages_read_engagement` und `pages_manage_ads` brauchen _Advanced Access_, sobald Seiten im
  Spiel sind, auf die die App-Rollen keinen Zugriff haben. Meta verlangt dafür je Recht eine
  Begründung und einen Screencast des Ablaufs.
- **Unternehmensverifizierung:** Voraussetzung für Advanced Access. Läuft über das Business
  Portfolio der Agentur (Handelsregister, Adresse, Domain).
- **Datenschutz-URL:** `/datenschutz.html` ist ein Platzhalter für die App-Einstellungen. Live
  braucht es echte Datenschutzhinweise mit Verantwortlichem, Zweck, Speicherdauer und
  Löschweg, dazu ein Impressum und eine Anleitung zur Datenlöschung (Data Deletion URL).
- **Token ohne Personenbindung:** Statt des Seiten-Tokens eines persönlichen Kontos ein
  System-User-Token aus dem Business Manager, damit die Anbindung nicht an einer Person hängt.
- **Zugriff auf Kundenseiten:** Die Agentur braucht über den Business Manager Zugriff auf die
  Seite und im Leads Access Manager der Seite die Freigabe für die App.
- **Betrieb:** feste Domain mit HTTPS, Backup des Volumes, Monitoring auf `/api/health` und auf
  fehlgeschlagene Abrufe, ein echtes Login statt Basic Auth, wenn mehrere Personen arbeiten.
- **Datenschutz im Betrieb:** Auftragsverarbeitungsvertrag mit dem Kunden, Löschfristen für
  Leads, Zugriff nur für berechtigte Personen.

## Risiken und Grenzen

- **Webhooks sind nicht garantiert.** Meta wiederholt fehlgeschlagene Zustellungen bis zu 36
  Stunden, danach ist die Meldung weg. Ein Abgleich über `GET /{form-id}/leads` (z. B. stündlich)
  würde verpasste Leads nachholen; den gibt es noch nicht.
- **Token kann jederzeit ungültig werden:** Passwortänderung, entfernte Rechte, ein Wechsel der
  Seitenrollen. Der Dienst meldet das sichtbar, holt die Leads aber erst nach einem neuen Token
  nach.
- **Meta kann die App sperren** (Richtlinien, Datennutzungsprüfung). Dann scheitert jeder Aufruf
  mit „API access blocked“, bis die Sperre im App-Dashboard aufgehoben ist.
- **API-Versionen laufen aus:** Jede Graph-API-Version wird etwa zwei Jahre unterstützt.
  `META_GRAPH_API_VERSION` muss rechtzeitig angehoben und getestet werden.
- **Abruf im Prozess:** Wird der Container genau während eines Abrufs neu gestartet, bleibt der
  Lead auf „Wird abgerufen“ stehen. Eine Job-Queue (z. B. das Tasks-Framework von Django 6 mit
  Datenbank-Backend) würde das lösen; für die Lead-Menge einer Kampagne reicht der Thread-Pool.
- **Eine Instanz, SQLite:** gut für einen Kunden und einige tausend Leads; für mehrere Instanzen
  oder viele Mandanten wäre PostgreSQL der nächste Schritt.
- **Personenbezogene Daten:** Name, E-Mail und Telefon liegen unverschlüsselt in SQLite.
  Basic Auth schützt das Dashboard nur, wenn HTTPS aktiv ist (Caddy bzw. ngrok).
- **Formularwechsel:** Ein neues oder dupliziertes Formular landet bei „nicht zugeordnet“, bis
  seine ID in `config/campaigns.json` steht. Das ist gewollt, muss aber bei jeder neuen Kampagne
  mitgepflegt werden.

## Troubleshooting während der Entwicklung

**Meta hat den API-Zugriff der App gesperrt.** Mitten in der Entwicklung schlug jeder Aufruf
der Graph API fehl, auch die Token-Prüfung mit dem App-Token selbst:

```
API access blocked. (Code 200, Subcode 5258005)
```

Am Code lag es nicht: Webhook, Signatur und Zuordnung liefen weiter, nur der Lead-Abruf bei Meta
nicht. Ein neuer Token half ebenfalls nicht. Die Ursache lag beim verifizierten
Meta-Entwicklerkonto, über das die App läuft: Solange es Probleme mit dem Konto gab, war auch der
API-Zugriff der App gesperrt. Erst nachdem der Zugriff über developers.facebook.com
wiederhergestellt war, lieferte die API wieder Daten. Die bis dahin gespeicherten Test-Leads
ließen sich danach ohne Datenverlust erneut abrufen.

Was ich daraus übernommen habe:

- Der Dienst erkennt diesen Fall jetzt gesondert (`app_blocked`) und meldet, dass ein neuer Token
  nicht hilft und das App-Dashboard der richtige Ort ist. Vorher hätte die Meldung „Berechtigung
  fehlt“ in die falsche Richtung geführt.
- Für den Live-Betrieb heißt das: Die Meta-App sollte über ein verifiziertes Business-Konto der
  Agentur laufen, nicht über ein persönliches Entwicklerkonto (siehe
  [Was für den Live-Betrieb noch fehlt](#was-für-den-live-betrieb-noch-fehlt)).

Weitere typische Fehlerbilder und die Prüfreihenfolge stehen in
[docs/troubleshooting.md](docs/troubleshooting.md).

## Einsatz von KI-Werkzeugen

Bei diesem Projekt habe ich Claude (Anthropic) über Claude Code als Programmierassistenten
eingesetzt, und zwar für:

- Recherche zu Details der Meta-Graph-API (Fehlercodes, Rechte, Webhook-Format) und Abgleich mit
  der offiziellen Dokumentation,
- Vorschläge und Umsetzung von Code, Tests und Templates, die ich geprüft, getestet und
  angepasst habe,
- die Umstellung des ursprünglichen Node/React-Prototyps auf Django und htmx,
- Formulierung und Korrekturlesen der Dokumentation.

Anforderungsanalyse, Architekturentscheidungen, die Einrichtung der Meta-App und der Testseite
sowie die Tests mit echten Test-Leads habe ich selbst gemacht.
