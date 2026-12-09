import { useMemo } from "react";
import {
  buildFvProfile,
  buildProfile,
  dailyEstimate,
  e1rmChange,
  e1rmCv,
  e1rmValue,
  CV_LABEL,
  CV_LIMITS,
  estimateAccuracy,
  fmt,
  fmtDate,
  heaviestLift,
  isNum,
  loadTable,
  lowR2,
  protocolFlags,
  type Profile,
} from "../engine";
import { CV_COLOR, ProfileChart } from "./Chart";
import { FvPanel } from "./FvPanel";
import { PdfButton } from "./pdf/PdfButton";
import { Key, Kpi, NumInput } from "./components";
import { datesFor, exercisesFor, setsFor, type AppState, type Slot } from "./store";
import { C } from "./theme";

export function AthleteView({ app, sel, setSel }: { app: AppState; sel: Required<Slot>; setSel: (s: Partial<Slot>) => void }) {
  const { processed, athletes, state, settingsFor, toggleExcluded, sessionInfo } = app;
  const { athlete, exercise, date } = sel;
  const settings = settingsFor(exercise, athlete);
  const exercises = exercisesFor(processed, athlete);
  const dates = datesFor(processed, athlete, exercise);

  const profileOn = (d: string): Profile =>
    buildProfile(setsFor(processed, athlete, exercise, d), {
      mvt: settings.mvt,
      metric: settings.metric,
      excluded: state.excluded,
      model: state.fitModel,
    });

  const prof = useMemo(() => profileOn(date), [processed, athlete, exercise, date, settings.mvt, settings.metric, state.excluded, state.fitModel]); // eslint-disable-line react-hooks/exhaustive-deps
  const history = useMemo(
    () => dates.map((d) => ({ date: d, p: d === date ? prof : profileOn(d) })),
    [dates.join(), prof], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const earlier = history.filter((h) => h.date < date).slice(0, 2);
  const kindOf = (d: string) => sessionInfo(athlete, exercise, d)?.kind;
  // Tagesform: an Trainingstagen das 1RM aus den Sätzen des Tages und der Steigung des letzten Profiltests
  const baseline = history.find((h) => h.date < date && kindOf(h.date) === "test" && e1rmValue(h.p));
  const daily =
    kindOf(date) === "training" && baseline ? dailyEstimate(baseline.p, prof.inc, settings.mvt) : null;
  // Genauigkeit: Schätzung nur aus den Sätzen vor den Einzelwiederholungen vs. gemessenes Maximum
  const accuracy =
    kindOf(date) === "test"
      ? estimateAccuracy(
          setsFor(processed, athlete, exercise, date),
          { mvt: settings.mvt, metric: settings.metric, excluded: state.excluded, model: state.fitModel },
        )
      : null;

  const { lin, valid, bw, pmax, e1rm } = prof;
  const cv = e1rmCv(prof);
  const rm = e1rmValue(prof);
  const isTest = sessionInfo(athlete, exercise, date)?.kind === "test";
  const top = heaviestLift(prof.inc);
  const protoFlags = isTest ? protocolFlags(prof.all, state.protocol) : [];
  const warns = prof.flags.filter((f) => f.level === "warn");
  const infos = [...prof.flags.filter((f) => f.level === "info"), ...protoFlags];
  const table = loadTable(prof, state.roundStep);
  // Kraft-Geschwindigkeits-Profil, dazu das des vorigen Termins zum Vergleich
  const fvOf = (p: Profile) => buildFvProfile(p.all, { excluded: state.excluded, bodyFactor: settings.bodyFactor });
  const fv = fvOf(prof);
  const fvEarlier = earlier[0] ? { label: `Termin vom ${fmtDate(earlier[0].date)}`, fv: fvOf(earlier[0].p) } : null;
  // Individuelle Geschwindigkeit bei 1RM: gilt nur für diese Person in dieser Übung
  const setMvt = (v: number | null) => app.setAthleteMvt(athlete, exercise, v);
  const round2 = (v: number) => Math.round(v * 100) / 100;
  // Gemessene Geschwindigkeit an der schwersten Einzelwiederholung, über alle Profiltests
  const measuredMvts = history
    .filter((h) => sessionInfo(athlete, exercise, h.date)?.kind === "test")
    .map((h) => heaviestLift(h.p.inc))
    .filter((t): t is NonNullable<typeof t> => !!t && t.single)
    .map((t) => t.v);
  const meanMeasured = measuredMvts.length > 1 ? round2(measuredMvts.reduce((a, b) => a + b, 0) / measuredMvts.length) : null;
  const sourceText = {
    athlete: `individuell für ${athlete}`,
    exercise: "für die Übung festgelegt",
    default: "Standard der Übung",
  }[settings.mvtSource];
  const vLabel = { mv: "Mean Velocity", pv: "Peak Velocity", mpv: "Mean Propulsive Velocity" }[settings.metric];

  return (
    <div className="ath">
      <nav className="roster" aria-label="Athlet:innen">
        {athletes.map((a) => (
          <button key={a} className="roster-item" aria-current={a === athlete ? "true" : undefined} onClick={() => setSel({ athlete: a, exercise })}>
            {a}
          </button>
        ))}
      </nav>
      <div className="ath-main">
        <label className="roster-select">
          <span className="sr">Athlet:in</span>
          <select value={athlete} onChange={(e) => setSel({ athlete: e.target.value, exercise })}>
            {athletes.map((a) => (
              <option key={a}>{a}</option>
            ))}
          </select>
        </label>
        <header className="ath-head">
          <h1>{athlete}</h1>
          <div className="controls">
            <div className="seg" role="group" aria-label="Übung">
              {exercises.map((e) => (
                <button key={e} aria-pressed={e === exercise} onClick={() => setSel({ athlete, exercise: e })}>
                  {e}
                </button>
              ))}
            </div>
            <label className="field">
              <span>Testtermin</span>
              <select value={date} onChange={(e) => setSel({ athlete, exercise, date: e.target.value })}>
                {dates.map((d) => (
                  <option key={d} value={d}>
                    {fmtDate(d)}
                    {sessionInfo(athlete, exercise, d)?.kind === "training" ? " (Training)" : ""}
                  </option>
                ))}
              </select>
            </label>
            <label className="field mvt-field">
              <span>Geschwindigkeit bei 1RM [m/s]</span>
              <NumInput value={settings.mvt} onChange={setMvt} min={0.05} max={3} placeholder="keine" />
              <small className={`mvt-src ${settings.mvtSource}`}>
                <span className="mvt-src-text">{sourceText}</span>
                {settings.mvtSource === "athlete" && (
                  <button type="button" className="linkbtn print-hide mvt-reset" onClick={() => setMvt(null)}>
                    {settings.baseMvt != null ? `zurück auf ${fmt(settings.baseMvt, 2)} m/s setzen` : "individuellen Wert entfernen"}
                  </button>
                )}
              </small>
            </label>
            <PdfButton app={app} athlete={athlete} date={date} />
            <PdfButton app={app} athlete={athlete} date={date} development label="PDF-Entwicklung" />
            <button className="btn subtle print-hide" onClick={() => window.print()}>
              Drucken
            </button>
          </div>
        </header>

        {sessionInfo(athlete, exercise, date)?.kind === "training" && (
          <div className="banner" role="note">
            <span>
              Dieser Termin sieht nach Training aus, nicht nach einem Profiltest ({sessionInfo(athlete, exercise, date)!.reason}). Die
              Kennwerte sind entsprechend vorsichtig zu lesen.
            </span>
          </div>
        )}
        {isTest && top && (
          <p className="measured">
            <strong>Schwerste bewältigte Last: {fmt(top.load)} kg</strong> mit {fmt(top.v, 2)} m/s
            {top.single ? " (Einzelwiederholung)" : ""}
            {rm ? ` · geschätztes 1RM ${fmt(rm)} kg, ${rm >= top.load ? "+" : "\u2212"}${fmt(Math.abs((rm / top.load - 1) * 100))} % dazu` : ""}
            <span className="hint">
              {" "}
              Wurde bis zum Maximum getestet, ist das das gemessene 1RM und {fmt(top.v, 2)} m/s die individuelle Geschwindigkeit
              bei 1RM.
            </span>
            {top.single && round2(top.v) !== settings.mvt && (
              <button type="button" className="linkbtn print-hide" onClick={() => setMvt(round2(top.v))}>
                {fmt(top.v, 2)} m/s als individuelle Geschwindigkeit übernehmen
              </button>
            )}
            {accuracy?.predicted != null && (
              <span className="accuracy">
                Nur aus den Sätzen vor den Einzelwiederholungen ({accuracy.nLoads} Lasten) geschätzt:{" "}
                <strong>{fmt(accuracy.predicted)} kg</strong>
                {accuracy.predictedLo != null ? ` (90 %: ${fmt(accuracy.predictedLo, 0)}–${fmt(accuracy.predictedHi, 0)} kg)` : ""},{" "}
                {accuracy.errPct! >= 0 ? "+" : "\u2212"}
                {fmt(Math.abs(accuracy.errPct!))} % zum gemessenen Maximum
                {accuracy.inInterval === false ? " – außerhalb des Intervalls" : ""}.
              </span>
            )}
            {meanMeasured != null && meanMeasured !== settings.mvt && (
              <button type="button" className="linkbtn print-hide" onClick={() => setMvt(meanMeasured)}>
                Mittel aus {measuredMvts.length} Tests übernehmen ({fmt(meanMeasured, 2)} m/s)
              </button>
            )}
          </p>
        )}
        {kindOf(date) === "training" && (
          <section className="panel daily">
            <h2>Tagesform</h2>
            {daily ? (
              <>
                <div className="kpis">
                  <Kpi
                    label="1RM heute"
                    value={fmt(daily.e1rm)}
                    unit=" kg"
                    sub={daily.lo != null ? `90 %: ${fmt(daily.lo, 0)}–${fmt(daily.hi, 0)} kg` : " "}
                  />
                  <Kpi
                    label={`zum Test vom ${fmtDate(baseline!.date)}`}
                    value={`${daily.diffPct >= 0 ? "+" : "\u2212"}${fmt(Math.abs(daily.diffPct))}`}
                    unit=" %"
                    sub={`Test: ${fmt(daily.base)} kg`}
                  />
                </div>
                <p className="hint">
                  Aus {daily.n === 1 ? "einem Satz" : `${daily.n} Sätzen`} dieses Tages mit der Steigung des letzten Profiltests
                  geschätzt. Liegt der Wert außerhalb von etwa ±5 %, lohnt es sich, die Trainingslasten anzupassen.
                </p>
              </>
            ) : (
              <p className="empty">
                Für die Tagesform braucht es einen früheren Profiltest dieser Übung mit 1RM-Schätzung
                {settings.mvt == null ? " und eine Geschwindigkeit bei 1RM" : ""}.
              </p>
            )}
          </section>
        )}
        <div className="kpis six">
          <Kpi
            label="Geschätztes 1RM"
            value={rm ? fmt(rm) : "–"}
            unit=" kg"
            sub={
              rm && e1rm?.lo != null
                ? `90 %: ${fmt(e1rm.lo, 0)}–${fmt(e1rm.hi, 0)} kg · bei ${fmt(settings.mvt, 2)} m/s`
                : settings.mvt != null
                  ? `bei ${fmt(settings.mvt, 2)} m/s`
                  : "keine Geschwindigkeit bei 1RM hinterlegt"
            }
          />
          <Kpi
            label="V0 · v bei 0 kg"
            value={valid ? fmt(lin!.a, 2) : "–"}
            unit=" m/s"
            sub={
              valid
                ? `extrapoliert ab ${fmt(prof.minL, 0)} kg${prof.minL && rm && prof.minL > rm * 0.4 ? " (weit!)" : ""}` +
                  (lin!.b < 0 ? ` · L0 ${fmt(-lin!.a / lin!.b, 0)} kg` : "")
                : "Profil nicht bestimmbar"
            }
            bad={!!(valid && prof.minL && rm && prof.minL > rm * 0.4)}
          />
          <Kpi
            label="Unsicherheit 1RM (CV)"
            value={cv ? `± ${fmt(cv.kg)}` : "–"}
            unit=" kg"
            sub={
              cv ? (
                <span className="cv-sub">
                  <i className="cv-dot" style={{ background: CV_COLOR[cv.level] }} />
                  CV {fmt(cv.pct)} % des 1RM · {CV_LABEL[cv.level]}
                </span>
              ) : (
                "ab 3 Lasten mit Streuung"
              )
            }
          />
          <Kpi
            label="1RM relativ"
            value={rm && bw ? fmt(rm / bw, 2) : "–"}
            unit=" × KG"
            sub={bw ? `Körpergewicht ${fmt(bw)} kg` : "ohne Körpergewicht"}
          />
          <Kpi
            label="Pmax"
            value={pmax ? fmt(pmax.power, 0) : "–"}
            unit=" W"
            sub={
              pmax
                ? `bei ${fmt(pmax.load)} kg${isNum(pmax.v) ? ` / ${fmt(pmax.v, 2)} m/s` : ""}${bw ? ` · ${fmt(pmax.power / bw)} W/kg` : ""}`
                : "nicht bestimmbar"
            }
          />
          <Kpi
            label="Profilgüte R²"
            value={valid && isNum(lin!.r2) ? fmt(lin!.r2, 2) : "–"}
            sub={`${prof.nLoads} ${prof.nLoads === 1 ? "Last" : "Lasten"} gewertet`}
            bad={valid && lowR2(lin!.r2)}
          />
        </div>

        {warns.length > 0 && (
          <div className="banner" role="note">
            <span>{warns.length === 1 ? "Eine Warnung" : `${warns.length} Warnungen`} zur Datenqualität. Lies die Kennwerte mit Vorsicht.</span>
            <button className="linkbtn" onClick={() => document.getElementById("quality")?.scrollIntoView({ behavior: "smooth", block: "center" })}>
              Warnungen ansehen
            </button>
          </div>
        )}

        <section className="panel">
          <div className="panel-head">
            <h2>Last-Geschwindigkeits- und Last-Leistungs-Profil</h2>
            <p className="hint print-hide">Punkt anklicken, um einen Satz aus der Auswertung zu nehmen.</p>
          </div>
          <div className="keys">
            <Key shape="dot" color={C.blue}>
              {vLabel}, linke Achse
            </Key>
            {cv ? (
              <Key shape="band" color={CV_COLOR[cv.level]}>
                Unsicherheit 1RM ± {fmt(cv.kg)} kg (CV {fmt(cv.pct)} %)
              </Key>
            ) : (
              <Key shape="band" color={C.blue}>
                90-%-Band der Geraden
              </Key>
            )}
            <Key shape="square" color={C.green}>
              Mean Power, rechte Achse
            </Key>
            <Key shape="dash" color={C.blue}>
              Verlängerung bis 0 kg (V0) und 1RM
            </Key>
            <Key shape="diamond" color={C.ink}>
              Pmax
            </Key>
            {prof.exc.length > 0 && <Key shape="hollow">nicht gewertet</Key>}
            {earlier.length > 0 && (
              <Key shape="line" color={C.ghost}>
                frühere Testtermine
              </Key>
            )}
          </div>
          <ProfileChart
            mode="both"
            annotate
            onToggle={toggleExcluded}
            height={440}
            items={[
              ...earlier.map((h) => ({ key: h.date, prof: h.p, vColor: C.ghost, pColor: C.ghost, muted: true, name: fmtDate(h.date) })),
              { key: "cur", prof, vColor: C.blue, pColor: C.green },
            ]}
          />
          {valid && (
            <p className="formula">
              v = {fmt(lin!.a, 3)} {lin!.b < 0 ? "−" : "+"} {fmt(Math.abs(lin!.b), 4)} × Last
              <span>
                Theoretische Maximalgeschwindigkeit ohne Last (V0) {fmt(lin!.a, 2)} m/s, theoretische Maximallast (L0){" "}
                {fmt(-lin!.a / lin!.b)} kg
              </span>
            </p>
          )}
        </section>

        <div className="grid2">
          <section className="panel" id="quality">
            <h2>Hinweise zur Datenqualität</h2>
            {prof.flags.length === 0 && <p className="ok">Keine Auffälligkeiten. Das Profil ist sauber.</p>}
            <ul className="flags">
              {[...warns, ...infos].map((f, i) => (
                <li key={i} className={`flag ${f.level}`}>
                  {f.text}
                </li>
              ))}
            </ul>
          </section>
          <section className="panel">
            <h2>Trainingslasten aus dem Profil</h2>
            {table.length ? (
              <table className="tbl">
                <thead>
                  <tr>
                    <th className="n">% 1RM</th>
                    <th className="n">Last [kg]</th>
                    <th className="n">Erwartete Geschwindigkeit [m/s]</th>
                  </tr>
                </thead>
                <tbody>
                  {table.map((r) => (
                    <tr key={r.pct}>
                      <td className="n">{r.pct} %</td>
                      <td className="n strong">{fmt(r.load)}</td>
                      <td className="n">{fmt(r.v, 2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className="empty">Ohne gültiges Profil und 1RM lassen sich keine Trainingslasten ableiten.</p>
            )}
          </section>
        </div>

        <section className="panel">
          <h2>Sätze</h2>
          <div className="scroll">
            <table className="tbl">
              <thead>
                <tr>
                  <th className="print-hide">Gewertet</th>
                  <th className="n">Last [kg]</th>
                  <th className="n">% KG</th>
                  <th className="n">Beste Rep [m/s]</th>
                  <th className="n">Mean Power [W]</th>
                  <th className="n">W/kg</th>
                  <th className="n">Weg [cm]</th>
                  <th>Alle Wiederholungen [m/s]</th>
                </tr>
              </thead>
              <tbody>
                {prof.all.map((s) => {
                  const off = !!state.excluded[s.id];
                  return (
                    <tr key={s.id} className={off ? "off" : undefined}>
                      <td className="print-hide">
                        <input type="checkbox" checked={!off} onChange={() => toggleExcluded(s.id)} aria-label={`Satz mit ${fmt(s.load, 1)} kg werten`} />
                      </td>
                      <td className="n strong">{fmt(s.load, 1)}</td>
                      <td className="n">{bw ? `${Math.round((s.load / bw) * 100)} %` : "–"}</td>
                      <td className="n strong">{fmt(s.best.v, 2)}</td>
                      <td className="n">{fmt(s.best.mp, 0)}</td>
                      <td className="n">{bw && isNum(s.best.mp) ? fmt(s.best.mp / bw) : "–"}</td>
                      <td className="n">{fmt(s.best.rom)}</td>
                      <td>
                        {s.reps.map((r) => (
                          <span
                            key={r.rep}
                            className={`rep${r === s.best ? " best" : ""}${r.valid ? "" : " invalid"}`}
                            title={
                              r.valid
                                ? `Wiederholung ${r.rep}: ${fmt(r.v, 2)} m/s, ${fmt(r.mp, 0)} W, Weg ${fmt(r.rom)} cm`
                                : `Wiederholung ${r.rep} nicht gewertet: Weg ${fmt(r.rom)} cm, typisch ${fmt(s.typicalRom)} cm`
                            }
                          >
                            {fmt(r.v, 2)}
                          </span>
                        ))}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        <FvPanel fv={fv} earlier={fvEarlier} />

        <section className="panel">
          <h2>Verlauf</h2>
          {history.length > 1 ? (
            <table className="tbl">
              <thead>
                <tr>
                  <th>Testtermin</th>
                  <th className="n">1RM [kg]</th>
                  <th className="n">90-%-Intervall [kg]</th>
                  <th className="n" title={`Standardfehler des 1RM in % des 1RM; grün bis ${CV_LIMITS.good} %, gelb bis ${CV_LIMITS.ok} %`}>
                    CV 1RM
                  </th>
                  <th className="n">Δ 1RM</th>
                  <th className="n">V0 [m/s]</th>
                  <th className="n">Pmax [W]</th>
                  <th className="n">F0 [N]</th>
                  <th className="n">R²</th>
                </tr>
              </thead>
              <tbody>
                {history.map((h, i) => {
                  const r = e1rmValue(h.p);
                  const ch = history[i + 1] ? e1rmChange(h.p, history[i + 1].p) : null;
                  return (
                    <tr key={h.date} className={h.date === date ? "current" : undefined}>
                      <td>{fmtDate(h.date)}</td>
                      <td className="n strong">{fmt(r)}</td>
                      <td className="n">{r && h.p.e1rm?.lo != null ? `${fmt(h.p.e1rm.lo, 0)}–${fmt(h.p.e1rm.hi, 0)}` : "–"}</td>
                      <CvCell p={h.p} />
                      <td
                        className={`n${ch?.clear ? (ch.delta > 0 ? " up" : " down") : ""}`}
                        title={
                          ch?.hw != null
                            ? `${ch.delta > 0 ? "+" : ""}${fmt(ch.delta)} kg; Messunsicherheit ±${fmt(ch.hw)} kg` +
                              (ch.clear ? " – deutliche Veränderung" : " – innerhalb der Messunsicherheit")
                            : undefined
                        }
                      >
                        {ch == null ? "–" : `${ch.pct > 0 ? "+" : ""}${fmt(ch.pct)} %`}
                        {ch?.clear ? " \u2713" : ""}
                      </td>
                      <td className="n">{h.p.valid ? fmt(h.p.lin!.a, 2) : "–"}</td>
                      <td className="n">{h.p.pmax ? fmt(h.p.pmax.power, 0) : "–"}</td>
                      <td className="n">{fmt(fvOf(h.p).f0, 0)}</td>
                      <td className="n">{h.p.valid && isNum(h.p.lin!.r2) ? fmt(h.p.lin!.r2, 2) : "–"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          ) : (
            <p className="empty">
              Bisher gibt es einen Testtermin für {exercise}. Sobald ein weiterer dazukommt, erscheint hier der Vergleich und im
              Diagramm das frühere Profil.
            </p>
          )}
          {history.length > 1 && (
            <p className="hint below">
              Ein Häkchen bei Δ 1RM heißt: Die Veränderung ist größer als die gemeinsame Messunsicherheit beider Schätzungen
              (90 %). Ohne Häkchen lässt sie sich noch nicht sicher vom Rauschen unterscheiden.
            </p>
          )}
        </section>
      </div>
    </div>
  );
}

function CvCell({ p }: { p: Profile }) {
  const cv = e1rmCv(p);
  return (
    <td className="n" title={cv ? `± ${fmt(cv.kg)} kg` : undefined}>
      {cv ? (
        <span className="cv-sub">
          <i className="cv-dot" style={{ background: CV_COLOR[cv.level] }} />
          {fmt(cv.pct)} %
        </span>
      ) : (
        "–"
      )}
    </td>
  );
}
