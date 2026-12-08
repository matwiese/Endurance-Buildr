import { useMemo, useState } from "react";
import { buildFvProfile, buildProfile, byGerman, CV_LABEL, e1rmCv, e1rmValue, estimateAccuracy, fmt, fmtDate, lowR2, summarizeAccuracy, type Accuracy } from "../engine";
import { downloadCsv, Seg } from "./components";
import { CV_COLOR } from "./Chart";
import { PdfButton } from "./pdf/PdfButton";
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
  accuracy: Accuracy | null;
  cv: number | null;
  cvKg: number | null;
  cvLevel: "good" | "ok" | "poor" | null;
  f0: number | null;
  fvV0: number | null;
  fvPmax: number | null;
  sfv: number | null;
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
  { key: "cv", label: "CV 1RM", n: true },
  { key: "rel", label: "1RM / KG", n: true, d: 2 },
  { key: "v0", label: "V0 [m/s]", n: true, d: 2 },
  { key: "pmax", label: "Pmax [W]", n: true, d: 0 },
  { key: "pmaxRel", label: "Pmax [W/kg]", n: true },
  { key: "warns", label: "Hinweise", n: true },
];

export function TeamView({ app, openAthlete }: { app: AppState; openAthlete: (s: Required<Slot>) => void }) {
  const { processed, state, settingsFor, update } = app;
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
      const opt = { mvt: st.mvt, metric: st.metric, excluded: state.excluded, model: state.fitModel };
      const p = buildProfile(g, opt);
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
        accuracy: estimateAccuracy(g, opt),
        ...(() => {
          const c = e1rmCv(p);
          return { cv: c?.pct ?? null, cvKg: c?.kg ?? null, cvLevel: c?.level ?? null };
        })(),
        ...(() => {
          const fv = buildFvProfile(g, { excluded: state.excluded, bodyFactor: st.bodyFactor });
          return { f0: fv.f0, fvV0: fv.v0, fvPmax: fv.pmax, sfv: fv.sfv };
        })(),
        warns: w.length,
        flagText: w.map((f) => f.text).join("\n"),
      };
    });
  }, [processed, date, settingsFor, state.excluded, state.fitModel]);

  // Genauigkeit der Schätzung je Übung (nur Personen, die bis zu einer Einzelwiederholung getestet wurden)
  const accuracyByExercise = useMemo(() => {
    const m = new Map<string, Row[]>();
    for (const r of rows) if (r.accuracy) (m.get(r.exercise) ?? m.set(r.exercise, []).get(r.exercise)!).push(r);
    return [...m.entries()].sort((a, b) => byGerman(a[0], b[0]));
  }, [rows]);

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
      ["Name", "Übung", "Datum", "KG [kg]", "Lasten", "Schwerste Last [kg]", "v dort [m/s]", "R²", "1RM [kg]", "1RM 90% unten", "1RM 90% oben", "CV 1RM [%]", "SE 1RM [kg]", "v bei 1RM [m/s]", "v bei 1RM individuell", "1RM/KG", "V0 [m/s]", "Pmax [W]", "Pmax [W/kg]", "F0 [N]", "V0 F-v [m/s]", "Pmax F-v [W]", "S_FV [N·s/m]", "Warnungen"],
      shown.map((r) => [r.athlete, r.exercise, fmtDate(r.date), r.bw, r.nLoads, r.maxL, r.vMax, r.r2, r.e1rm, r.lo, r.hi, r.cv, r.cvKg, r.mvt, r.mvtOwn ? "ja" : "nein", r.rel, r.v0, r.pmax, r.pmaxRel, r.f0, r.fvV0, r.fvPmax, r.sfv, r.flagText.replace(/\n/g, " | ")]),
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
          <PdfButton app={app} date={date} />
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
                  <td className="n" title={r.cvKg != null ? `± ${fmt(r.cvKg)} kg · ${CV_LABEL[r.cvLevel!]}` : undefined}>
                    {r.cv != null ? (
                      <span className="cv-sub">
                        <i className="cv-dot" style={{ background: CV_COLOR[r.cvLevel!] }} />
                        {fmt(r.cv)} %
                      </span>
                    ) : (
                      "–"
                    )}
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

      {accuracyByExercise.length > 0 && (
        <section className="panel">
          <h2>Genauigkeit der 1RM-Schätzung</h2>
          <p className="hint">
            Für alle, die an diesem Termin bis zu einer Einzelwiederholung getestet wurden: Das 1RM wird nur aus den Sätzen mit
            mehreren Wiederholungen (vor den Einzelwiederholungen) geschätzt und mit der schwersten bewältigten Last verglichen.
            Plus heißt: Die Schätzung lag zu hoch. Die Geschwindigkeit am Maximum zeigt, welcher Wert für die Geschwindigkeit bei
            1RM in dieser Gruppe passt.
          </p>
          <div className="scroll">
            <table className="tbl compact">
              <thead>
                <tr>
                  <th>Übung</th>
                  <th className="n">Personen</th>
                  <th className="n">Ø Abweichung</th>
                  <th className="n">Ø Betrag</th>
                  <th className="n" title="Anteil, bei dem das gemessene Maximum im 90-%-Intervall der Schätzung lag">im Intervall</th>
                  <th className="n">Ø v am Maximum [m/s]</th>
                  <th className="n">eingestellt [m/s]</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {accuracyByExercise.map(([ex, rs]) => {
                  const sum = summarizeAccuracy(rs.map((r) => r.accuracy!));
                  const set = settingsFor(ex);
                  const vMean = sum.meanVAtMax != null ? Math.round(sum.meanVAtMax * 100) / 100 : null;
                  return (
                    <tr key={ex}>
                      <td className="strong">{ex}</td>
                      <td className="n">{sum.n}</td>
                      <td className="n">{sum.meanErr != null ? `${sum.meanErr >= 0 ? "+" : "\u2212"}${fmt(Math.abs(sum.meanErr))} %` : "–"}</td>
                      <td className="n">{sum.meanAbsErr != null ? `${fmt(sum.meanAbsErr)} %` : "–"}</td>
                      <td className="n">{sum.hitRate != null ? `${Math.round(sum.hitRate * 100)} %` : "–"}</td>
                      <td className="n">{fmt(sum.meanVAtMax, 2)}</td>
                      <td className="n">{fmt(set.mvt, 2)}</td>
                      <td>
                        {vMean != null && vMean !== set.mvt && (
                          <button
                            className="linkbtn print-hide"
                            title="Setzt den Wert der Übung für alle ohne individuellen Wert"
                            onClick={() => update((s) => ({ overrides: { ...s.overrides, [ex]: { ...s.overrides[ex], mvt: vMean } } }))}
                          >
                            {fmt(vMean, 2)} m/s für die Übung übernehmen
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <details className="acc-detail">
            <summary>Einzelwerte</summary>
            <table className="tbl compact">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Übung</th>
                  <th className="n">gemessen [kg]</th>
                  <th className="n">v dort [m/s]</th>
                  <th className="n">geschätzt [kg]</th>
                  <th className="n">90-%-Intervall</th>
                  <th className="n">Abweichung</th>
                </tr>
              </thead>
              <tbody>
                {accuracyByExercise.flatMap(([, rs]) =>
                  rs.map((r) => {
                    const a = r.accuracy!;
                    return (
                      <tr key={r.athlete + r.exercise}>
                        <td>{r.athlete}</td>
                        <td>{r.exercise}</td>
                        <td className="n">{fmt(a.measured)}</td>
                        <td className="n">{fmt(a.vAtMax, 2)}</td>
                        <td className="n">{fmt(a.predicted)}</td>
                        <td className="n">{a.predictedLo != null ? `${fmt(a.predictedLo, 0)}–${fmt(a.predictedHi, 0)}` : "–"}</td>
                        <td className={`n${a.inInterval === false ? " bad" : ""}`}>
                          {a.errPct != null ? `${a.errPct >= 0 ? "+" : "\u2212"}${fmt(Math.abs(a.errPct))} %` : "zu wenige Lasten"}
                        </td>
                      </tr>
                    );
                  }),
                )}
              </tbody>
            </table>
          </details>
        </section>
      )}
    </div>
  );
}
