# Meta-Einrichtung: Schritt für Schritt

Diese Anleitung beschreibt, wie du mit **kostenlosen Mitteln** alles einrichtest, damit Leads aus
einem Facebook-Lead-Formular bei leadflow ankommen: Entwicklerkonto, Testseite, zwei
Lead-Formulare, Meta-App, Zugangsschlüssel, Tunnel und Webhook.

> **Hinweis:** Meta ändert die Oberflächen von developers.facebook.com und der Business Suite
> regelmäßig. Menüpunkte können anders heißen als hier beschrieben. Die API-Aufrufe
> (Graph API) bleiben dagegen stabil.

## Überblick

```mermaid
flowchart LR
    U[Testperson füllt<br/>Lead-Formular aus] --> M[Meta]
    M -- "Webhook (nur IDs)<br/>signiert mit App Secret" --> T[ngrok-Tunnel<br/>HTTPS]
    T --> L[leadflow<br/>/webhooks/meta]
    L -- "GET /{leadgen_id}<br/>mit Page Access Token" --> M
    L --> DB[(SQLite)]
    DB --> UI[Dashboard]
```

| Was                   | Wo                                    | Landet in `.env` als     |
| --------------------- | ------------------------------------- | ------------------------ |
| App-ID                | App-Dashboard → App-Einstellungen     | `META_APP_ID`            |
| App Secret            | App-Dashboard → App-Einstellungen     | `META_APP_SECRET`        |
| Verify Token          | denkst du dir aus                     | `META_VERIFY_TOKEN`      |
| Page Access Token     | `python manage.py meta_token`         | `META_PAGE_ACCESS_TOKEN` |
| ngrok Authtoken       | dashboard.ngrok.com                   | `NGROK_AUTHTOKEN`        |
| ngrok Domain          | dashboard.ngrok.com → Domains         | `NGROK_DOMAIN`           |
| Seiten- & Formular-ID | Graph API Explorer (`/leadgen_forms`) | `config/campaigns.json`  |

---

## Teil 1 – Konten, Seite und Formulare

### Schritt 1: Meta-Entwicklerkonto

1. Mit deinem Facebook-Konto auf <https://developers.facebook.com> anmelden.
2. **Get Started / Loslegen** → als Entwickler registrieren (Telefonnummer bestätigen).

### Schritt 2: Facebook-Testseite anlegen

1. <https://www.facebook.com/pages/create> öffnen.
2. Name z. B. **„Leadflow Testseite“**, Kategorie z. B. „Marketingagentur“.
3. Du bist automatisch Admin der Seite. Das reicht: Ohne Business-Portfolio hat jeder Seiten-Admin
   Zugriff auf die Leads.

### Schritt 3: Zwei Lead-Formulare („Sofortformulare“) anlegen

1. <https://business.facebook.com> öffnen → die Testseite auswählen.
2. **Alle Tools → Sofortformulare** (engl. _Instant Forms_) → **Formular erstellen**.
3. **Formular A**, z. B. „Formular A – Beratungsanfrage“:
   - Fragen: _Vollständiger Name_, _E-Mail_, _Telefonnummer_
   - Eine eigene Frage, z. B. „Wofür interessierst du dich?“ (Auswahl: Website, Social Media, SEO)
4. **Formular B**, z. B. „Formular B – Rückrufwunsch“:
   - Fragen: _Vollständiger Name_, _E-Mail_, _Telefonnummer_
   - Eine eigene Frage, z. B. „Wann dürfen wir dich anrufen?“
5. **Datenschutzrichtlinie** ist ein Pflichtfeld. Trage ein:
   `https://<deine-ngrok-domain>/datenschutz.html` (diese Seite liefert leadflow selbst aus).
6. Beide Formulare **veröffentlichen**, nicht als Entwurf speichern.

### Schritt 4: ngrok-Tunnel vorbereiten

Meta braucht eine öffentliche **HTTPS**-Adresse mit gültigem Zertifikat. Selbst signierte Zertifikate
werden nicht akzeptiert.

1. Kostenloses Konto auf <https://dashboard.ngrok.com> anlegen.
2. **Your Authtoken** kopieren → `NGROK_AUTHTOKEN` in `.env`.
3. **Domains** → die kostenlose statische Domain anlegen (z. B. `xyz-abc.ngrok-free.app`) →
   `NGROK_DOMAIN` in `.env`.

Der Vorteil der statischen Domain ist, dass die Webhook-URL bei Meta bei jedem Neustart gleich
bleibt.

---

## Teil 2 – Meta-App

### Schritt 5: App erstellen

1. <https://developers.facebook.com/apps> → **App erstellen**.
2. App-Name z. B. **„Leadflow Dev“**, Kontakt-E-Mail eintragen.
3. Anwendungsfall: **„Andere“** → App-Typ **„Business“**.
   (Falls angeboten, passt auch ein Anwendungsfall rund um _Lead Ads / Marketing API_.)
4. Ein Business-Portfolio ist nicht nötig. Den Schritt kannst du überspringen.

### Schritt 6: App-ID, App Secret und Verify Token

1. **App-Einstellungen → Allgemeines**:
   - **App-ID** → `META_APP_ID`
   - **App-Geheimcode** anzeigen → `META_APP_SECRET`
2. Verify Token erzeugen und als `META_VERIFY_TOKEN` eintragen:

   ```bash
   openssl rand -hex 24
   ```

3. Auf derselben Seite eintragen (wird für den Live-Modus in Schritt 10 gebraucht):
   - **Datenschutzrichtlinien-URL:** `https://<deine-ngrok-domain>/datenschutz.html`
   - **Kategorie:** z. B. „Business und Seiten“
   - **App-Symbol** (1024 × 1024 px, beliebiges Logo)

### Schritt 7: Page Access Token holen

Der Dienst ruft jeden Lead mit einem **Page Access Token** ab. Ein Token aus dem Explorer läuft nach
etwa 1–2 Stunden ab. Deshalb tauschen wir ihn gegen einen **dauerhaften** Seiten-Token.

1. <https://developers.facebook.com/tools/explorer> öffnen.
2. Rechts: **Meta App** = deine App, **Nutzer oder Seite** = _Nutzer-Token_.
3. Unter **Berechtigungen** hinzufügen:
   `pages_show_list`, `pages_read_engagement`, `pages_manage_metadata`, `pages_manage_ads`,
   `leads_retrieval`, `ads_management`
4. **Generate Access Token** → im Dialog die **Testseite auswählen** und alles bestätigen.
5. Den Token tauschen lassen (`META_APP_ID` und `META_APP_SECRET` müssen in der `.env` stehen):

   ```bash
   python manage.py meta_token --write
   ```

   Der Befehl fragt nach dem Token aus dem Explorer. Es tauscht ihn gegen einen langlebigen
   Nutzer-Token, holt daraus den Seiten-Token **ohne Ablaufdatum** und schreibt ihn als
   `META_PAGE_ACCESS_TOKEN` in die `.env`. Ohne `--write` wird der Token nur angezeigt.

<details>
<summary>Alternativ von Hand, ohne den Befehl</summary>

1. Den Token in den **Access Token Debugger** kopieren
   (<https://developers.facebook.com/tools/debug/accesstoken>) → **Zugriffsschlüssel verlängern**.
   Du erhältst einen langlebigen **Nutzer**-Token (ca. 60 Tage).
2. Im Explorer mit diesem Token `GET /me/accounts?fields=id,name,access_token` abfragen. Das
   `access_token` der Testseite ist der Seiten-Token ohne Ablaufdatum, die `id` die Seiten-ID.

</details>

Kontrolle:

```bash
python manage.py meta_check
```

Der Check zeigt Typ, Ablaufdatum und fehlende Berechtigungen des Tokens.

### Schritt 8: Formular-IDs ermitteln

Im Explorer mit dem Seiten-Token:

```
GET /<SEITEN-ID>/leadgen_forms?fields=id,name,status
```

Trage Seiten-ID und die beiden Formular-IDs in die Kampagnen-Zuordnung ein:

```bash
cp config/campaigns.example.json config/campaigns.json
```

In `config/campaigns.json` ersetzt du `pageId` und die beiden `forms[].id` durch deine echten
IDs. Die Namen kannst du frei wählen, sie erscheinen so im Dashboard.

---

## Teil 3 – Webhook verbinden

> Für diese Schritte muss leadflow laufen und über den Tunnel erreichbar sein:
>
> ```bash
> docker compose --profile tunnel up --build
> ```
>
> Kontrolle: `https://<deine-ngrok-domain>/api/health` liefert `"status":"ok"`.

### Schritt 9: Webhooks-Produkt einrichten

1. App-Dashboard → **Produkt hinzufügen → Webhooks → Einrichten**.
2. Im Auswahlfeld das Objekt **„Page“ / „Seite“** wählen → **Dieses Objekt abonnieren**.
3. **Callback-URL:** `https://<deine-ngrok-domain>/webhooks/meta`
   **Verifizierungstoken:** der Wert aus `META_VERIFY_TOKEN`
4. **Bestätigen und speichern**. Meta sendet jetzt einen Prüfaufruf
   (`GET …?hub.mode=subscribe&hub.verify_token=…&hub.challenge=…`). leadflow prüft das Token und
   antwortet mit der Challenge.
5. In der Feldliste das Feld **`leadgen`** abonnieren.

### Schritt 10: App live schalten

Laut Meta-Dokumentation funktioniert das **Lead Ads Testing Tool nicht im Entwicklungsmodus**.

1. Oben im App-Dashboard den Schalter **App-Modus: Entwicklung → Live** umlegen (je nach
   Oberfläche auch unter **Veröffentlichen**).
2. Falls Meta etwas anmahnt: Meist fehlen noch Datenschutz-URL, Kategorie oder App-Symbol (siehe
   Schritt 6).

Die Berechtigungen haben ohne App-Prüfung nur _Standard Access_. Das genügt, solange nur Personen
mit einer Rolle in der App (du als Admin) und deren eigene Seiten beteiligt sind.

### Schritt 11: App für die Seite abonnieren

Die App bekommt Webhooks einer Seite erst, wenn sie auf der Seite **installiert** ist. Dazu im
Graph API Explorer mit dem Seiten-Token senden:

```
POST /<SEITEN-ID>/subscribed_apps?subscribed_fields=leadgen
```

Antwort: `{"success": true}`. Zur Kontrolle:

```
GET /<SEITEN-ID>/subscribed_apps
```

Hier muss deine App in `data` auftauchen.

### Schritt 12: Test-Lead abschicken

1. <https://developers.facebook.com/tools/lead-ads-testing> öffnen.
2. Seite und **Formular A** wählen → **Lead erstellen**.
3. **Status verfolgen** zeigt, ob Meta den Webhook zustellen konnte (_success_ / _failed_ mit
   `error_code`).
4. Der Lead erscheint im leadflow-Dashboard unter **Kampagne A**.

> **Pro Formular gibt es nur einen Test-Lead.** Für einen neuen musst du den vorhandenen im Testing
> Tool erst löschen.

---

## Rechte und wofür sie gebraucht werden

| Berechtigung            | Wofür                                                                                     |
| ----------------------- | ----------------------------------------------------------------------------------------- |
| `leads_retrieval`       | Lead-Inhalte (`field_data`: Name, E-Mail, Antworten) über `GET /{leadgen_id}` lesen       |
| `pages_manage_metadata` | App per `POST /{page-id}/subscribed_apps` für Webhooks der Seite abonnieren               |
| `pages_show_list`       | Verwaltete Seiten auflisten (`/me/accounts`) und so den Seiten-Token erhalten             |
| `pages_read_engagement` | Seiteninhalte und Metadaten lesen, von Meta für den Lead-Abruf vorausgesetzt              |
| `pages_manage_ads`      | Lead-Formulare der Seite lesen (`/leadgen_forms`)                                         |
| `ads_management`        | Werbeanzeigen-Felder eines Leads lesen (`ad_id`, `campaign_id`) – relevant bei echten Ads |

## Alles prüfen

```bash
python manage.py meta_check
```

Der Befehl prüft der Reihe nach Konfiguration, Token (Gültigkeit, Typ, Ablauf, Rechte), Seite,
Webhook-URL im App-Dashboard und das Abo der Seite.

## Häufige Stolpersteine

| Symptom                                                      | Ursache / Lösung                                                                                                                |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------- |
| „Callback-URL konnte nicht bestätigt werden“                 | Tunnel läuft nicht, falsche URL oder `META_VERIFY_TOKEN` stimmt nicht überein                                                   |
| Testing Tool: Status bleibt _pending_/_failed_               | App nicht für die Seite abonniert (Schritt 11), Feld `leadgen` nicht abonniert (Schritt 9)                                      |
| Testing Tool nicht nutzbar                                   | App noch im Entwicklungsmodus (Schritt 10)                                                                                      |
| Webhook kommt an, Abruf scheitert mit Code 190               | Token abgelaufen oder widerrufen → Schritt 7 wiederholen, dann im Dashboard „Erneut abrufen“                                    |
| Abruf scheitert mit Code 200/10                              | Berechtigung fehlt (meist `leads_retrieval`) oder Seite nutzt den Leads Access Manager                                          |
| Neuer Test-Lead lässt sich nicht erstellen                   | Pro Formular nur ein Test-Lead → alten im Testing Tool löschen                                                                  |
| Testing Tool: „Required permissions are missing for the app“ | Lead stammt von einem Konto ohne App-Rolle, die App hat nur Standard Access → Konto als Tester eintragen oder `meta_sync_leads` |

## Quellen

- [Webhooks for Lead Ads (Meta)](https://developers.facebook.com/documentation/ads-commerce/marketing-api/guides/lead-ads/quickstart/webhooks-integration)
- [Retrieving Leads (Meta)](https://developers.facebook.com/documentation/ads-commerce/marketing-api/guides/lead-ads/retrieving)
- [Webhooks – Getting Started (Meta)](https://developers.facebook.com/docs/graph-api/webhooks/getting-started)
- [Lead Ads Testing & Troubleshooting (Meta)](https://developers.facebook.com/documentation/ads-commerce/marketing-api/guides/lead-ads/testing-troubleshooting)
