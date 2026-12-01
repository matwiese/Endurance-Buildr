# VALD-Bridge für die Isometrie Kraft-Zeit-Analyse

Mit der Bridge fragst du ForceDecks-Tests (z. B. **Isometric Belt Squat**, Isometric Squat, IMTP) **direkt aus VALD** ab, nach Tenant, Gruppe, Athlet, Zeitraum und Testart, und importierst sie mit einem Klick in die Isometrie Kraft-Zeit-Analyse (`../Isometrie_Kraftanalyse.html`).

Übernommen aus dem Repository *Auswertungstools* (`vald-bridge/`). Gleiche Zugangsdaten, gleiche Bedienung.

## Warum eine Bridge?

Die VALD-API arbeitet mit **Client-ID und Client-Secret**. Diese Zugangsdaten dürfen nie im Browser liegen. Die Bridge ist ein kleiner Dienst auf deinem Rechner:

- Sie hält die Zugangsdaten und holt das Zugriffstoken.
- Sie spricht mit VALD und schneidet die Rohdaten in Einzelsprünge.
- Sie nimmt nur Anfragen vom eigenen Rechner an (127.0.0.1).
- Sie liefert die App unter **http://127.0.0.1:8787** gleich mit aus.

## 1. Zugang bei VALD beantragen (einmalig)

1. E-Mail an **support@vald.com** mit der Bitte um Zugang zur **External API**. Gib deine **Organisations-ID** aus VALD Hub an.
2. Bitte zusätzlich um die Freigabe für **ForceDecks test recordings** (Rohdaten). Ohne diese Freigabe liefert die API nur Kennwerte, keine Kraftkurven.
3. Du erhältst `clientId` und `clientSecret`. Der Link ist nur 7 Tage gültig, also sofort sichern.
4. Frag nach deiner **Region**, falls unklar: `euw` (Europa), `use` (USA) oder `aue` (Australien).

## 2. Einrichten

1. **Node.js ab Version 18** installieren (https://nodejs.org).
2. Zugangsdaten eintragen, am einfachsten so:
   - **Windows:** Doppelklick auf `zugangsdaten-einrichten-windows.bat`
   - **Mac:** Doppelklick auf `zugangsdaten-einrichten-mac.command` (beim ersten Mal: Rechtsklick → Öffnen)
   - **Terminal:** `node vald-bridge.mjs --setup`

   Danach Client-ID, Client-Secret und Region eingeben. Die Bridge legt daraus die Datei **`.env`** in ihrem Ordner an.
   Die `.env` niemals weitergeben oder in ein Git-Repository hochladen.

   Von Hand geht es auch: `.env.beispiel` in **`.env`** umbenennen und die Werte eintragen. Die Bridge findet die Datei auch,
   wenn sie unter Windows unbemerkt `.env.txt` heißt, als UTF-16 gespeichert ist oder einen Ordner höher liegt.

## 3. Starten

- **Windows:** Doppelklick auf `start-windows.bat`
- **Mac:** Doppelklick auf `start-mac.command` (beim ersten Mal: Rechtsklick → Öffnen)
- **Terminal:** `node vald-bridge.mjs`

Danach im Browser **http://127.0.0.1:8787** öffnen. Die Bridge liefert automatisch `../Isometrie_Kraftanalyse.html` aus (oder eine Datei, die per `BRIDGE_APP` in der `.env` gesetzt ist). In der App den Reiter wählen (z. B. **Isometric Belt Squat**), oben auf **„VALD-Import“** klicken, „Verbinden“, Filter setzen, „Tests suchen“ und „Ausgewählte importieren“. Die Tests landen im gerade offenen Reiter.

Der VALD-Import in der App ist **zentral**: Er sucht alle Testarten und verteilt die Tests automatisch auf die Reiter (Belt Squat → Isometric Belt Squat, CMJ → Countermovement Jump, SJ → Squat Jump). Die Zuordnung je Testart lässt sich in der Trefferliste ändern. Der eigene Reiter „VALD-Import“ im CMJ Analyzer funktioniert weiterhin ebenfalls.

Die App funktioniert auch per Doppelklick (als Datei geöffnet), solange die Bridge läuft. Nur die online veröffentlichte Version darf aus Sicherheitsgründen keine lokalen Dienste ansprechen.

## PDF-Export in einen Ordner

Läuft die Bridge, öffnen die Knöpfe „Einzel-PDFs in Ordner“, „… letzter Test in Ordner“ und „Diese in Ordner“ den **Ordnerdialog von Windows bzw. macOS**. Die Bridge schreibt die PDFs dann selbst in den gewählten Ordner, ohne Browser-Sperren und Abfragen. Das klappt auch ohne VALD-Zugangsdaten und auch, wenn die App per Doppelklick geöffnet ist. Die Bridge nimmt dafür nur Anfragen dieser App vom eigenen Rechner an und schreibt nur PDF-, Excel-, CSV- und ZIP-Dateien.

## Ausprobieren ohne VALD-Zugang

    node vald-bridge.mjs --mock ./mock

Die Bridge liest dann die ForceDecks-CSV-Dateien aus dem Ordner `mock` und tut so, als kämen sie aus der API. So lässt sich der ganze Ablauf testen. Im Ordner liegen zwei erfundene Belt-Squat-Messungen (`Demo_*`). Du kannst dort beliebige eigene ForceDecks-Exporte ablegen (Dateiname `Name-Testname-JJJJ_MM_TT-hh_mm_ss-Trial1.csv`). Eigene `.csv` im Ordner `mock` außer den Demo-Dateien werden nicht ins Git übernommen.

## Was die Bridge abfragt (VALD External APIs)

| Zweck | VALD-Endpunkt |
|---|---|
| Anmeldung (Token, gecacht) | `POST https://auth.prd.vald.com/oauth/token` |
| Tenants | External Tenants API `GET /tenants` |
| Gruppen | External Tenants API `GET /groups?tenantId=` |
| Athlet:innen | External Profiles API `GET /profiles?tenantId=&groupId=` |
| Tests | ForceDecks API `GET /tests?tenantId=&modifiedFromUtc=&profileId=` (seitenweise bis 204) |
| Trials (Sprünge) | ForceDecks API `GET /v2019q3/teams/{tenantId}/tests/{testId}/trials` |
| Rohdaten | ForceDecks API `GET /v2019q3/teams/{tenantId}/tests/{testId}/recording?includeSampleData=true` |

Hinweise:

- **Zeitraum:** Die VALD-API filtert Tests nach dem *Änderungsdatum*. Die Bridge filtert zusätzlich nach dem **Aufnahmedatum** im gewählten Zeitraum.
- **Gruppe:** Die Bridge holt die Athlet:innen der Gruppe und behält nur deren Tests.
- **Rohdaten:** Jede ForceDecks-Aufnahme enthält alle Wiederholungen eines Tests. Die Bridge schneidet sie anhand der Trial-Zeiten in einzelne Sprünge, mit 1,5 s Wiegephase davor und 1,0 s danach; einstellbar in `.env`. Jeder Sprung wird als CSV im ForceDecks-Stil an die App gegeben.
- **Testarten:** Die Testart-Kürzel kommen direkt aus VALD (z. B. **`IBSQT` Isometric Belt Squat**, `ISOSQT` Isometric Squat, `IMTP` Isometric Mid-Thigh Pull, `ISOT` Isometric Test). Unter welchem Kürzel euer Belt Squat in VALD gespeichert ist, zeigt die Trefferliste bei „Alle Testarten“ in der Spalte *Testart*.
- **Isometrie:** Die 1,5 s vor dem Trial-Start dienen als Ruhephase. Die App zieht daraus Körpergewicht/Vorspannung ab und setzt den Onset automatisch.
- **Rate Limit:** Bei zu vielen Anfragen (Antwort 429) wartet die Bridge automatisch und versucht es erneut.

## Fehlerbehebung

| Meldung | Ursache |
|---|---|
| „Bridge nicht erreichbar“ | Bridge läuft nicht, oder die App ist die veröffentlichte Online-Version. Die darf aus Sicherheitsgründen keine lokalen Dienste ansprechen. Nutze http://127.0.0.1:8787. |
| „Anmeldung bei VALD fehlgeschlagen (401)“ oder `invalid_client` | Client-ID oder Secret falsch, abgelaufen oder zurückgesetzt. |
| „Anmeldung bei VALD fehlgeschlagen (403)“ oder `access_denied` | Zugangsdaten sind gültig, aber der Client ist für die External API nicht freigeschaltet. Bei support@vald.com nachfragen und die Meldung aus dem Fenster mitschicken. |
| „Keine Zugangsdaten gefunden“ / Tenant-Feld leer | Im Ordner der Bridge gibt es keine `.env` mit gültigen Werten. Die Meldung nennt den Ordner und die gefundenen Dateien. Die `.env` muss **direkt neben `vald-bridge.mjs`** liegen (nicht im Ordner darüber eines anderen Pakets) und `VALD_CLIENT_ID=…`, `VALD_CLIENT_SECRET=…`, `VALD_REGION=…` enthalten. Kopien wie „.env - Kopie“ oder „.env.txt“ werden auch erkannt. Nach dem Kopieren genügt in der App erneut „Verbinden“, ein Neustart ist nicht nötig. |
| „Kein Zugriff … (403)“ bei recording | Die Freigabe für Rohdaten fehlt, bei support@vald.com anfragen. |
| Keine Tests gefunden | Zeitraum oder Testart prüfen. Tests liegen nur in der Region des Tenants. |
