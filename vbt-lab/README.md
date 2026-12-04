# Force-Velocity-Lab

Testsoftware für Coaches: Last-Geschwindigkeits- und Last-Leistungs-Profile aus GymAware-Daten,
mit 1RM-Schätzung inkl. 90-%-Intervall. Nachfolger der Einzeldatei-App „VBT-Profil“
(Konzept und Arbeitsplan: `../docs/VBT-Force-Velocity-Konzept.md`).

## Stand (Phase 1 – Fundament)

- Rechen-Engine aus der VBT-Profil-App übernommen, modular und getestet. **Parität geprüft:**
  1RM, Pmax, R² und alle Warnhinweise sind auf dem Testdatensatz vom 11.09.2026 identisch.
- Neu: 90-%-Intervall für das 1RM und Konfidenzband im Diagramm
- Neu: Übungskatalog (Bench-Press-Varianten, Bench Pull, Back/Front Squat, Split Squat, Power Clean,
  Power Snatch, Trap Bar und Barbell Deadlift) mit Standardwerten, Metrik (Mean oder Peak Velocity) und Begründung
- Neu: Peak Velocity für Gewichtheberübungen; dort standardmäßig keine 1RM-Schätzung
- Neu: Import mehrerer CSV-Dateien, Löschen einzelner Testtermine, Team-Export als CSV (Excel-tauglich),
  Druckansicht, Δ 1RM und V0 im Verlauf, Rundung der Trainingslasten einstellbar
- Keine Personendaten mehr in der ausgelieferten Datei; Beispieldaten mit fiktiven Personen
- Speicherung im Browser (IndexedDB)
- Server für die GymAware-Cloud-Anbindung: Token bleibt auf dem Server, Verbindungstest eingebaut.
  **Der automatische Import folgt, sobald die API-Felder mit echten Zugangsdaten geprüft sind.**

## Starten

Voraussetzung: Node.js ab Version 18.

```bash
npm install
npm run build
npm start          # -> http://127.0.0.1:8787
```

Entwicklung mit Live-Reload: `npm run dev` (Server parallel mit `npm start` für die /api-Routen).

Offline-Variante als **eine einzige HTML-Datei** (wie die bisherige App, ohne GymAware-Sync):

```bash
npm run build:single   # -> dist-single/index.html
```

## GymAware-Zugang einrichten

1. In der GymAware Cloud unter *Settings → Tokens* Account-ID und API-Token erzeugen.
2. `server/config.example.json` nach `server/config.local.json` kopieren und ausfüllen
   (die Datei ist in `.gitignore` und kommt nie ins Repository), oder Umgebungsvariablen setzen:
   `GYMAWARE_ACCOUNT_ID`, `GYMAWARE_TOKEN`.
3. Server neu starten, in der App unter *Daten → GymAware Cloud → Verbindung testen*.
   Angezeigt werden nur Anzahl und Feldnamen der Datensätze, keine Personendaten.

## Als Webapp betreiben

Die App ist eine normale Webapp. Für den Betrieb im Netz:

- Server auf einem Rechner oder Hosting in der EU starten, `HOST=0.0.0.0`
- **Unbedingt** `APP_USER` und `APP_PASSWORD` setzen (Zugangsschutz) und HTTPS davorschalten
  (z. B. Reverse-Proxy wie Caddy oder nginx, oder ein Hosting-Anbieter mit TLS)
- Die Messdaten liegen derzeit im Browser des jeweiligen Geräts. Eine zentrale Datenbank
  für mehrere Coaches und Geräte ist Teil von Phase 2.

## Tests

```bash
npm test
```

## Struktur

```
src/engine/   Rechenkern (rein funktional, ohne UI): CSV, Übungskatalog, Statistik, Profil
src/ui/       Ansichten (Athlet:in, Vergleich, Team, Daten), Diagramm, Speicher
server/       Server: Auslieferung + GymAware-Proxy (ohne Abhängigkeiten)
```
