# Force-Velocity-Lab

Testsoftware für Coaches: Last-Geschwindigkeits- und Last-Leistungs-Profile aus GymAware-Daten,
mit 1RM-Schätzung inkl. 90-%-Intervall. Nachfolger der Einzeldatei-App „VBT-Profil“
(Konzept und Arbeitsplan: `../docs/VBT-Force-Velocity-Konzept.md`).

## Stand

- Rechen-Engine aus der VBT-Profil-App übernommen, modular und getestet. **Parität geprüft:**
  1RM, Pmax, R² und alle Warnhinweise sind auf dem Testdatensatz vom 11.09.2026 identisch.
- 90-%-Intervall für das 1RM und Konfidenzband im Diagramm
- Übungskatalog (Bench-Press-Varianten, Bench Pull, Back/Front Squat, Split Squat, Power Clean,
  Power Snatch, Trap Bar und Barbell Deadlift) mit Standardwerten, Metrik und Begründung
- **GymAware Cloud:** Abgleich direkt über die API, gezielt nach Personen oder Gruppen
- **Stufentest-Erkennung:** Profiltests werden von Trainingseinheiten unterschieden, Protokoll-Check
  (3 Wdh. bis zur Umstiegsgeschwindigkeit, danach Einzelwiederholungen), gemessenes Maximum
- **Individuelle Geschwindigkeit bei 1RM** pro Person und Übung (Vorrang vor dem Wert der Übung),
  mit Übernahme der gemessenen Geschwindigkeit am Maximum oder des Mittels aus mehreren Tests
- **Zentrale Datenbank für mehrere Coaches** (SQLite, eine Datei auf dem Server), Benutzer mit Passwort,
  tägliche Sicherung; Änderungen sehen alle Coaches nach spätestens 15 Sekunden
- **LVP 2.0:** wahlweise robuste Gerade (Huber), Genauigkeit der Schätzung gegen das gemessene Maximum
  (pro Person und je Übung), Tagesform aus den Sätzen eines Trainingstags, deutliche Veränderungen im Verlauf
- **Rep Builder** nach Mladen Jovanović (STMr): Reps-Max-Modelle, RIR/RPE, % 1RM oder Zielgeschwindigkeit,
  erwartete Geschwindigkeit der ersten und letzten Wiederholung, Velocity-Loss-Grenze, Blöcke über mehrere
  Wochen mit vier Anpassungsmethoden, für eine Person oder das ganze Team, CSV und Druck
- **Kraft-Geschwindigkeits-Profil** für Hantelübungen: F0, V0, Pmax, S_FV (mit Mean Force aus GymAware)
- **Berichte:** Profilblatt je Person (alle Übungen, Rang im Team) und Bericht zur Trainingseinheit
  (Volumen, Velocity-Loss, Tagesform), druckbar bzw. als PDF
- **V0 – Geschwindigkeit bei 0 kg Zusatzlast:** Profilgerade gestrichelt bis 0 kg verlängert, als Kachel neben dem 1RM,
  im Diagramm markiert und im PDF; zum Vergleich mit dem Squat Jump (V0 aus Mean Velocity ≈ halbe Absprunggeschwindigkeit)
- **Unsicherheit des 1RM (CV)** wie bei GymAware: „± kg“ (Standardfehler der Schätzung) und CV in % des 1RM,
  als Kachel, in Verlauf, Team-Tabelle, CSV und PDF; im Diagramm als farbiger Korridor um die Gerade
  (grün bis 2,5 %, gelb bis 5 %, rot darüber), der die Geschwindigkeit bei 1RM genau bei 1RM ± SE schneidet
- **PDF-Bericht zum Profiltest** (Knopf „PDF-Bericht“ in Athlet:in und Berichte, „PDF-Bericht für alle“ im Team):
  Übersicht mit allen Übungen des Termins (1RM mit 90-%-Intervall, gemessenes Maximum, 1RM/KG, Veränderung
  zum Vortest, V0, Pmax, F0), Kernaussagen, Testablauf und Methode; je Übung Kennwerte, Last-Geschwindigkeits-
  und Leistungsdiagramm mit Vortest, Trainingslasten mit Zielgeschwindigkeit, Kraft-Geschwindigkeits-Profil,
  alle Sätze, Hinweise zur Datenqualität. Team-PDF mit Deckblatt (Rangliste je Übung)
- **Entwicklung im PDF:** je Übung eine Entwicklungsseite (Veränderung erster → letzter Test, Trend je 4 Wochen,
  Einordnung in Worten, 1RM-Verlauf mit 90-%-Bereich und gemessenem Maximum, alle Profilgeraden übereinander,
  Geschwindigkeit bei gleicher Last, Verläufe von V0, Pmax und F0, Tabelle aller Tests). Eigener
  „PDF-Entwicklungsbericht“ über alle Übungen und Tests einer Person (Athlet:in und Berichte)
- Import mehrerer CSV-Dateien, Team-Export als CSV (Excel-tauglich), Druckansicht, Verlauf

## Starten per Doppelklick

- **Windows:** `Start-Velocity.bat` doppelklicken. **Mac:** `Start-Velocity.command`.
- Beim ersten Start und nach jedem Update werden Pakete installiert bzw. die App neu gebaut (einmalig, kurz).
- Danach öffnet sich der Browser mit **http://localhost:8788**. Das schwarze Fenster offen lassen; Schließen beendet die App.
- Läuft die App schon, öffnet ein weiterer Doppelklick nur den Browser.
- Verknüpfung auf den Desktop: Rechtsklick auf `Start-Velocity.bat` → *Senden an* → *Desktop (Verknüpfung erstellen)*.

**Mehrere Programme gleichzeitig:** Jedes Programm braucht einen eigenen Port. Force-Velocity-Lab nutzt **8788**
(z. B. Jump Analyzer 8787, Sprint 8789). Ändern: in `Start-Velocity.bat` die Zahl bei `set PORT=` anpassen.
Der Browser speichert lokale Daten je Adresse inklusive Port; die Server-Datenbank ist davon nicht betroffen.

## Betriebsarten

| | Speicherort der Daten | Für |
|---|---|---|
| **Firmenserver** (`npm start`) | zentrale Datenbank `server/data/fvlab.sqlite` | mehrere Coaches, Normalbetrieb |
| **Einzeldatei** (`npm run build:single`) | nur im jeweiligen Browser | offline, zum Weitergeben, ohne GymAware-Abgleich |

Die App erkennt selbst, ob sie vom Server mit Datenbank kommt. Oben rechts im Kopf steht
„Server-Datenbank · Name · gespeichert“ oder „Nur in diesem Browser gespeichert“.

## Auf dem Firmenserver installieren (Windows)

Voraussetzung: **Node.js ab Version 22.13** (empfohlen: aktuelle LTS-Version) von nodejs.org.

1. Ordner `vbt-lab` auf den Server kopieren, z. B. nach `C:\ForceVelocityLab`.
2. Eingabeaufforderung in diesem Ordner öffnen und einmalig ausführen:

   ```bash
   npm install
   npm run build
   ```

3. Für jeden Coach ein Passwort verschlüsseln (das Ergebnis beginnt mit `scrypt$`):

   ```bash
   node server/hash-password.mjs "Passwort-von-Anna"
   ```

4. `server/config.example.json` nach `server/config.local.json` kopieren und ausfüllen:

   ```json
   {
     "accountId": "GymAware-Account-ID",
     "token": "GymAware-API-Token",
     "host": "0.0.0.0",
     "port": 8788,
     "users": {
       "anna": "scrypt$…",
       "ben": "scrypt$…"
     }
   }
   ```

   Diese Datei enthält Zugangsdaten. Sie ist in `.gitignore` und darf nicht weitergegeben werden.
5. Starten und testen: `npm start`, dann im Browser eines anderen PCs `http://SERVERNAME:8788`.
   Falls die Seite nicht lädt, die Windows-Firewall für den Port öffnen
   (PowerShell als Administrator):

   ```bash
   New-NetFirewallRule -DisplayName "Force-Velocity-Lab" -Direction Inbound -Protocol TCP -LocalPort 8788 -Action Allow
   ```

6. **Automatisch mit Windows starten** – Aufgabenplanung („Task Scheduler“):
   *Einfache Aufgabe erstellen* → Trigger *Beim Start des Computers* → Aktion *Programm starten*:
   Programm `C:\Program Files\nodejs\node.exe`, Argumente `server\server.mjs`,
   *Starten in* `C:\ForceVelocityLab`. In den Eigenschaften: *Unabhängig von der Benutzeranmeldung ausführen*.
   (Alternativ als Windows-Dienst mit NSSM.)

### Daten aus einem Browser übernehmen

Wer die App bisher lokal benutzt hat, sieht beim ersten Öffnen über den Server unter *Daten* das Angebot
„Daten aus diesem Browser übernehmen?“. Übernehmen fügt die Sätze zur gemeinsamen Datenbank hinzu;
was dort schon vorhanden ist, bleibt unverändert.

### Sicherung

- Der Server legt täglich eine Kopie in `server/data/backups/` an und behält die letzten 30
  (`backupKeep`). Diesen Ordner in die normale Datensicherung der Firma aufnehmen.
- Unter *Daten → Datenbestand → Sicherung jetzt herunterladen* gibt es jederzeit eine aktuelle Kopie.
- Wiederherstellen: Server stoppen, `server/data/fvlab.sqlite` durch die Sicherung ersetzen
  (Dateien `fvlab.sqlite-wal` und `-shm` daneben löschen), Server starten.

### Update auf eine neue Version

Server stoppen, neue Programmdateien über den Ordner kopieren, **`server/config.local.json` und
`server/data/` behalten**, dann `npm install` und `npm run build`, Server starten.

### HTTPS (empfohlen)

Ohne HTTPS gehen Passwörter unverschlüsselt durchs Firmennetz. Zertifikat und Schlüssel (PEM-Dateien,
z. B. von der IT) eintragen, dann läuft die App unter `https://SERVERNAME:8788`:

```json
"tlsCert": "C:/ForceVelocityLab/cert/server.crt",
"tlsKey": "C:/ForceVelocityLab/cert/server.key"
```

### Alle Einstellungen

| `config.local.json` | Umgebungsvariable | Standard | Bedeutung |
|---|---|---|---|
| `accountId`, `token` | `GYMAWARE_ACCOUNT_ID`, `GYMAWARE_TOKEN` | – | GymAware-Zugang (Settings → Tokens) |
| `users` | – | – | Coaches: Name → Passwort-Hash |
| `appUser`, `appPassword` | `APP_USER`, `APP_PASSWORD` | – | einzelner gemeinsamer Zugang (Alternative zu `users`) |
| `host`, `port` | `HOST`, `PORT` | `127.0.0.1`, `8788` | `0.0.0.0` = im Netz erreichbar |
| `dbPath` | `DB_PATH` | `server/data/fvlab.sqlite` | `off` = keine zentrale Datenbank |
| `backupDir`, `backupKeep` | `BACKUP_DIR`, `BACKUP_KEEP` | `server/data/backups`, `30` | tägliche Sicherung |
| `tlsCert`, `tlsKey` | `TLS_CERT`, `TLS_KEY` | – | HTTPS |
| – | `FVLAB_CONFIG` | `server/config.local.json` | anderer Ort der Konfigurationsdatei |

## Was die Coaches teilen

Gemeinsam (in der Datenbank): Sätze, ausgeschlossene Sätze, Einstellungen der Übungen, individuelle
Geschwindigkeiten bei 1RM, eigene Gruppen, Stufentest-Ablauf, Mindestweg, Rundung.
Pro Browser: Vergleichsauswahl, gewählte Gruppe, „nur Profiltests“, Auswahl für den GymAware-Abgleich.

Ändern zwei Coaches gleichzeitig, bleiben beide Änderungen erhalten, solange sie verschiedene Einträge
betreffen (z. B. verschiedene Sätze). Beim selben Eintrag gilt die zuletzt gespeicherte Änderung.

## Entwicklung

```bash
npm run dev     # Live-Reload; parallel `npm start` für die /api-Routen
npm test        # Rechenkern, Abgleich, Datenbank
```

## Struktur

```
src/engine/   Rechenkern (rein funktional, ohne UI): CSV, GymAware, Übungskatalog, Statistik, Profil,
              Stufentests, LVP 2.0 (lvp.ts), Rep Builder (repbuilder.ts), Kraft-Geschwindigkeit (fv.ts)
src/ui/       Ansichten (Athlet:in, Vergleich, Team, Rep Builder, Berichte, Daten), Diagramm, Speicher, Server-Abgleich
server/       Server ohne Abhängigkeiten: Auslieferung, GymAware-Proxy, Datenbank, Benutzer
```
