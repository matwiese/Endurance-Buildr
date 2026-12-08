import { useState } from "react";
import { buildProfile, byGerman, e1rmValue, fmt, fmtDate, isNum, lowR2 } from "../engine";
import { ProfileChart } from "./Chart";
import { Key, Seg } from "./components";
import { datesFor, exercisesFor, resolveSlot, setsFor, type AppState, type Slot } from "./store";
import { C, SERIES } from "./theme";

const MAX_SLOTS = 6;

export function CompareView({ app, openAthlete }: { app: AppState; openAthlete: (s: Required<Slot>) => void }) {
  const { processed, athletes, state, update, settingsFor } = app;
  const [mode, setMode] = useState<"v" | "p" | "both">("v");
  const [rel, setRel] = useState(false);

  const fix = (s: Partial<Slot>) => resolveSlot(processed, athletes, s)!;
  const slots: Required<Slot>[] = (() => {
    if (state.compare?.length) return state.compare.map(fix);
    // Standard: die zwei ersten Personen in der häufigsten Übung
    const by: Record<string, Set<string>> = {};
    for (const s of processed) (by[s.exercise] ??= new Set()).add(s.athlete);
    const ex = Object.keys(by).sort((a, b) => by[b].size - by[a].size || byGerman(a, b))[0];
    return athletes
      .filter((a) => by[ex]?.has(a))
      .slice(0, 2)
      .map((a) => fix({ athlete: a, exercise: ex }));
  })();
  const setSlots = (s: Slot[]) => update({ compare: s });
  const change = (i: number, patch: Partial<Slot>) => setSlots(slots.map((s, j) => (j === i ? fix({ ...s, ...patch }) : s)));
  const add = () => {
    const last = slots[slots.length - 1];
    const used = new Set(slots.map((s) => s.athlete));
    const next =
      athletes.find((a) => !used.has(a) && exercisesFor(processed, a).includes(last?.exercise)) ??
      athletes.find((a) => !used.has(a)) ??
      athletes[0];
    setSlots([...slots, fix({ athlete: next, exercise: last?.exercise })]);
  };

  const items = slots.map((slot, i) => {
    const st = settingsFor(slot.exercise, slot.athlete);
    const prof = buildProfile(setsFor(processed, slot.athlete, slot.exercise, slot.date), {
      mvt: st.mvt,
      metric: st.metric,
      excluded: state.excluded,
      model: state.fitModel,
    });
    const color = SERIES[i % SERIES.length];
    return { key: `s${i}`, prof, vColor: color, pColor: color, name: slot.athlete, slot, color };
  });
  const noBw = rel ? items.filter((i) => !i.prof.bw) : [];

  return (
    <div className="page">
      <header className="team-head">
        <h1>Vergleich</h1>
        <div className="controls">
          <Seg label="Anzeige" value={mode} onChange={setMode} options={[["v", "Geschwindigkeit"], ["p", "Leistung"], ["both", "Beides"]]} />
          <Seg label="Last" value={rel ? "rel" : "abs"} onChange={(v) => setRel(v === "rel")} options={[["abs", "in kg"], ["rel", "pro kg Körpergewicht"]]} />
        </div>
      </header>

      <section className="panel">
        <div className="slots" role="table" aria-label="Profile im Vergleich">
          <div className="slot slot-head" role="row">
            <span />
            <span role="columnheader">Name</span>
            <span role="columnheader">Übung</span>
            <span role="columnheader">Datum</span>
            <span />
          </div>
          {slots.map((s, i) => (
            <div className="slot" role="row" key={i}>
              <span className="swatch" style={{ background: SERIES[i % SERIES.length] }} aria-hidden="true" />
              <select aria-label={`Name, Profil ${i + 1}`} value={s.athlete} onChange={(e) => change(i, { athlete: e.target.value })}>
                {athletes.map((a) => (
                  <option key={a}>{a}</option>
                ))}
              </select>
              <select
                aria-label={`Übung, Profil ${i + 1}`}
                value={s.exercise}
                onChange={(e) => change(i, { exercise: e.target.value, date: undefined })}
              >
                {exercisesFor(processed, s.athlete).map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
              <select aria-label={`Datum, Profil ${i + 1}`} value={s.date} onChange={(e) => change(i, { date: e.target.value })}>
                {datesFor(processed, s.athlete, s.exercise).map((d) => (
                  <option key={d} value={d}>
                    {fmtDate(d)}
                  </option>
                ))}
              </select>
              <button
                className="icon-btn"
                onClick={() => setSlots(slots.filter((_, j) => j !== i))}
                disabled={slots.length <= 1}
                aria-label={`Profil ${i + 1} entfernen`}
                title="Profil entfernen"
              >
                ×
              </button>
            </div>
          ))}
        </div>
        <button className="btn add" onClick={add} disabled={slots.length >= MAX_SLOTS}>
          {slots.length >= MAX_SLOTS ? `Höchstens ${MAX_SLOTS} Profile gleichzeitig` : "Profil hinzufügen"}
        </button>
      </section>

      <section className="panel">
        <div className="keys">
          {items.map((i) => (
            <span className="key" key={i.key}>
              <span className="swatch" style={{ background: i.color }} aria-hidden="true" />
              {i.slot.athlete}, {i.slot.exercise}, {fmtDate(i.slot.date)}
            </span>
          ))}
        </div>
        {mode === "both" && (
          <div className="keys sub">
            <Key shape="dot" color={C.muted}>
              Geschwindigkeit, linke Achse
            </Key>
            <Key shape="square" color={C.muted}>
              Mean Power, rechte Achse
            </Key>
          </div>
        )}
        <ProfileChart items={items} mode={mode} rel={rel} height={460} powerDash={mode === "both" ? "2 4" : undefined} />
        {noBw.length > 0 && (
          <p className="hint">Ohne Körpergewicht im Export und daher nicht dargestellt: {noBw.map((i) => i.slot.athlete).join(", ")}.</p>
        )}
        <p className="hint">
          {mode !== "p" && "Große Punkte auf der roten Linie zeigen das geschätzte 1RM. "}
          {mode !== "v" && "Rauten zeigen Pmax. "}
          Sätze nimmst du in der Einzelauswertung aus der Wertung.
        </p>
      </section>

      <section className="panel">
        <div className="scroll">
          <table className="tbl team">
            <thead>
              <tr>
                <th>Profil</th>
                <th>Übung</th>
                <th>Datum</th>
                <th className="n">KG [kg]</th>
                <th className="n">1RM [kg]</th>
                <th className="n">90-%-Intervall</th>
                <th className="n">1RM / KG</th>
                <th className="n">Pmax [W]</th>
                <th className="n">Pmax [W/kg]</th>
                <th className="n">Last bei Pmax [kg]</th>
                <th className="n">v bei Pmax [m/s]</th>
                <th className="n">R²</th>
                <th className="n">Hinweise</th>
              </tr>
            </thead>
            <tbody>
              {items.map((i) => {
                const p = i.prof;
                const rm = e1rmValue(p);
                const w = p.flags.filter((f) => f.level === "warn");
                return (
                  <tr
                    key={i.key}
                    className="click"
                    tabIndex={0}
                    onClick={() => openAthlete(i.slot)}
                    onKeyDown={(e) => e.key === "Enter" && openAthlete(i.slot)}
                  >
                    <td className="strong">
                      <span className="swatch inline" style={{ background: i.color }} aria-hidden="true" />
                      {i.slot.athlete}
                    </td>
                    <td>{i.slot.exercise}</td>
                    <td>{fmtDate(i.slot.date)}</td>
                    <td className="n">{fmt(p.bw)}</td>
                    <td className="n strong">{fmt(rm)}</td>
                    <td className="n">{rm && p.e1rm?.lo != null ? `${fmt(p.e1rm.lo, 0)}–${fmt(p.e1rm.hi, 0)}` : "–"}</td>
                    <td className="n">{rm && p.bw ? fmt(rm / p.bw, 2) : "–"}</td>
                    <td className="n">{p.pmax ? fmt(p.pmax.power, 0) : "–"}</td>
                    <td className="n">{p.pmax && p.bw ? fmt(p.pmax.power / p.bw) : "–"}</td>
                    <td className="n">{p.pmax ? fmt(p.pmax.load) : "–"}</td>
                    <td className="n">{p.pmax && isNum(p.pmax.v) ? fmt(p.pmax.v, 2) : "–"}</td>
                    <td className={`n${p.valid && lowR2(p.lin!.r2) ? " bad" : ""}`}>{p.valid ? fmt(p.lin!.r2, 2) : "–"}</td>
                    <td className="n" title={w.map((f) => f.text).join("\n")}>
                      {w.length ? <span className="badge">{w.length}</span> : <span className="muted">{"–"}</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="hint below">Zeile anklicken, um die Einzelauswertung zu öffnen.</p>
      </section>
    </div>
  );
}
