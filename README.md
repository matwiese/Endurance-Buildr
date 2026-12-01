# Endurance-Buildr

## Isometrie Kraft-Zeit-Analyse (`Isometrie_Kraftanalyse.html`)

Eine einzige HTML-Datei: herunterladen, per Doppelklick im Browser öffnen, fertig. Es wird nichts installiert, die Messdaten verlassen den Rechner nicht.

| Reiter | Inhalt |
|---|---|
| Rückenstrecker, Rumpfbeuge, Isometric Belt Squat | Kraft-Zeit-Kurve mit Zeitleiste, Live-Werten, allen Kraft-/RFD-/Impuls-/Drehmoment-Endwerten, Personen, Vergleich (Gruppe, andere Teilnehmer, eigene Tests). Import von Kinvent- und ForceDecks-CSVs (mehrere Dateien gleichzeitig) und per **VALD-Import** |
| Countermovement Jump, Squat Jump | Der **CMJ Analyzer** aus dem Repository *JumpAnalysis* (`app/CMJ_Analyzer_offline_DJ.html`), unverändert eingebunden: FDL, FTC, Beurteilung, Video, Parameter-Auswahl, VALD-Import, File Manager, PDF-Report |

In jedem Reiter gibt es oben eine **Personenauswahl**: Sie zeigt nur die Versuche bzw. Sprünge der gewählten Person.

### VALD-Direktimport

Ein **zentraler VALD-Import** (Knopf oben, in jedem Reiter) sucht alle Testarten und verteilt sie automatisch: `IBSQT` → Isometric Belt Squat, `CMJ`/`SLJ`/`ABCMJ`/`DJ` → Countermovement Jump, `SJ` → Squat Jump. Die Zuordnung lässt sich je Testart in der Trefferliste ändern (wird gemerkt). Die Sprung-Reiter übernehmen dabei die Optik der App, alle Funktionen des CMJ Analyzers bleiben erhalten.

Siehe [`vald-bridge/LIESMICH.md`](vald-bridge/LIESMICH.md). Kurz: Zugangsdaten einmal mit „zugangsdaten-einrichten“ hinterlegen, „start-windows.bat“ bzw. „start-mac.command“ starten, die App öffnet sich unter http://127.0.0.1:8787. Ohne VALD-Zugang: „start-testbetrieb“ (Demo-Daten in `vald-bridge/mock`).

### Aufbau und Bauen

| Pfad | Inhalt |
|---|---|
| `src/Isometrie_Kraftanalyse.src.html` | Quelltext der App |
| `src/beispiel_kinvent.csv` | Beispielmessung („Beispiel laden“) |
| `jump/CMJ_SJ_Analyzer.html` | CMJ Analyzer + drei kleine Ergänzungen (`tools/embed_analyzer.py`): Personenfilter für History Files/File Manager/Analyze, Personen-Schnittstelle per `postMessage`, `#embed=cmj` / `#embed=sj` blendet die übrigen Reiter aus |
| `tools/build.py` | baut `Isometrie_Kraftanalyse.html` (Analyzer gzip+base64 eingebettet, wird im Browser per `DecompressionStream` entpackt) |
| `tools/embed_analyzer.py` | übernimmt eine neue Analyzer-Version aus JumpAnalysis |
| `vald-bridge/` | lokale VALD-Bridge (aus *Auswertungstools*, um isometrische Testarten ergänzt) |

```sh
python3 tools/embed_analyzer.py ../jumpanalysis/app/CMJ_Analyzer_offline_DJ.html   # nur bei neuer Analyzer-Version
python3 tools/build.py
```
