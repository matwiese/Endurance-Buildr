import { useMemo } from "react";
import {
  ADJUST_LABEL,
  blockPercents,
  buildProfile,
  byGerman,
  e1rmValue,
  fmt,
  fmtDate,
  formatAdjustment,
  loadAtVelocity,
  maxReps,
  percForRepsRir,
  prescribe,
  REPMAX_LABEL,
  repsToVelocityLoss,
  SCHEMES,
  type AdjustMethod,
  type LiftType,
  type LvLine,
  type Prescription,
  type RepMaxModel,
  type Volume,
} from "../engine";
import { downloadCsv, NumInput, Seg } from "./components";
import { DEFAULT_BUILDER, type AppState, type BuilderState } from "./store";

/** Bezugswerte einer Person: 1RM und Gerade aus dem letzten Profiltest */
interface Ref {
  athlete: string;
  date: string;
  e1rm: number;
  line: LvLine;
  mvt: number;
  training: boolean;
}

const METHODS: AdjustMethod[] = ["rir", "di", "rel_int", "perc_mr"];

export function RepBuilderView({ app }: { app: AppState }) {
  const { processedAll, state, update, settingsFor, sessionInfo, athletes } = app;
  const b: BuilderState = { ...DEFAULT_BUILDER, ...state.builder };
  const set = (patch: Partial<BuilderState>) => update((s) => ({ builder: { ...DEFAULT_BUILDER, ...s.builder, ...patch } }));

  // Übungen mit 1RM-Schätzung (nur Übungen mit Geschwindigkeit bei 1RM)
  const exercises = useMemo(
    () => [...new Set(processedAll.map((s) => s.exercise))].filter((e) => settingsFor(e).mvt != null).sort(byGerman),
    [processedAll, settingsFor],
  );
  const exercise = b.exercise && exercises.includes(b.exercise) ? b.exercise : exercises[0];

  /** Letzter Profiltest je Person (sonst letzter Termin mit gültigem Profil) */
  const refs = useMemo(() => {
    const out = new Map<string, Ref>();
    if (!exercise) return out;
    const byAthlete = new Map<string, Map<string, typeof processedAll>>();
    for (const s of processedAll) {
      if (s.exercise !== exercise) continue;
      const m = byAthlete.get(s.athlete) ?? byAthlete.set(s.athlete, new Map()).get(s.athlete)!;
      (m.get(s.date) ?? m.set(s.date, []).get(s.date)!).push(s);
    }
    for (const [athlete, dates] of byAthlete) {
      const st = settingsFor(exercise, athlete);
      if (st.mvt == null) continue;
      const sorted = [...dates.keys()].sort().reverse();
      const pick = (testOnly: boolean) => {
        for (const d of sorted) {
          if (testOnly && sessionInfo(athlete, exercise, d)?.kind !== "test") continue;
          const p = buildProfile(dates.get(d)!, { mvt: st.mvt, metric: st.metric, excluded: state.excluded, model: state.fitModel });
          const rm = e1rmValue(p);
          if (rm && p.lin) return { athlete, date: d, e1rm: rm, line: { a: p.lin.a, b: p.lin.b }, mvt: st.mvt!, training: !testOnly };
        }
        return null;
      };
      const r = pick(true) ?? pick(false);
      if (r) out.set(athlete, r);
    }
    return out;
  }, [processedAll, exercise, settingsFor, sessionInfo, state.excluded, state.fitModel]);

  const candidates = athletes.filter((a) => refs.has(a));
  const athlete = b.athlete && candidates.includes(b.athlete) ? b.athlete : candidates[0];
  const people = (b.scope === "athlete" ? [athlete] : candidates).filter(Boolean).map((a) => refs.get(a!)!);

  if (!exercises.length)
    return (
      <div className="page narrow">
        <h1>Rep Builder</h1>
        <p className="empty">Für die Verschreibung braucht es mindestens ein Profil mit 1RM-Schätzung.</p>
      </div>
    );

  const opts = (r: Ref) => ({ e1rm: r.e1rm, line: r.line, model: b.model, roundStep: b.roundStep });

  // Einzelner Satz: %1RM je Person aus dem gewählten Ziel
  const single = (r: Ref): { p: Prescription; reps: number } | null => {
    let perc: number;
    let reps = b.reps;
    // RPE wird als RIR gespeichert (RPE = 10 − RIR)
    if (b.target === "rir" || b.target === "rpe") perc = percForRepsRir(b.reps, b.rir, b.model);
    else if (b.target === "perc") perc = b.perc / 100;
    else {
      perc = loadAtVelocity(r.line, b.velocity) / r.e1rm;
      if (!(perc > 0 && perc <= 1)) return null;
      // Wiederholungen so, dass die gewünschte Reserve bleibt
      reps = Math.max(1, Math.floor(maxReps(perc, b.model) - b.rir));
    }
    return { p: prescribe(reps, perc, opts(r)), reps };
  };

  const block = blockPercents(b.weeks, { method: b.method, volume: b.volume, type: b.type, model: b.model });
  const compare = METHODS.map((m) => ({ m, rows: blockPercents(b.weeks, { method: m, volume: b.volume, type: b.type, model: b.model }) }));

  const exportBlock = () =>
    downloadCsv(
      `Block_${exercise}.csv`,
      ["Name", "1RM [kg]", "Test", ...b.weeks.flatMap((_, i) => [`W${i + 1} Last [kg]`, `W${i + 1} Sätze×Wdh`, `W${i + 1} v 1. Wdh [m/s]`])],
      people.map((r) => [
        r.athlete,
        Math.round(r.e1rm * 10) / 10,
        fmtDate(r.date),
        ...b.weeks.flatMap((w, i) => {
          const p = prescribe(w.reps, block[i].perc, opts(r));
          return [p.load, `${w.sets}×${w.reps}`, p.vFirst != null ? Math.round(p.vFirst * 100) / 100 : null];
        }),
      ]),
    );

  const setWeek = (i: number, patch: Partial<(typeof b.weeks)[number]>) =>
    set({ weeks: b.weeks.map((w, j) => (j === i ? { ...w, ...patch } : w)) });

  const targetLabel = { rir: "Wdh + RIR", rpe: "Wdh + RPE", perc: "% 1RM", velocity: "Geschwindigkeit" } as const;

  return (
    <div className="page builder">
      <header className="team-head">
        <h1>Rep Builder</h1>
        <div className="controls">
          <label className="field">
            <span>Übung</span>
            <select value={exercise} onChange={(e) => set({ exercise: e.target.value })}>
              {exercises.map((e) => (
                <option key={e}>{e}</option>
              ))}
            </select>
          </label>
          <Seg label="Für" value={b.scope} onChange={(v) => set({ scope: v })} options={[["all", "alle"], ["athlete", "eine Person"]]} />
          {b.scope === "athlete" && (
            <label className="field">
              <span>Person</span>
              <select value={athlete} onChange={(e) => set({ athlete: e.target.value })}>
                {candidates.map((a) => (
                  <option key={a}>{a}</option>
                ))}
              </select>
            </label>
          )}
          <label className="field">
            <span>Reps-Max-Modell</span>
            <select value={b.model} onChange={(e) => set({ model: e.target.value as RepMaxModel })}>
              {(Object.keys(REPMAX_LABEL) as RepMaxModel[]).map((m) => (
                <option key={m} value={m}>
                  {REPMAX_LABEL[m]}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Runden auf [kg]</span>
            <select value={b.roundStep} onChange={(e) => set({ roundStep: parseFloat(e.target.value) })}>
              {[0.5, 1, 1.25, 2.5, 5].map((v) => (
                <option key={v} value={v}>
                  {fmt(v, v % 1 ? 2 : 0)}
                </option>
              ))}
            </select>
          </label>
          <button className="btn subtle print-hide" onClick={() => window.print()}>
            Drucken
          </button>
        </div>
      </header>

      {!people.length && <p className="empty">Für {exercise} gibt es in der aktuellen Auswahl kein Profil mit 1RM-Schätzung.</p>}

      <section className="panel">
        <h2>Einzelner Satz</h2>
        <div className="builder-inputs">
          <Seg label="Ziel" value={b.target} onChange={(v) => set({ target: v })} options={Object.entries(targetLabel) as [BuilderState["target"], string][]} />
          {b.target !== "velocity" && (
            <label className="field">
              <span>Wiederholungen</span>
              <NumInput value={b.reps} step={1} min={1} max={30} onChange={(v) => v != null && set({ reps: Math.max(1, Math.round(v)) })} />
            </label>
          )}
          {b.target === "rir" && (
            <label className="field">
              <span>RIR (Wdh in Reserve)</span>
              <NumInput value={b.rir} step={0.5} min={0} max={10} onChange={(v) => v != null && set({ rir: Math.max(0, v) })} />
            </label>
          )}
          {b.target === "rpe" && (
            <label className="field">
              <span>RPE</span>
              <NumInput value={10 - b.rir} step={0.5} min={5} max={10} onChange={(v) => v != null && set({ rir: Math.max(0, 10 - v) })} />
            </label>
          )}
          {b.target === "perc" && (
            <label className="field">
              <span>% 1RM</span>
              <NumInput value={b.perc} step={2.5} min={20} max={100} onChange={(v) => v != null && set({ perc: v })} />
            </label>
          )}
          {b.target === "velocity" && (
            <>
              <label className="field">
                <span>v 1. Wdh [m/s]</span>
                <NumInput value={b.velocity} step={0.05} min={0.1} max={2} onChange={(v) => v != null && set({ velocity: v })} />
              </label>
              <label className="field">
                <span>RIR mindestens</span>
                <NumInput value={b.rir} step={1} min={0} max={10} onChange={(v) => v != null && set({ rir: Math.max(0, v) })} />
              </label>
            </>
          )}
          <label className="field">
            <span>Velocity-Loss-Grenze [%]</span>
            <NumInput value={b.vlLimit} step={5} min={5} max={50} onChange={(v) => v != null && set({ vlLimit: v })} />
          </label>
        </div>
        <div className="scroll">
          <table className="tbl compact">
            <thead>
              <tr>
                <th>Name</th>
                <th className="n">1RM [kg]</th>
                <th className="n">Last [kg]</th>
                <th className="n">% 1RM</th>
                <th className="n">Wdh</th>
                <th className="n">RIR / RPE</th>
                <th className="n">v 1. Wdh</th>
                <th className="n">v letzte Wdh</th>
                <th className="n">Velocity-Loss</th>
                <th className="n" title="Satz beenden, wenn eine Wiederholung langsamer ist">Abbruch bei v</th>
                <th className="n" title="Wiederholungen bis zur Velocity-Loss-Grenze">Wdh bis Grenze</th>
              </tr>
            </thead>
            <tbody>
              {people.map((r) => {
                const s = single(r);
                if (!s)
                  return (
                    <tr key={r.athlete}>
                      <td className="strong">{r.athlete}</td>
                      <td className="n">{fmt(r.e1rm)}</td>
                      <td colSpan={9} className="muted">
                        Diese Geschwindigkeit liegt außerhalb des Profils.
                      </td>
                    </tr>
                  );
                const { p, reps } = s;
                const vl = b.vlLimit / 100;
                return (
                  <tr key={r.athlete} className={p.rir < 0 ? "bad-row" : undefined}>
                    <td className="strong" title={`Test vom ${fmtDate(r.date)}${r.training ? " (Training)" : ""}, v bei 1RM ${fmt(r.mvt, 2)} m/s`}>
                      {r.athlete}
                    </td>
                    <td className="n">{fmt(r.e1rm)}</td>
                    <td className="n strong">{fmt(p.load)}</td>
                    <td className="n">{fmt(p.perc * 100, 0)} %</td>
                    <td className="n">{reps}</td>
                    <td className="n">{p.rir < 0 ? "nicht machbar" : `${fmt(p.rir)} / ${fmt(p.rpe)}`}</td>
                    <td className="n">{fmt(p.vFirst, 2)}</td>
                    <td className="n">{fmt(p.vLast, 2)}</td>
                    <td className="n">{p.velocityLoss != null ? `${fmt(p.velocityLoss * 100, 0)} %` : "–"}</td>
                    <td className="n">{p.vFirst != null ? fmt(p.vFirst * (1 - vl), 2) : "–"}</td>
                    <td className="n">{p.rir >= 0 ? repsToVelocityLoss(p.perc, vl, r.line, r.e1rm, b.model) : "–"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="hint below">
          Die Last folgt aus dem Reps-Max-Modell ({REPMAX_LABEL[b.model]}) und dem 1RM des letzten Profiltests; die Geschwindigkeiten
          aus dem Last-Geschwindigkeits-Profil der Person. RPE = 10 − RIR. Die letzte Wiederholung ist so schnell wie frisch eine Last,
          mit der nur noch RIR + 1 Wiederholungen möglich wären; bei RIR 0 ist das die Geschwindigkeit bei 1RM.
        </p>
      </section>

      <section className="panel">
        <div className="panel-head">
          <h2>Block über mehrere Wochen</h2>
          <button className="btn print-hide" disabled={!people.length} onClick={exportBlock}>
            Als CSV exportieren
          </button>
        </div>
        <div className="builder-inputs print-hide">
          <Seg
            label="Anpassung"
            value={b.method}
            onChange={(v) => set({ method: v })}
            options={METHODS.map((m) => [m, ADJUST_LABEL[m]] as [AdjustMethod, string])}
          />
          <Seg
            label="Volumen"
            value={b.volume}
            onChange={(v) => set({ volume: v })}
            options={[
              ["intensive", "intensiv"],
              ["normal", "normal"],
              ["extensive", "extensiv"],
            ] as [Volume, string][]}
          />
          <Seg
            label="Art"
            value={b.type}
            onChange={(v) => set({ type: v })}
            options={[
              ["grinding", "Kraft"],
              ["ballistic", "ballistisch"],
              ["conservative", "vorsichtig"],
            ] as [LiftType, string][]}
          />
          <label className="field">
            <span>Ablauf</span>
            <select
              value={b.scheme}
              onChange={(e) => {
                const sc = SCHEMES[e.target.value];
                const reps = b.weeks[0]?.reps ?? 5;
                const sets = b.weeks[0]?.sets ?? 3;
                set({ scheme: e.target.value, weeks: sc.steps.map((step) => ({ reps, sets, step })) });
              }}
            >
              {Object.entries(SCHEMES).map(([k, v]) => (
                <option key={k} value={k}>
                  {v.label}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="scroll">
          <table className="tbl compact block-plan">
            <thead>
              <tr>
                <th />
                {b.weeks.map((_, i) => (
                  <th key={i} className="n">
                    Woche {i + 1}
                  </th>
                ))}
                <th className="print-hide" />
              </tr>
            </thead>
            <tbody>
              <tr className="print-hide">
                <td>Sätze × Wdh</td>
                {b.weeks.map((w, i) => (
                  <td key={i} className="n week-in">
                    <NumInput value={w.sets} step={1} min={1} max={10} ariaLabel={`Woche ${i + 1} Sätze`} onChange={(v) => v != null && setWeek(i, { sets: Math.max(1, Math.round(v)) })} />
                    ×
                    <NumInput value={w.reps} step={1} min={1} max={20} ariaLabel={`Woche ${i + 1} Wiederholungen`} onChange={(v) => v != null && setWeek(i, { reps: Math.max(1, Math.round(v)) })} />
                  </td>
                ))}
                <td className="print-hide">
                  <button className="linkbtn" onClick={() => set({ weeks: [...b.weeks, { ...b.weeks[b.weeks.length - 1], step: 0 }] })}>
                    + Woche
                  </button>
                </td>
              </tr>
              <tr className="print-hide">
                <td title="0 = schwerste Woche, negative Werte = leichter">Stufe</td>
                {b.weeks.map((w, i) => (
                  <td key={i} className="n">
                    <select value={w.step} aria-label={`Woche ${i + 1} Stufe`} onChange={(e) => setWeek(i, { step: parseInt(e.target.value) })}>
                      {[-4, -3, -2, -1, 0, 1].map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                  </td>
                ))}
                <td className="print-hide">
                  {b.weeks.length > 1 && (
                    <button className="linkbtn" onClick={() => set({ weeks: b.weeks.slice(0, -1) })}>
                      − Woche
                    </button>
                  )}
                </td>
              </tr>
              <tr>
                <td>Vorgabe</td>
                {b.weeks.map((w, i) => (
                  <td key={i} className="n">
                    {w.sets} × {w.reps} · {formatAdjustment(b.method, block[i].adj)}
                    <div className="note">{fmt(block[i].perc * 100, 1)} % 1RM</div>
                  </td>
                ))}
                <td className="print-hide" />
              </tr>
              {people.map((r) => (
                <tr key={r.athlete}>
                  <td className="strong" title={`1RM ${fmt(r.e1rm)} kg, Test vom ${fmtDate(r.date)}`}>
                    {r.athlete}
                    <div className="note">1RM {fmt(r.e1rm)} kg</div>
                  </td>
                  {b.weeks.map((w, i) => {
                    const p = prescribe(w.reps, block[i].perc, opts(r));
                    return (
                      <td key={i} className="n">
                        <strong>{fmt(p.load)} kg</strong>
                        <div className="note">
                          v ≈ {fmt(p.vFirst, 2)} · RIR {fmt(Math.max(0, p.rir), 0)}
                        </div>
                      </td>
                    );
                  })}
                  <td className="print-hide" />
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="hint below">
          Progression nach Mladen Jovanović (STMr): Die Stufe 0 ist die schwerste Woche, jede Stufe darunter ist um ein festes Maß
          leichter ({b.method === "rir" ? "1 Wdh in Reserve" : b.method === "di" ? "2,5 % 1RM" : b.method === "rel_int" ? "5 % Relative Intensity" : "10 % Max Reps"}).
          Das Volumen legt fest, wie weit die schwerste Woche vom Versagen entfernt bleibt. „Ballistisch“ und „vorsichtig“ rechnen
          mit doppelt bzw. dreifach so vielen Wiederholungen (mehr Reserve, z. B. für Power Clean oder Sprungkniebeugen). Unter
          der Last steht die erwartete Geschwindigkeit der ersten Wiederholung.
        </p>
      </section>

      <section className="panel print-hide">
        <h2>Anpassungsmethoden im Vergleich</h2>
        <p className="hint">Gleicher Ablauf, gleiche Wiederholungen – % 1RM je Methode (Standardwerte aus STMr).</p>
        <div className="scroll">
          <table className="tbl compact">
            <thead>
              <tr>
                <th>Methode</th>
                {b.weeks.map((w, i) => (
                  <th key={i} className="n">
                    W{i + 1}: {w.sets}×{w.reps}, Stufe {w.step}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {compare.map(({ m, rows }) => (
                <tr key={m} className={m === b.method ? "current" : undefined}>
                  <td className="strong">{ADJUST_LABEL[m]}</td>
                  {rows.map((x, i) => (
                    <td key={i} className="n">
                      {fmt(x.perc * 100, 1)} %<div className="note">{formatAdjustment(m, x.adj)}</div>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
