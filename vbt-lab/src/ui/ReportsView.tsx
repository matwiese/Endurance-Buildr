import { useMemo, useState } from "react";
import {
  buildFvProfile,
  buildProfile,
  byGerman,
  dailyEstimate,
  e1rmChange,
  e1rmValue,
  fmt,
  fmtDate,
  heaviestLift,
  mean,
  type ProcessedSet,
  type Profile,
} from "../engine";
import { downloadCsv, Seg } from "./components";
import { PdfButton } from "./pdf/PdfButton";
import type { AppState } from "./store";

type Mode = "athlete" | "session";

/** Sätze gruppiert: Person → Übung → Datum */
function index(sets: ProcessedSet[]) {
  const m = new Map<string, Map<string, Map<string, ProcessedSet[]>>>();
  for (const s of sets) {
    const a = m.get(s.athlete) ?? m.set(s.athlete, new Map()).get(s.athlete)!;
    const e = a.get(s.exercise) ?? a.set(s.exercise, new Map()).get(s.exercise)!;
    (e.get(s.date) ?? e.set(s.date, []).get(s.date)!).push(s);
  }
  return m;
}

const signed = (x: number, d = 1) => `${x >= 0 ? "+" : "−"}${fmt(Math.abs(x), d)}`;

export function ReportsView({ app }: { app: AppState }) {
  const { processedGroup, sessionInfo, settingsFor, state } = app;
  const [mode, setMode] = useState<Mode>("athlete");
  const idx = useMemo(() => index(processedGroup), [processedGroup]);
  const athletes = [...idx.keys()].sort(byGerman);
  const [athleteWant, setAthlete] = useState<string>("");
  const athlete = athletes.includes(athleteWant) ? athleteWant : athletes[0];

  const profileOf = (athleteName: string, exercise: string, sets: ProcessedSet[]): Profile => {
    const st = settingsFor(exercise, athleteName);
    return buildProfile(sets, { mvt: st.mvt, metric: st.metric, excluded: state.excluded, model: state.fitModel });
  };

  /** Letzter und vorletzter Profiltest je Person und Übung */
  const latestTests = useMemo(() => {
    const out = new Map<string, { date: string; p: Profile; prev: { date: string; p: Profile } | null }>();
    for (const [a, exs] of idx)
      for (const [ex, dates] of exs) {
        const tests = [...dates.keys()].filter((d) => sessionInfo(a, ex, d)?.kind === "test").sort().reverse();
        if (!tests.length) continue;
        out.set(`${a}|${ex}`, {
          date: tests[0],
          p: profileOf(a, ex, dates.get(tests[0])!),
          prev: tests[1] ? { date: tests[1], p: profileOf(a, ex, dates.get(tests[1])!) } : null,
        });
      }
    return out;
  }, [idx, sessionInfo, settingsFor, state.excluded, state.fitModel]); // eslint-disable-line react-hooks/exhaustive-deps

  const lastTestDate = [...latestTests.entries()]
    .filter(([k]) => k.startsWith(`${athlete}|`))
    .map(([, t]) => t.date)
    .sort()
    .pop();

  // Session-Report: Termine mit Trainingseinheiten zuerst, sonst alle
  const allDates = [...new Set(processedGroup.map((s) => s.date))].sort().reverse();
  const [dateWant, setDate] = useState("");
  const date = allDates.includes(dateWant) ? dateWant : allDates[0];

  return (
    <div className="page report">
      <header className="team-head print-hide">
        <h1>Berichte</h1>
        <div className="controls">
          <Seg label="Bericht" value={mode} onChange={setMode} options={[["athlete", "Profilblatt"], ["session", "Trainingseinheit"]]} />
          {mode === "athlete" ? (
            <label className="field">
              <span>Person</span>
              <select value={athlete} onChange={(e) => setAthlete(e.target.value)}>
                {athletes.map((a) => (
                  <option key={a}>{a}</option>
                ))}
              </select>
            </label>
          ) : (
            <label className="field">
              <span>Termin</span>
              <select value={date} onChange={(e) => setDate(e.target.value)}>
                {allDates.map((d) => (
                  <option key={d} value={d}>
                    {fmtDate(d)}
                  </option>
                ))}
              </select>
            </label>
          )}
          {mode === "athlete" && athlete && lastTestDate && (
            <PdfButton app={app} athlete={athlete} date={lastTestDate} label={`PDF-Bericht Profiltest ${fmtDate(lastTestDate)}`} />
          )}
          {mode === "athlete" && athlete && lastTestDate && <PdfButton app={app} athlete={athlete} date={lastTestDate} development label="PDF-Entwicklungsbericht" />}
          <button className="btn subtle" onClick={() => window.print()}>
            Drucken
          </button>
        </div>
      </header>
      {mode === "athlete" && athlete && <AthleteSheet app={app} athlete={athlete} exercises={idx.get(athlete)!} latestTests={latestTests} />}
      {mode === "session" && date && <SessionReport app={app} date={date} idx={idx} profileOf={profileOf} />}
    </div>
  );
}

type Latest = Map<string, { date: string; p: Profile; prev: { date: string; p: Profile } | null }>;

function AthleteSheet({
  app,
  athlete,
  exercises,
  latestTests,
}: {
  app: AppState;
  athlete: string;
  exercises: Map<string, Map<string, ProcessedSet[]>>;
  latestTests: Latest;
}) {
  const { settingsFor, state } = app;
  const rows = [...exercises.keys()]
    .sort(byGerman)
    .map((ex) => {
      const t = latestTests.get(`${athlete}|${ex}`);
      if (!t) return null;
      const st = settingsFor(ex, athlete);
      const rm = e1rmValue(t.p);
      const top = heaviestLift(t.p.inc);
      const fv = buildFvProfile(t.p.all, { excluded: state.excluded, bodyFactor: st.bodyFactor });
      const ch = t.prev ? e1rmChange(t.p, t.prev.p) : null;
      // Rang im Team: 1RM relativ zum Körpergewicht (sonst absolut) beim letzten Test aller Personen
      const val = (p: Profile) => {
        const r = e1rmValue(p);
        return r ? (p.bw ? r / p.bw : r) : null;
      };
      const own = val(t.p);
      const others = [...latestTests.entries()]
        .filter(([k]) => k.endsWith(`|${ex}`))
        .map(([, v]) => val(v.p))
        .filter((x): x is number => x != null);
      const rank = own != null ? others.filter((x) => x > own).length + 1 : null;
      return { ex, t, st, rm, top, fv, ch, rank, n: others.length };
    })
    .filter((r): r is NonNullable<typeof r> => !!r);
  const bw = rows.find((r) => r.t.p.bw)?.t.p.bw ?? null;

  if (!rows.length) return <p className="empty">Für {athlete} gibt es noch keinen Profiltest.</p>;

  return (
    <section className="panel sheet">
      <div className="sheet-head">
        <div>
          <div className="sheet-kicker">Profilblatt</div>
          <h2 className="sheet-name">{athlete}</h2>
        </div>
        <div className="sheet-meta">
          {bw ? `Körpergewicht ${fmt(bw)} kg · ` : ""}Stand {fmtDate(new Date().toISOString().slice(0, 10))}
        </div>
      </div>
      <div className="scroll">
        <table className="tbl compact">
          <thead>
            <tr>
              <th>Übung</th>
              <th>Test</th>
              <th className="n">1RM [kg]</th>
              <th className="n">90 %</th>
              <th className="n">1RM / KG</th>
              <th className="n">gemessen [kg]</th>
              <th className="n">v bei 1RM</th>
              <th className="n">Δ 1RM</th>
              <th className="n">V0 [m/s]</th>
              <th className="n">Pmax [W]</th>
              <th className="n">F0 [N/kg]</th>
              <th className="n">Rang</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.ex}>
                <td className="strong">{r.ex}</td>
                <td>{fmtDate(r.t.date)}</td>
                <td className="n strong">{fmt(r.rm)}</td>
                <td className="n">{r.rm && r.t.p.e1rm?.lo != null ? `${fmt(r.t.p.e1rm.lo, 0)}–${fmt(r.t.p.e1rm.hi, 0)}` : "–"}</td>
                <td className="n">{r.rm && r.t.p.bw ? fmt(r.rm / r.t.p.bw, 2) : "–"}</td>
                <td className="n">{r.top?.single ? fmt(r.top.load) : "–"}</td>
                <td className="n">
                  {fmt(r.st.mvt, 2)}
                  {r.st.mvtSource === "athlete" ? <sup className="own">i</sup> : null}
                </td>
                <td className={`n${r.ch?.clear ? (r.ch.delta > 0 ? " up" : " down") : ""}`} title={r.t.prev ? `zum Test vom ${fmtDate(r.t.prev.date)}` : undefined}>
                  {r.ch ? `${signed(r.ch.pct)} %${r.ch.clear ? " ✓" : ""}` : "–"}
                </td>
                <td className="n">{r.t.p.valid ? fmt(r.t.p.lin!.a, 2) : "–"}</td>
                <td className="n">{r.t.p.pmax ? fmt(r.t.p.pmax.power, 0) : "–"}</td>
                <td className="n">{r.fv.f0 != null && r.fv.bw ? fmt(r.fv.f0 / r.fv.bw, 1) : "–"}</td>
                <td className="n">{r.rank != null && r.n > 1 ? `${r.rank} / ${r.n}` : "–"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="hint below">
        1RM aus dem letzten Profiltest je Übung mit 90-%-Intervall; „gemessen“ ist die schwerste Einzelwiederholung. Δ 1RM zum
        vorigen Test, ✓ = größer als die Messunsicherheit. Rang: 1RM pro kg Körpergewicht im Vergleich zu allen mit Test in dieser
        Übung{app.state.viewGroup ? " (gewählte Gruppe)" : ""}. Ein „i“ kennzeichnet eine individuelle Geschwindigkeit bei 1RM.
      </p>
    </section>
  );
}

interface SessionRow {
  athlete: string;
  exercise: string;
  kind: string;
  sets: number;
  reps: number;
  volume: number;
  topLoad: number;
  vBest: number;
  vlMean: number | null;
  daily: { diffPct: number; e1rm: number; base: string } | null;
}

function SessionReport({
  app,
  date,
  idx,
  profileOf,
}: {
  app: AppState;
  date: string;
  idx: ReturnType<typeof index>;
  profileOf: (a: string, ex: string, sets: ProcessedSet[]) => Profile;
}) {
  const { sessionInfo, settingsFor, state } = app;
  const rows: SessionRow[] = [];
  for (const [a, exs] of idx)
    for (const [ex, dates] of exs) {
      const sets = dates.get(date)?.filter((s) => !state.excluded[s.id]);
      if (!sets?.length) continue;
      const kind = sessionInfo(a, ex, date)?.kind ?? "training";
      // Geschwindigkeitsverlust je Satz: von der schnellsten zur letzten gültigen Wiederholung
      const vls = sets
        .filter((s) => s.reps.length > 1)
        .map((s) => {
          const valid = s.reps.filter((r) => r.valid);
          const last = valid[valid.length - 1];
          return last && s.best.v > 0 ? 1 - last.v / s.best.v : null;
        })
        .filter((x): x is number => x != null);
      // Tagesform gegen den letzten Profiltest vor diesem Termin
      let daily: SessionRow["daily"] = null;
      if (kind === "training") {
        const before = [...dates.keys()].filter((d) => d < date && sessionInfo(a, ex, d)?.kind === "test").sort().pop();
        if (before) {
          const est = dailyEstimate(profileOf(a, ex, dates.get(before)!), sets, settingsFor(ex, a).mvt);
          if (est) daily = { diffPct: est.diffPct, e1rm: est.e1rm, base: before };
        }
      }
      rows.push({
        athlete: a,
        exercise: ex,
        kind: kind === "test" ? "Profiltest" : "Training",
        sets: sets.length,
        reps: sets.reduce((n, s) => n + s.reps.length, 0),
        volume: sets.reduce((n, s) => n + s.load * s.reps.length, 0),
        topLoad: Math.max(...sets.map((s) => s.load)),
        vBest: Math.max(...sets.map((s) => s.best.v)),
        vlMean: vls.length ? mean(vls) : null,
        daily,
      });
    }
  rows.sort((x, y) => byGerman(x.athlete, y.athlete) || byGerman(x.exercise, y.exercise));

  const exportCsv = () =>
    downloadCsv(
      `Trainingseinheit_${date}.csv`,
      ["Name", "Übung", "Art", "Sätze", "Wdh", "Volumen [kg]", "Höchste Last [kg]", "Beste v [m/s]", "Ø Velocity-Loss [%]", "1RM heute [kg]", "Tagesform [%]"],
      rows.map((r) => [
        r.athlete,
        r.exercise,
        r.kind,
        r.sets,
        r.reps,
        r.volume,
        r.topLoad,
        r.vBest,
        r.vlMean != null ? Math.round(r.vlMean * 1000) / 10 : null,
        r.daily ? Math.round(r.daily.e1rm * 10) / 10 : null,
        r.daily ? Math.round(r.daily.diffPct * 10) / 10 : null,
      ]),
    );

  return (
    <section className="panel sheet">
      <div className="sheet-head">
        <div>
          <div className="sheet-kicker">Trainingseinheit</div>
          <h2 className="sheet-name">{fmtDate(date)}</h2>
        </div>
        <button className="btn print-hide" onClick={exportCsv}>
          Als CSV exportieren
        </button>
      </div>
      <div className="scroll">
        <table className="tbl compact">
          <thead>
            <tr>
              <th>Name</th>
              <th>Übung</th>
              <th>Art</th>
              <th className="n">Sätze</th>
              <th className="n">Wdh</th>
              <th className="n">Volumen [kg]</th>
              <th className="n">Höchste Last</th>
              <th className="n">Beste v [m/s]</th>
              <th className="n" title="Mittlerer Geschwindigkeitsverlust je Satz, schnellste bis letzte Wiederholung">Ø Velocity-Loss</th>
              <th className="n" title="Tages-1RM aus den Sätzen dieses Tages, verglichen mit dem letzten Profiltest">Tagesform</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.athlete + r.exercise}>
                <td className="strong">{r.athlete}</td>
                <td>{r.exercise}</td>
                <td>{r.kind}</td>
                <td className="n">{r.sets}</td>
                <td className="n">{r.reps}</td>
                <td className="n">{fmt(r.volume, 0)}</td>
                <td className="n">{fmt(r.topLoad)}</td>
                <td className="n">{fmt(r.vBest, 2)}</td>
                <td className="n">{r.vlMean != null ? `${fmt(r.vlMean * 100, 0)} %` : "–"}</td>
                <td
                  className={`n${r.daily && Math.abs(r.daily.diffPct) >= 5 ? (r.daily.diffPct > 0 ? " up" : " down") : ""}`}
                  title={r.daily ? `1RM heute ${fmt(r.daily.e1rm)} kg, Test vom ${fmtDate(r.daily.base)}` : undefined}
                >
                  {r.daily ? `${signed(r.daily.diffPct)} %` : "–"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="hint below">
        Volumen = Summe aus Last × Wiederholungen. Velocity-Loss je Satz von der schnellsten bis zur letzten gültigen Wiederholung.
        Tagesform: 1RM aus den Sätzen des Tages mit der Steigung des letzten Profiltests; farbig ab ±5 %.
      </p>
    </section>
  );
}
