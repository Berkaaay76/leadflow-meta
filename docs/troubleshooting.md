# Fehlersuche: „Die App ist eingerichtet, aber es kommen keine Leads an“

Die Prüfung folgt dem Weg, den ein Lead nimmt: **Meta → Tunnel → Webhook → Graph API →
Datenbank → Dashboard**. Jede Stufe setzt die vorige voraus. Deshalb lohnt es sich, in dieser
Reihenfolge zu prüfen, statt an mehreren Stellen gleichzeitig zu ändern.

> **Abkürzung:** `python manage.py meta_check` prüft die Schritte 3–6 automatisch und sagt, was
> fehlt. Im Container: `docker compose exec app python manage.py meta_check`.

## 1. Läuft der Dienst?

```bash
curl http://localhost:3000/api/health
```

Kommt kein `"status":"ok"`: Container-Logs ansehen (`docker compose logs app`). Typisch sind eine
ungültige `.env` oder eine fehlerhafte `config/campaigns.json`. Beides meldet der Dienst beim Start
mit Klartext.

## 2. Ist der Dienst von außen per HTTPS erreichbar?

```bash
curl https://<deine-domain>/api/health
```

- Tunnel läuft nicht oder die Domain hat sich geändert: Ohne statische Domain vergibt ngrok bei
  jedem Start eine neue URL, die bei Meta dann nicht mehr stimmt.
- Meta akzeptiert nur **HTTPS mit gültigem Zertifikat**, keine selbst signierten Zertifikate.

## 3. Kennt Meta die richtige Webhook-URL?

`python manage.py meta_check` → **Webhook-URL**. Dort muss die aktuelle URL `…/webhooks/meta` stehen, mit
Objekt **Page** und Feld **leadgen**.

- Steht dort eine alte Tunnel-URL: im App-Dashboard unter _Webhooks_ neu eintragen und bestätigen.
- Schlägt die Bestätigung fehl, ist `META_VERIFY_TOKEN` nicht identisch mit dem Wert im Dashboard
  (Log: „Webhook-Verifizierung abgelehnt“).

## 4. Ist die App für die Seite abonniert?

`python manage.py meta_check` → **Seiten-Abo**. Ohne Abo schickt Meta für diese Seite gar nichts.
Abhilfe: im Graph API Explorer mit dem Seiten-Token
`POST /<SEITEN-ID>/subscribed_apps?subscribed_fields=leadgen` senden (siehe
[meta-setup.md](meta-setup.md), Schritt 11).

Häufig übersehen:

- Das Abo gilt **pro Seite**. Für eine weitere Seite muss es erneut eingerichtet werden.
- Hat die Seite in ihren Einstellungen die Plattform **„Apps“ deaktiviert**, kommen ebenfalls
  keine Webhooks an.

## 5. Ist die App im richtigen Modus?

Das **Lead Ads Testing Tool funktioniert laut Meta nicht im Entwicklungsmodus**. Für Test-Leads
muss die App live sein. Ohne App-Prüfung erreichen dann nur Personen mit einer Rolle in der App
die Daten.

## 6. Kommt der Webhook an, aber der Lead bleibt unvollständig?

Dann liegt das Problem beim **Abruf**, nicht beim Empfang. Der Lead steht mit Fehlergrund in der
Datenbank, die Meldung erscheint im Dashboard und im Log:

| Fehlergrund          | Bedeutung und Abhilfe                                                                                                           |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `token_invalid`      | Token abgelaufen/widerrufen (Code 190) → `python manage.py meta_token --write`, Dienst neu starten                              |
| `app_blocked`        | Meta hat den API-Zugriff der App gesperrt (Code 200/5258005) → App-Dashboard öffnen, Warnung lesen; ein neuer Token hilft nicht |
| `permission_missing` | Recht fehlt, meist `leads_retrieval` (Code 10/200), oder Leads Access Manager der Seite                                         |
| `lead_not_found`     | Lead gelöscht oder gehört zu einer anderen Seite als der Token (Code 100/33)                                                    |
| `rate_limited`       | Zu viele Anfragen → später erneut abrufen                                                                                       |
| `meta_unavailable`   | Meta oder Netzwerk vorübergehend gestört (bereits automatisch wiederholt)                                                       |
| `not_configured`     | `META_PAGE_ACCESS_TOKEN` fehlt                                                                                                  |

Nach der Ursachenbehebung alle fehlgeschlagenen Abrufe nachholen: im Dashboard-Hinweis
„… konnten nicht vollständig abgerufen werden“ auf **Erneut abrufen** klicken.

## 6a. Lässt sich überhaupt ein Test-Lead erzeugen?

Das Testing Tool meldet Fehler oft nur als „Leider ist etwas schiefgelaufen“. Bei der Einrichtung
dieses Projekts gab es dafür zwei Ursachen, beide außerhalb des Dienstes:

- **Datum/Uhrzeit- oder Termin-Fragen im Formular:** Für solche Formulare erzeugt Meta keine
  Test-Leads (`POST /{form-id}/test_leads` → Code 100/33). Abhilfe: Formular duplizieren, die Frage
  als Multiple Choice anlegen. Das Duplikat hat eine **neue Formular-ID** → in
  `config/campaigns.json` nachtragen.
- **Browser blockiert Facebook-Skripte** (z. B. Brave Shields, Werbeblocker): Das Tool selbst
  scheitert, obwohl Formular und App in Ordnung sind. Abhilfe: Schutz für
  `developers.facebook.com` abschalten oder anderen Browser nehmen.

Zur Abgrenzung lässt sich ein Test-Lead auch direkt per API erzeugen, mit dem Seiten-Token:

```
POST /{form-id}/test_leads
```

Klappt das, liegt das Problem nur an der Oberfläche des Tools. Pro Formular gibt es nur einen
Test-Lead; vor einem neuen muss der alte gelöscht werden.

## 7. Kommt überhaupt etwas an?

- **ngrok-Inspector** (<http://localhost:4040>): Zeigt jede eingehende Anfrage samt Antwort. Ist
  dort nichts zu sehen, sendet Meta nicht. Dann zurück zu Schritt 3 bis 5.
- **`401` im Log** („ungültige Signatur“): `META_APP_SECRET` gehört zu einer anderen App, oder
  ein Proxy verändert den Body.
- **Testing Tool → „Status verfolgen“**: zeigt, ob Meta zustellen konnte, und den `error_code`.

## 8. Lead ist da, aber „nicht zugeordnet“?

Das ist kein Fehler des Empfangs, sondern der Zuordnung. Der Grund steht am Lead:

- **Unbekanntes Formular:** Formular-ID fehlt in `config/campaigns.json`, z. B. bei einem neu
  angelegten oder duplizierten Formular, das eine neue ID bekommt.
- **Fremde Seite:** `pageId` in `config/campaigns.json` passt nicht zur Seite des Leads.
