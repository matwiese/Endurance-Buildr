import { useEffect, useState } from "react";
import { fmtDate } from "./engine";
import { AthleteView } from "./ui/AthleteView";
import { CompareView } from "./ui/CompareView";
import { DataView } from "./ui/DataView";
import { RepBuilderView } from "./ui/RepBuilderView";
import { ReportsView } from "./ui/ReportsView";
import { resolveSlot, useAppState, type Slot } from "./ui/store";
import { TeamView } from "./ui/TeamView";

type Tab = "athlete" | "compare" | "team" | "builder" | "reports" | "data";
const TABS: [Tab, string][] = [
  ["athlete", "Athlet:in"],
  ["compare", "Vergleich"],
  ["team", "Team"],
  ["builder", "Rep Builder"],
  ["reports", "Berichte"],
  ["data", "Daten"],
];

export default function App() {
  const app = useAppState();
  const [tab, setTab] = useState<Tab | null>(null);
  const [want, setWant] = useState<Partial<Slot>>({});
  const sel = resolveSlot(app.processed, app.athletes, want);
  const hasData = app.processedAll.length > 0;
  const visible = app.processed.length > 0;
  const { state, update } = app;
  // Startansicht einmalig festlegen: ohne Daten "Daten", sonst "Athlet:in".
  // Danach bleibt die gewählte Ansicht stehen, auch wenn gerade importiert wird.
  useEffect(() => {
    if (app.ready && tab === null) setTab(hasData ? "athlete" : "data");
  }, [app.ready, tab, hasData]);
  const effectiveTab: Tab = !hasData ? "data" : (tab ?? "athlete");
  const lastDate = [...new Set(app.state.sets.map((s) => s.date))].sort().pop();

  const openAthlete = (s: Required<Slot>) => {
    setWant(s);
    setTab("athlete");
  };

  if (!app.ready) return <div className="vbt loading">Daten werden geladen …</div>;

  return (
    <div className="vbt">
      <header className="top">
        <div className="brand">Force-Velocity-Lab</div>
        <div className="source">
          {hasData
            ? `Stand ${lastDate ? fmtDate(lastDate) : "–"}, ${app.athletes.length} Athlet:innen, ${app.processed.length} von ${app.state.sets.length} Sätzen sichtbar`
            : "Noch keine Daten"}
          {app.saveError && <span className="save-err"> · {app.saveError}</span>}
        </div>
        <div className={`storage-mode ${app.mode === "server" ? `srv ${app.syncStatus}` : "loc"}`}>
          {app.mode === "server"
            ? `Server-Datenbank${app.user ? ` · ${app.user}` : ""} · ${{ ok: "gespeichert", saving: "speichert …", error: "keine Verbindung" }[app.syncStatus]}`
            : "Nur in diesem Browser gespeichert"}
        </div>
        {hasData && (
          <div className="viewfilter">
            <label>
              <input type="checkbox" checked={state.testsOnly} onChange={(e) => update({ testsOnly: e.target.checked })} />
              nur Profiltests
            </label>
            {state.groups.length > 0 && (
              <label>
                Gruppe{" "}
                <select value={state.viewGroup ?? ""} onChange={(e) => update({ viewGroup: e.target.value || null })}>
                  <option value="">alle</option>
                  {state.groups.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
        )}
        <nav className="tabs" role="tablist" aria-label="Ansicht">
          {TABS.map(([k, l]) => (
            <button
              key={k}
              role="tab"
              aria-selected={effectiveTab === k}
              className="tab"
              disabled={!hasData && k !== "data"}
              onClick={() => setTab(k)}
            >
              {l}
            </button>
          ))}
        </nav>
      </header>
      {effectiveTab !== "data" && effectiveTab !== "reports" && !visible && (
        <div className="page narrow">
          <section className="panel">
            <h2>Nichts anzuzeigen</h2>
            <p>
              Mit den aktuellen Filtern bleibt kein Termin übrig
              {state.testsOnly ? ": unter den Daten ist kein Profiltest (mindestens 3 Lasten, kurze Sätze)" : ""}
              {state.viewGroup ? " oder die gewählte Gruppe hat keine Daten" : ""}.
            </p>
            <div className="row-btns">
              {state.testsOnly && (
                <button className="btn" onClick={() => update({ testsOnly: false })}>
                  Auch Training anzeigen
                </button>
              )}
              {state.viewGroup && (
                <button className="btn" onClick={() => update({ viewGroup: null })}>
                  Alle Gruppen anzeigen
                </button>
              )}
            </div>
          </section>
        </div>
      )}
      {visible && effectiveTab === "athlete" && sel && <AthleteView app={app} sel={sel} setSel={(s) => setWant((w) => ({ exercise: w.exercise, ...s }))} />}
      {visible && effectiveTab === "compare" && <CompareView app={app} openAthlete={openAthlete} />}
      {visible && effectiveTab === "team" && <TeamView app={app} openAthlete={openAthlete} />}
      {visible && effectiveTab === "builder" && <RepBuilderView app={app} />}
      {hasData && effectiveTab === "reports" && <ReportsView app={app} />}
      {effectiveTab === "data" && <DataView app={app} />}
    </div>
  );
}
