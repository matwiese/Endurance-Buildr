import { useEffect, useState } from "react";
import { fmtDate } from "./engine";
import { AthleteView } from "./ui/AthleteView";
import { CompareView } from "./ui/CompareView";
import { DataView } from "./ui/DataView";
import { resolveSlot, useAppState, type Slot } from "./ui/store";
import { TeamView } from "./ui/TeamView";

type Tab = "athlete" | "compare" | "team" | "data";
const TABS: [Tab, string][] = [
  ["athlete", "Athlet:in"],
  ["compare", "Vergleich"],
  ["team", "Team"],
  ["data", "Daten"],
];

export default function App() {
  const app = useAppState();
  const [tab, setTab] = useState<Tab | null>(null);
  const [want, setWant] = useState<Partial<Slot>>({});
  const sel = resolveSlot(app.processed, app.athletes, want);
  const hasData = app.processed.length > 0;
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
          {hasData ? `Stand ${lastDate ? fmtDate(lastDate) : "–"}, ${app.athletes.length} Athlet:innen, ${app.state.sets.length} Sätze` : "Noch keine Daten"}
          {app.saveError && <span className="save-err"> · {app.saveError}</span>}
        </div>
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
      {effectiveTab === "athlete" && sel && <AthleteView app={app} sel={sel} setSel={(s) => setWant((w) => ({ exercise: w.exercise, ...s }))} />}
      {effectiveTab === "compare" && <CompareView app={app} openAthlete={openAthlete} />}
      {effectiveTab === "team" && <TeamView app={app} openAthlete={openAthlete} />}
      {effectiveTab === "data" && <DataView app={app} />}
    </div>
  );
}
