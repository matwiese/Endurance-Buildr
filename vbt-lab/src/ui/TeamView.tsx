import { useMemo, useState } from "react";
import { buildProfile, byGerman, e1rmValue, fmt, fmtDate, lowR2 } from "../engine";
import { downloadCsv, Seg } from "./components";
import type { AppState, Slot } from "./store";

interface Row {
  athlete: string;
  exercise: string;
  date: string;
  bw: number | null;
  nLoads: number;
  maxL: number | null;
  vMax: number | null;
  r2: number | null;
  e1rm: number | null;
  lo: number | null;
  hi: number | null;
  rel: number | null;
  v0: number | null;
  pmax: number | null;
  pmaxRel: number | null;
  mvt: number | null;
  mvtOwn: boolean;
  warns: number;
  flagText: string;
}

const COLS: { key: keyof Row; label: string; n?: boolean; d?: number }[] = [
  { key: "athlete", label: "Name" },
  { key: "exercise", label: "Übung" },
  { key: "nLoads", label: "Lasten", n: true, d: 0 },
  { key: "maxL", label: "Schwerste Last [kg]", n: true },
  { key: "vMax", label: "v dort [m/s]", n: true, d: 2 },
  { key: "r2", label: "R²", n: true, d: 2 },
  { key: "e1rm", label: "1RM [kg]", n: true },
  { key: "rel", label: "1RM / KG", n: true, d: 2 },
  { key: "v0", label: "V0 [m/s]", n: true, d: 2 },
  { key: "pmax", label: "Pmax [W]", n: true, d: 0 },
  { key: "pmaxRel", label: "Pmax [W/kg]", n: true },
  { key: "warns", label: "Hinweise", n: true },
];

export function TeamView({ app, openAthlete }: { app: AppState; openAthlete: (s: Required<Slot>) => void }) {
  const { processed, state, settingsFor } = app;
  const dates = useMemo(() => [...new Set(processed.map((s) => s.date))].sort().reverse(), [processed]);
  const [dateWant, setDate] = useState(dates[0]);
  const date = dates.includes(dateWant) ? dateWant : dates[0];
  const [exFilter, setExFilter] = useState("__all");
  const [sort, setSort] = useState<{ key: keyof Row; dir: 1 | -1 }>({ key: "athlete", dir: 1 });

  const rows: Row[] = useMemo(() => {
    const groups = new Map<string, typeof processed>();
    for (const s of processed.filter((x) => x.date === date)) {
      const k = `${s.athlete}|${s.exercise}`;
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k)!.push(s);
    }
    return [...groups.values()].map((g) => {
      const st = settingsFor(g[0].exercise, g[0].athlete);
      const p = buildProfile(g, { mvt: st.mvt, metric: st.metric, excluded: state.excluded });
      const heavy = p.inc.filter((s) => s.load === p.maxL);
      const rm = e1rmValue(p);
      const w = p.flags.filter((f) => f.level === "warn");
      return {
        athlete: g[0].athlete,
        exercise: g[0].exercise,
        date,
        bw: p.bw,
        nLoads: p.nLoads,
        maxL: p.maxL,
        vMax: heavy.length ? Math.min(...heavy.map((s) => s.best.v)) : null,
        r2: p.valid ? p.lin!.r2 : null,
        e1rm: rm,
        lo: rm ? (p.e1rm?.lo ?? null) : null,
        hi: rm ? (p.e1rm?.hi ?? null) : null,
        rel: rm && p.bw ? rm / p.bw : null,
        v0: p.valid ? p.lin!.a : null,
        pmax: p.pmax ? p.pmax.power : null,
        pmaxRel: p.pmax && p.bw ? p.pmax.power / p.bw : null,
        mvt: st.mvt,
        mvtOwn: st.mvtSource === "athlete",
        warns: w.length,
        flagText: w.map((f) => f.text).join("\n"),
      };
    });
  }, [processed, date, settingsFor, state.excluded]);

  const exercises = [...new Set(rows.map((r) => r.exercise))].sort(byGerman);
  const shown = rows
    .filter((r) => exFilter === "__all" || r.exercise === exFilter)
    .sort((a, b) => {
      const x = a[sort.key];
      const y = b[sort.key];
      if (x == null && y == null) return 0;
      if (x == null) return 1;
      if (y == null) return -1;
      const c = typeof x === "string" ? byGerman(x, y as string) : (x as number) - (y as number);
      return (c || byGerman(a.athlete, b.athlete) || byGerman(a.exercise, b.exercise)) * sort.dir;
    });

  const exportCsv = () =>
    downloadCsv(
      `Testergebnisse_${date}.csv`,
      ["Name", "Übung", "Datum", "KG [kg]", "Lasten", "Schwerste Last [kg]", "v dort [m/s]", "R²", "1RM [kg]", "1RM 90% unten", "1RM 90% oben", "v bei 1RM [m/s]", "v bei 1RM individuell", "1RM/KG", "V0 [m/s]", "Pmax [W]", "Pmax [W/kg]", "Warnungen"],
      shown.map((r) => [r.athlete, r.exercise, fmtDate(r.date), r.bw, r.nLoads, r.maxL, r.vMax, r.r2, r.e1rm, r.lo, r.hi, r.mvt, r.mvtOwn ? "ja" : "nein", r.rel, r.v0, r.pmax, r.pmaxRel, r.flagText.replace(/\n/g, " | ")]),
    );

  return (
    <div className="page">
      <header className="team-head">
        <h1>Team</h1>
        <div className="controls">
          <label className="field">
            <span>Testtermin</span>
            <select value={date} onChange={(e) => setDate(e.target.value)}>
              {dates.map((d) => (
                <option key={d} value={d}>
                  {fmtDate(d)}
                </option>
              ))}
            </select>
          </label>
          {exercises.length > 1 && (
            <Seg label="Übung" value={exFilter} onChange={setExFilter} options={[["__all", "Alle"], ...exercises.map((e) => [e, e] as [string, string])]} />
          )}
          <button className="btn print-hide" onClick={exportCsv}>
            Als CSV exportieren
          </button>
        </div>
      </header>
      <section className="panel">
        <div className="scroll">
          <table className="tbl team">
            <thead>
              <tr>
                {COLS.map((c) => (
                  <th key={c.key} className={c.n ? "n" : undefined} aria-sort={sort.key === c.key ? (sort.dir === 1 ? "ascending" : "descending") : undefined}>
                    <button
                      className="sort"
                      onClick={() => setSort((s) => ({ key: c.key, dir: s.key === c.key ? ((-s.dir) as 1 | -1) : c.n ? -1 : 1 }))}
                    >
                      {c.label}
                      {sort.key === c.key ? (sort.dir === 1 ? " ▲" : " ▼") : ""}
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => (
                <tr
                  key={r.athlete + r.exercise}
                  className="click"
                  tabIndex={0}
                  onClick={() => openAthlete({ athlete: r.athlete, exercise: r.exercise, date: r.date })}
                  onKeyDown={(e) => e.key === "Enter" && openAthlete({ athlete: r.athlete, exercise: r.exercise, date: r.date })}
                >
                  <td className="strong">{r.athlete}</td>
                  <td>{r.exercise}</td>
                  <td className="n">{r.nLoads}</td>
                  <td className="n">{fmt(r.maxL)}</td>
                  <td className="n">{fmt(r.vMax, 2)}</td>
                  <td className={`n${lowR2(r.r2) ? " bad" : ""}`}>{fmt(r.r2, 2)}</td>
                  <td
                    className="n strong"
                    title={
                      r.e1rm
                        ? `${r.lo != null ? `90 %: ${fmt(r.lo, 0)}–${fmt(r.hi, 0)} kg · ` : ""}bei ${fmt(r.mvt, 2)} m/s${r.mvtOwn ? " (individuell)" : ""}`
                        : undefined
                    }
                  >
                    {fmt(r.e1rm)}
                    {r.e1rm && r.mvtOwn ? <sup className="own">i</sup> : null}
                  </td>
                  <td className="n">{fmt(r.rel, 2)}</td>
                  <td className="n">{fmt(r.v0, 2)}</td>
                  <td className="n">{fmt(r.pmax, 0)}</td>
                  <td className="n">{fmt(r.pmaxRel)}</td>
                  <td className="n" title={r.flagText}>
                    {r.warns ? <span className="badge">{r.warns}</span> : <span className="muted">{"–"}</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="hint below">
          Zeile anklicken, um das Profil zu öffnen. Die Zahl unter Hinweise zeigt, wie viele Warnungen zur Datenqualität das
          Profil hat. Über dem 1RM zeigt der Tooltip das 90-%-Intervall und die verwendete Geschwindigkeit bei 1RM; ein kleines „i“ heißt, dass
          für diese Person ein individueller Wert eingetragen ist.
        </p>
      </section>
    </div>
  );
}
