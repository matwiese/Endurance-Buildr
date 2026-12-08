# VBT-Profil → Force-Velocity-Lab
## Analyse der bestehenden App, Konzept und Arbeitsplan

Stand: 04.12.2026 · Grundlage: `VBT-Profil_2.html` (Upload)

---

## 1. Was die bestehende App heute kann

**Technik:** Eine einzelne HTML-Datei (≈ 650 KB) mit gebündeltem React 18, Recharts und PapaParse. Sie läuft offline ohne Server. Die Daten werden im `localStorage` (Schlüssel `vbt-profil-v1`) gespeichert, oder in `window.storage`, wenn die App als Claude-Artifact läuft.

**Datenbasis:** Der GymAware-„Rep-Statistik“-Export als CSV. Pflichtspalten: first name, last name, date, exercise, set id, total weight, Row Type, Rep Number, Mean Velocity, Mean Power, Lift Distance, optional body weight. Ein Testtag ist fest eingebettet: 11.09.2026, 10 Athlet:innen, 85 Sätze, Übungen Bench Press, Bench Pull und Bench Pull (Wide Grip).

**Auswertungslogik:**

| Baustein | Umsetzung |
|---|---|
| Rep-Auswahl | Pro Satz zählt die schnellste Wiederholung. Wiederholungen mit einem Weg unter 85 % (einstellbar) des Median-ROM von Person × Übung werden verworfen. |
| Last-Geschwindigkeits-Profil | Einfache lineare Regression v = a + b·Last über die besten Reps. Dazu R². |
| e1RM | Last, bei der die Gerade die MVT erreicht. MVT pro Übung einstellbar, Default 0,25 m/s (Drücken) bzw. 0,50 m/s (Zug, per Regex auf „pull/row/rudern/zug“). |
| Leistung | Quadratischer Fit Mean Power über Last. Der Scheitel ergibt Pmax, die Last bei Pmax und v bei Pmax. |
| Qualitäts-Flags | Weniger als 2 Lasten, keine negative Steigung, R² < 0,9, Extrapolation (schwerster Satz < 70 % e1RM), nicht-monotone Geschwindigkeit (Hinweis auf Aufwärmsatz), nur 3 Lasten bei der Parabel, Pmax außerhalb des Messbereichs, verworfene Reps, fehlendes Körpergewicht. |
| Interaktion | Sätze per Klick ein- und ausschließen. Tabelle der Trainingslasten für 40–100 % 1RM mit Ziel-v. Verlauf über Testtermine. |
| Ansichten | Athlet:in · Vergleich (bis 6 Profile, absolut oder relativ zum KG) · Team-Tabelle · Daten/Einstellungen inkl. Methodentext |

**Stärken:** Sehr saubere, ehrliche Methodik. Die Qualitätshinweise sind vorbildlich, die Methode ist transparent erklärt (MV vs. MPV), die UX ist klar und deutsch lokalisiert (de-AT), und alles läuft offline.

**Grenzen (= Hebel für die neue Version):**

1. **Nur Testtage, kein Training.** Profile entstehen nur aus Stufentests. Die vielen Trainingssätze, die GymAware ohnehin aufzeichnet, bleiben ungenutzt.
2. **Manueller CSV-Weg.** Kein automatischer Abgleich, keine Stammdaten (Kader, Körpergewicht im Zeitverlauf), keine Mehrgeräte-Nutzung.
3. **Statistik ohne Unsicherheit.** Es gibt nur ein OLS-Profil pro Tag: keine Konfidenz- oder Prognoseintervalle für das e1RM, kein Pooling über mehrere Tage, keine robuste Regression gegen Ausreißer.
4. **Generische MVT.** Die Defaults kommen aus der Literatur (MPV-basiert), angewendet auf MV. Eine individuelle MVT gibt es nicht.
5. **Kein Force-Velocity im engeren Sinn.** Die App zeigt Last-Geschwindigkeit und Last-Leistung. Es fehlen Kraft (F = m·(g + a)), F0, V0, Steigung SFV und das Optimalprofil (Samozino), und es gibt keine Verbindung zu Sprung- und Sprintdaten.
6. **Keine Planung und Steuerung.** Es gibt keinen Rep-Builder, keinen RIR/RPE-Bezug, kein Velocity-Loss-Monitoring und keine tagesaktuelle Lastanpassung (Autoregulation).
7. **Datenschutz.** Echte Klarnamen und Messwerte stecken im ausgelieferten HTML. Wer die Datei weitergibt, gibt die Daten weiter.

Im Repo liegen außerdem `CMJ_Analyzer_offline`, `Sprint_FVP_Team_Auswertung` und `kaderauswertung_segeln`. Damit gibt es bereits Bausteine für Sprung- und Sprint-FV. Die neue App sollte diese Welten zusammenführen.

---

## 2. Vision: „Force-Velocity-Lab“

> **Ein Profil pro Athlet:in, das sich mit jedem Training selbst aktualisiert, ehrlich seine Unsicherheit zeigt und daraus die nächste Einheit konkret vorschlägt: Last, Wiederholungen, Ziel-Geschwindigkeit und Abbruchkriterium.**

Drei Leitprinzipien:

1. **Jeder Satz ist ein Datenpunkt.** Das Profil ist kein Testtag-Snapshot, sondern ein laufend geschätzter Zustand (state-space / Bayes).
2. **Unsicherheit ist Teil des Outputs.** Kein e1RM ohne Intervall, keine Empfehlung ohne Datenbasis.
3. **Vom Profil zur Verschreibung.** Load-Velocity, Reps-to-Failure und RIR/RPE sind ein gemeinsames Modell, nicht drei Tabellen.

---

## 3. Inhalte / Module

### M1 · GymAware-Cloud-Anbindung (Datenfundament)

- **API:** GymAware Cloud API (Basis `cloud.gymaware.com/api`). Zugang ist in der Premium-Cloud-Lizenz enthalten, die Credentials (Account-ID + Token) kommen aus *Settings → Tokens*. Die GET-Endpunkte liefern newline-delimited JSON. Dokumentiert sind u. a. `athletes`, `squad`, `staff`, `summaries` (Satz-Ebene) und Rep-Stats. Ein `refresh` macht den alten Token ungültig.
- **Konsequenz für die Architektur:** Der Token darf **nie in den Browser**. Dafür braucht es einen kleinen Backend-Proxy bzw. Sync-Dienst, der auch CORS und Token-Rotation löst.
- **Sync-Dienst:**
  - inkrementeller Abgleich (zeitfensterbasiert), idempotent über GymAware-Set- und Rep-IDs
  - Mapping von Übungsnamen auf einen **Übungskatalog** (Varianten wie „Bench Pull (Wide Grip)“ → Basisübung + Variante), Bewegungstyp (Drücken, Ziehen, Squat, Hinge, ballistisch), Default-MVT, Massenanteil des Körpers in der Systemmasse
  - Körpergewicht als Zeitreihe statt als Wert pro Satz
  - Rohdaten unverändert speichern („raw layer“), Auswertungen daraus ableiten. So bleiben Neuberechnungen jederzeit möglich.
- **Fallbacks:** Der bisherige CSV-Import bleibt erhalten (alle Lizenzen, Altdaten). Dazu kommt ein Export (CSV/XLSX/PDF-Report).

### M2 · Load-Velocity-Profiling 2.0

- **Rep-Bereinigung wie bisher** (ROM-Filter), zusätzlich:
  - automatische Erkennung von Aufwärmsätzen (Sprung in Last oder v, Satz-Reihenfolge)
  - Erkennung von Testsätzen vs. Trainingssätzen (Rep-Anzahl, Lastprogression)
- **Modelle** (wählbar, mit Modellvergleich):
  - linear (OLS) · **robust** (Huber/Theil-Sen) · Zwei-Punkt-Methode (García-Ramos) für schnelle Checks
  - **Hierarchisches Modell** (Bayes, partial pooling): Athlet:in × Übung × Tag. Wenige Punkte an einem Tag werden durch das Langzeitprofil der Person stabilisiert.
- **Unsicherheit:** 90-%-Intervall für e1RM, V0 und L0. Prognoseband im Diagramm. Hinweis, *welche* zusätzliche Last die Schätzung am meisten verbessern würde (optimal design).
- **MVT individuell:**
  - aus echtem 1RM-Versuch oder aus dem letzten Rep von Sätzen bis zum Versagen (Reps-to-Failure)
  - ein Bayes-Prior aus Übungs-Default, der sich mit jedem RTF-Satz individuell verschiebt
- **MV ↔ MPV:** Wenn die Daten es hergeben, propulsive Phase rechnen (Beschleunigung < −g abschneiden). Sonst ein klar ausgewiesener MV-Modus.
- **Tages-e1RM aus dem Aufwärmen** (Autoregulation): 2–3 Aufwärmsätze + Langzeitprofil → heutiges e1RM mit Intervall → „heute ±x % vs. Baseline“ (Readiness).

### M3 · Force-Velocity-Profiling (echtes F-v)

- **Kraft pro Rep:** F = m_sys · (g + a_mean). Dabei ist m_sys = Hantellast + Körpermassenanteil (übungsabhängig, z. B. Squat/Jump ≈ 100 % KG, Bench ≈ 0 %). Wo GymAware Mean/Peak Force liefert, wird es direkt genutzt.
- **F-v-Gerade:** F0, V0, Pmax = F0·V0/4, Steigung S_FV.
- **Ballistisch / Sprung** (Samozino-Methode, Anbindung an die CMJ/SJ-Daten des CMJ-Analyzers): Push-off-Distanz, **optimales Profil** und **FV-Imbalance (FVimb %)** mit Empfehlung: kraft- oder geschwindigkeitsorientierter Schwerpunkt.
- **Sprint-FVP horizontal** (bestehender Sprint-FVP-Report): F0_H, V0_H, Pmax_H, RF/DRF.
- **Athlet:innen-Profilblatt:** vertikal (Jump-FV) · horizontal (Sprint-FV) · Kraftübungen (LV/FV) auf einer Seite, mit Teamquantilen und Trend.

### M4 · Rep-Builder (RIR · RPE · Velocity), nach Mladen Jovanović

Konzeptionelle Grundlage sind Mladens Arbeiten zur Strength-Training-Verschreibung: „Strength Training Manual“, R-Paket *STMr*, Reps-max-Modelle und Progressionstabellen. Wir implementieren die Methoden selbst und dokumentieren die Quellen.

**Kern: das Reps-Max-Modell pro Athlet:in × Übung**

- Modelle für maximale Wiederholungen bei %1RM: Epley, modifizierter Epley, linear / k-generic. Individuell über die Parameter (k, kmod) aus RTF-Sätzen und velocity-basierten Schätzungen gefittet.
- **Velocity-Brücke:** Aus dem LV-Profil folgt %1RM bei Last *x*. Aus dem Reps-Max-Modell folgen max. Wiederholungen. Daraus ergibt sich **erwartetes RIR** bei geplanten Reps und die **erwartete Geschwindigkeit des letzten Reps** sowie der erwartete Velocity-Loss.
- **RPE-Kopplung:** RPE = 10 − RIR (Reps-in-Reserve-Skala nach Zourdos/Helms). Die subjektive Angabe nach dem Satz kalibriert das Modell (Bias-Korrektur pro Person).

**Builder-UI (die Kernfunktion für Coaches):**

| Eingabe | Ausgabe |
|---|---|
| Ziel z. B. „5 Wdh @ RIR 2“ oder „3×5 @ RPE 8“ oder „Velocity-Zone 0,55–0,65 m/s“ | Last (gerundet auf Scheiben), Ziel-v 1. Rep, Abbruch-v (Velocity-Loss-Grenze), erwartetes RIR/RPE, Unsicherheitsband |
| Progressionsschema (linear, wave, step, ladder, reverse …) über 3–6 Wochen | Wochen- und Satztabelle mit Lasten pro Athlet:in, druckbar oder ans Tablet |
| Adjustment-Methode: RIR-Inkrement · Deducted Intensity · %MR · Relative Intensity | Vergleich der resultierenden Lasten nebeneinander |

- **Velocity-Loss-Steuerung:** Abbruchgrenze 10–40 % (z. B. 10–20 % Kraft/Power, 30–40 % Hypertrophie), rechnerisch mit RIR verknüpft.
- **Team-Modus:** Ein Schema → individuelle Lasten für den ganzen Kader in einer Tabelle.

### M5 · Session-Monitoring & Autoregulation

- **Live/near-live:** Satz kommt über die Cloud → Abgleich Ist vs. Soll (v 1. Rep, Velocity-Loss, implizites RIR) → Ampel.
- **Nachher:** Session-Report (Volumen, Zeit in Velocity-Zonen, Tages-e1RM, Abweichung zum Plan).
- **Langfristig:** Trend von e1RM, V0, Pmax und FVimb mit Änderung jenseits des typischen Fehlers (SWC/TE, à la Hopkins). „Echte Veränderung“ wird so von Rauschen getrennt.

### M6 · Plattform & Qualität

- **Rollen:** Coach, Athlet:in (nur eigene Daten, RPE-Eingabe am Handy), Admin
- **Datenschutz (DSGVO, oft Minderjährige im Kader):** EU-Hosting, keine Messdaten mehr im ausgelieferten HTML, Pseudonymisierung bei Exporten, Lösch- und Exportfunktion
- **Offline-fähige PWA** für die Halle (IndexedDB-Cache, Sync bei Verbindung)
- **Methodik-Transparenz** wie bisher: Bei jeder Kennzahl zeigt ein Info-Icon die Formel, die Datenbasis und die Warnungen. Diese Stärke der jetzigen App bleibt erhalten.

---

## 4. Architektur (Vorschlag)

```
GymAware Cloud API ──► Sync-Worker (Token serverseitig, inkrementell)
                              │
                              ▼
                     Datenbank (Postgres, EU)
              raw_sets / raw_reps │ athletes │ exercises │ bodyweight
              derived: profiles, rm_models, prescriptions, sessions
                              │
                     Analytics-Engine (TypeScript, rein funktional,
                     testbar; schwere Bayes-Fits optional als
                     Python-Service, z. B. PyMC/Stan)
                              │
                     REST/JSON-API
                              │
             Web-App (React + TypeScript + Vite, PWA)
             Athlet:in · Team · Vergleich · Rep-Builder · Session · Daten
```

- **Engine zuerst und isoliert:** Alle Formeln laufen als reine Funktionen mit Unit-Tests gegen Referenzwerte (bestehende App, publizierte Beispiele, STMr-Ergebnisse). Die gleiche Engine läuft im Browser (offline) und auf dem Server.
- **Hosting:** Ein Kleinstsetup reicht, z. B. Node/Fastify oder Cloudflare Workers + Postgres (EU-Region).
- **Bestehende Einzeldateien bleiben lauffähig.** Die neue App kann ihre Daten über den CSV-Weg weiter einlesen.

---

## 5. Arbeitsplan

> **Entscheidungen (04.12.2026):** GymAware-Premium-Zugang vorhanden · nur Coaches, Schwerpunkt Testsoftware · Webapp · Übungen: alle gängigen Bench-Press-Varianten, Bench Pull, Back Squat, Power Clean, Power Snatch, Split Squat, Trap Bar Deadlift, Barbell Deadlift · CMJ-Analyzer und Sprint-FVP bleiben eigene Tools (Modul M3 dafür nur über Datenaustausch, Rollen für Athlet:innen entfallen vorerst).
>
> **Entscheidungen (08.12.2026):** Mean Velocity bleibt Standard; Geschwindigkeit bei 1RM pro Person und Übung individuell einstellbar · Betrieb auf einem Server in der Firma für mehrere Coaches mit zentraler Datenbank (SQLite-Datei auf dem Server).
>
> **Status (08.12.2026):** Umgesetzt in `vbt-lab/` (siehe README dort): Phase 1, GymAware-Abgleich, Stufentest-Erkennung, individuelle Geschwindigkeit bei 1RM, zentrale Datenbank, LVP 2.0 (robuste Gerade, Genauigkeit, Tagesform, deutliche Veränderungen), Rep Builder (STMr-Modelle, Velocity-Brücke, Blöcke, Team), Kraft-Geschwindigkeits-Profil für Hantelübungen, Profilblatt und Bericht zur Trainingseinheit, PDF-Bericht zum Profiltest (Person und Team).
> Offen: Abschluss Server-Betrieb (gemeinsam mit dem Team), Bayes-Pooling über mehrere Termine, individuelle Reps-Max-Parameter aus Sätzen bis zum Versagen, RPE-Erfassung durch Athlet:innen, Live-Ampel während der Einheit, Offline-PWA.

Aufwand in Personentagen (PT) für 1 Entwickler:in mit Sportwissenschafts-Rückkopplung. Jede Phase endet mit einer nutzbaren Version.

| Phase | Inhalt | Ergebnis / Abnahme | Aufwand |
|---|---|---|---|
| **0 · Klärung** (Woche 1) | GymAware-API-Zugang testen (Token, Endpunkte, welche Felder auf Rep-Ebene: Mean/Peak Force, Beschleunigung, MPV?). Übungskatalog und MVT-Defaults festlegen. Datenschutz und Hosting klären. Konvention für den RPE-Input. | API-Spike mit echten Daten, Datenmodell v1, Entscheidung Hosting | 3–4 PT |
| **1 · Fundament** (Wo. 2–3) | Repo-Struktur (Vite/React/TS). Analytics-Engine aus der jetzigen App extrahieren und testen (Parität: identische e1RM/Pmax-Werte für den 11.09.2026-Datensatz). CSV-Import. IndexedDB-Speicher. | Neue App = funktionsgleich mit VBT-Profil, aber modular und getestet, ohne eingebettete Personendaten | 6–8 PT |
| **2 · GymAware-Sync** (Wo. 4–5) | Backend-Proxy und Sync-Worker, Datenbank, Übungs-Mapping, Körpergewicht-Zeitreihe, Login und Rollen | Daten erscheinen automatisch, ohne CSV | 7–9 PT |
| **3 · LVP 2.0** (Wo. 6–7) | Robuste Regression, Intervalle, Multi-Session-Pooling, individuelle MVT, Aufwärm-e1RM (Readiness), Trainingssätze nutzen | e1RM mit Intervall. Tages-Readiness aus dem Aufwärmen. | 7–9 PT |
| **4 · Rep-Builder** (Wo. 8–10) | Reps-Max-Modelle, RIR/RPE-Kopplung, Velocity-Brücke, Progressionsschemata, Adjustment-Methoden, Team-Verschreibung, Druck-/Tablet-Ansicht, RPE-Erfassung durch Athlet:innen | Coach plant einen 4-Wochen-Block für den ganzen Kader in Minuten | 10–12 PT |
| **5 · Force-Velocity** (Wo. 11–12) | F = m(g+a), F0/V0/SFV für Kraftübungen. Jump-FV (Samozino) mit CMJ-Analyzer-Daten. Sprint-FVP einbinden. Profilblatt. | Ein Athlet:innen-Profil über Sprung, Sprint und Hantel | 8–10 PT |
| **6 · Monitoring & Feinschliff** (Wo. 13–14) | Soll/Ist-Ampel, Session-Report, SWC/TE-Trends, PDF-Reports, PWA-Offline, Performance, Doku | Version 1.0 im Hallenbetrieb | 6–8 PT |
| **Optional 7** | Hierarchisches Bayes-Modell als Python-Service. Prognose („e1RM in 6 Wochen“). Live-Push während des Satzes, falls die API Webhooks oder Polling in kurzen Abständen erlaubt. | | 8–12 PT |

**Gesamt v1.0:** ca. 47–60 PT (≈ 14 Wochen bei einer Person in Vollzeit, ≈ 6 Monate nebenberuflich).

**Empfohlener Schnitt für einen schnellen Nutzen:** Phasen 1 → 3 → 4 zuerst, mit CSV statt API. So ist der Rep-Builder nach ca. 6 Wochen nutzbar, und die API-Anbindung (Phase 2) kann parallel laufen, sobald der Zugang geklärt ist.

---

## 6. Risiken & offene Fragen

| Thema | Risiko | Gegenmaßnahme |
|---|---|---|
| GymAware-API-Umfang | Unklar, ob die Rep-Ebene Force, Beschleunigung und Propulsivphase liefert | Phase 0 als Spike. FV notfalls über m·(g + Δv/Δt) aus MV, Weg und Zeit annähern. |
| Lizenz | API nur mit Premium-Cloud-Lizenz | Klären, CSV-Fallback beibehalten |
| MV vs. MPV | Literatur-MVTs passen nicht 1:1 | Individuelle MVT und klare Kennzeichnung |
| RIR-Selbsteinschätzung | Ungenau, besonders bei Jugendlichen und weit vom Versagen | Bias-Kalibrierung pro Person, velocity-basierte RIR-Schätzung als Gegencheck |
| Wenig Daten am Anfang | Instabile Modelle | Bayes-Priors aus Übungs- und Teamdaten, Qualitäts-Flags wie bisher |
| Datenschutz | Gesundheits-/Leistungsdaten Minderjähriger | EU-Hosting, Rollenmodell, AVV mit Hoster, keine Daten im HTML |

**Fragen an dich vor dem Start:**

1. Gibt es Zugang zur GymAware-Premium-Cloud mit API-Token, und welche Felder siehst du auf Rep-Ebene?
2. Wer nutzt das Tool: nur Coaches, oder sollen Athlet:innen RPE/RIR selbst am Handy eintragen?
3. Hosting: eigener Server/Verein/Verband oder Cloud (EU)? Gibt es Vorgaben (z. B. Olympiazentrum, Verband)?
4. Welche Übungen außer Bench Press/Pull sollen in die erste Version (Squat, Hip Thrust, Jumps, Klimmzug)?
5. Sollen CMJ-Analyzer und Sprint-FVP in die neue App wandern, oder als eigene Tools bleiben und nur Daten teilen?

---

## Quellen

- [GymAware Cloud API integration guide (Zendesk)](https://gymaware.zendesk.com/hc/en-us/articles/360001396875)
- [GymAware Cloud API Integration Guide (gymaware.com)](https://gymaware.com/gymaware-cloud-api-integration-guide/)
- Methodisch: Jovanović, *Strength Training Manual* / R-Paket STMr. Samozino et al. (F-v-Profil, Optimalprofil, FVimb). García-Ramos et al. (Zwei-Punkt-Methode). González-Badillo & Sánchez-Medina (MPV, Velocity-Loss). Zourdos/Helms (RIR-basierte RPE-Skala). Hopkins (SWC/TE).
