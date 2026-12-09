import { useState } from "react";
import { demoSets, fmt, fmtDate, parseGymAwareCsv, type VelocityMetric } from "../engine";
import { NumInput } from "./components";
import { GymAwarePanel } from "./GymAwarePanel";
import type { AppState } from "./store";

type Msg = { ok?: string; error?: string } | null;

export function DataView({ app }: { app: AppState }) {
  const { state, update, processedAll: processed, exercises, settingsFor, mergeSets, sessionInfo, mode, legacy } = app;
  const server = mode === "server";
  const [msg, setMsg] = useState<Msg>(null);
  const [over, setOver] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const readFiles = async (files: FileList | File[]) => {
    const out: string[] = [];
    const errs: string[] = [];
    for (const f of Array.from(files)) {
      try {
        const r = parseGymAwareCsv(await f.text());
        if ("error" in r) errs.push(`${f.name}: ${r.error}`);
        else {
          const { added, replaced } = mergeSets(r.sets);
          const dates = [...new Set(r.sets.map((s) => s.date))].sort().map(fmtDate).join(", ");
          out.push(`${f.name}: ${r.sets.length} Sätze vom ${dates} importiert (${added} neu, ${replaced} überschrieben).${r.warnings.length ? " " + r.warnings.join(" ") : ""}`);
        }
      } catch (e) {
        errs.push(`${f.name} konnte nicht gelesen werden (${e}).`);
      }
    }
    setMsg(errs.length ? { error: [...errs, ...out].join(" ") } : { ok: out.join(" ") });
  };

  const dates = [...new Set(state.sets.map((s) => s.date))].sort().reverse();
  const nAthletes = new Set(state.sets.map((s) => s.athlete)).size;
  const dropped = processed.filter((s) => s.fastestDropped).length;
  const nExcluded = Object.keys(state.excluded).length;
  const setOverride = (ex: string, patch: { mvt?: number | null; metric?: VelocityMetric; bodyFactor?: number }) =>
    update((s) => ({ overrides: { ...s.overrides, [ex]: { ...s.overrides[ex], ...patch } } }));
  const resetOverride = (ex: string) =>
    update((s) => {
      const o = { ...s.overrides };
      delete o[ex];
      return { overrides: o };
    });

  return (
    <div className="page narrow">
      <h1>Daten und Einstellungen</h1>

      {server && legacy && (
        <section className="panel legacy">
          <h2>Daten aus diesem Browser übernehmen?</h2>
          <p>
            In diesem Browser liegen noch {legacy.sets.length} Sätze aus der Zeit vor der Server-Datenbank. Beim Übernehmen kommen sie
            zur gemeinsamen Datenbank dazu; Sätze, die dort schon vorhanden sind, bleiben unverändert.
          </p>
          <div className="row-btns">
            <button
              className="btn solid-ink"
              onClick={() => {
                const r = app.importLegacy();
                setMsg({ ok: `${r.added} Sätze aus diesem Browser in die Server-Datenbank übernommen.` });
              }}
            >
              Auf den Server übernehmen
            </button>
            <button className="btn" onClick={app.discardLegacy}>
              Nicht übernehmen, aus dem Browser entfernen
            </button>
          </div>
        </section>
      )}

      <section className="panel">
        <h2>Export importieren</h2>
        <p>
          Lade den GymAware-Export „Rep-Statistik“ als CSV hoch, auch mehrere Dateien auf einmal. Neue Testtermine kommen zu den
          vorhandenen Daten dazu. Sätze, die schon vorhanden sind, werden überschrieben.
        </p>
        <label
          className={`drop${over ? " over" : ""}`}
          onDragOver={(e) => {
            e.preventDefault();
            setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setOver(false);
            readFiles(e.dataTransfer.files);
          }}
        >
          <span>CSV-Dateien auswählen oder hierher ziehen</span>
          <input
            type="file"
            accept=".csv,text/csv"
            multiple
            onChange={(e) => {
              if (e.target.files) readFiles(e.target.files);
              e.target.value = "";
            }}
          />
        </label>
        {msg && (
          <p className={msg.error ? "msg err" : "msg ok"} role="status">
            {msg.error || msg.ok}
          </p>
        )}
      </section>

      <GymAwarePanel app={app} />

      <section className="panel">
        <h2>Datenbestand</h2>
        {state.sets.length ? (
          <>
            <p>
              {nAthletes} Athlet:innen, {state.sets.length} Sätze. Testtermine: {dates.map(fmtDate).join(", ")}.
            </p>
            {server && (
              <p className="hint">
                Die Daten liegen in der gemeinsamen Datenbank auf dem Server; Änderungen sehen alle Coaches nach spätestens 15 Sekunden.
                Der Server legt täglich eine Sicherung an.{" "}
                <a href="./api/backup" download>
                  Sicherung jetzt herunterladen
                </a>
              </p>
            )}
            <table className="tbl compact">
              <thead>
                <tr>
                  <th>Testtermin</th>
                  <th className="n">Athlet:innen</th>
                  <th className="n">Sätze</th>
                  <th className="n" title="Person × Übung mit Stufentest (mindestens 3 Lasten, kurze Sätze)">Profiltests</th>
                  <th>Quelle</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {dates.map((d) => {
                  const ds = state.sets.filter((s) => s.date === d);
                  return (
                    <tr key={d}>
                      <td>{fmtDate(d)}</td>
                      <td className="n">{new Set(ds.map((s) => s.athlete)).size}</td>
                      <td className="n">{ds.length}</td>
                      <td className="n">
                        {
                          [...new Set(ds.map((s) => `${s.athlete}|${s.exercise}`))].filter(
                            (k) => sessionInfo(k.split("|")[0], k.split("|")[1], d)?.kind === "test",
                          ).length
                        }
                      </td>
                      <td>{[...new Set(ds.map((s) => ({ csv: "CSV", api: "GymAware Cloud", demo: "Beispieldaten" } as const)[s.source]))].join(", ")}</td>
                      <td className="n">
                        <button className="linkbtn" onClick={() => update((s) => ({ sets: s.sets.filter((x) => x.date !== d) }))}>
                          Termin löschen
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </>
        ) : (
          <p className="empty">Noch keine Daten. Importiere einen Export oder lade die Beispieldaten.</p>
        )}
        <div className="row-btns">
          <button
            className="btn"
            onClick={() => {
              const r = mergeSets(demoSets());
              setMsg({ ok: `Beispieldaten geladen (${r.added} Sätze, fiktive Personen).` });
            }}
          >
            Beispieldaten laden
          </button>
          <button className="btn" disabled={!nExcluded} onClick={() => update({ excluded: {} })}>
            {nExcluded === 0 ? "Keine Sätze ausgeschlossen" : nExcluded === 1 ? "Ausgeschlossenen Satz wieder werten" : `${nExcluded} ausgeschlossene Sätze wieder werten`}
          </button>
          {!confirmDelete ? (
            <button className="btn danger" disabled={!state.sets.length} onClick={() => setConfirmDelete(true)}>
              Alle Daten löschen
            </button>
          ) : (
            <>
              <button
                className="btn danger solid"
                onClick={() => {
                  update({ sets: [], excluded: {}, compare: null });
                  setConfirmDelete(false);
                  setMsg({ ok: server ? "Alle Messdaten wurden aus der Server-Datenbank gelöscht." : "Alle Messdaten wurden auf diesem Gerät gelöscht." });
                }}
              >
                {server ? "Wirklich löschen – für alle Coaches" : "Wirklich alle Messdaten löschen"}
              </button>
              <button className="btn" onClick={() => setConfirmDelete(false)}>
                Abbrechen
              </button>
            </>
          )}
        </div>
      </section>

      <section className="panel">
        <h2>Auswertung einstellen</h2>
        <div className="mvt-grid">
          <label className="field wide">
            <span>Mindestweg einer Wiederholung, in % des typischen Wegs der Person in dieser Übung</span>
            <NumInput value={state.romPct} step={1} min={50} max={100} onChange={(v) => v != null && update({ romPct: Math.min(100, Math.max(50, v)) })} />
          </label>
          <label className="field">
            <span>Lasten runden auf [kg]</span>
            <select value={state.roundStep} onChange={(e) => update({ roundStep: parseFloat(e.target.value) })}>
              {[0.5, 1, 1.25, 2.5, 5].map((v) => (
                <option key={v} value={v}>
                  {fmt(v, v % 1 ? 2 : 0)}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Profilgerade</span>
            <select value={state.fitModel} onChange={(e) => update({ fitModel: e.target.value as "ols" | "robust" })}>
              <option value="ols">normal (kleinste Quadrate)</option>
              <option value="robust">robust (Ausreißer zählen weniger)</option>
            </select>
          </label>
        </div>
        <p className="hint">
          Die robuste Gerade (Huber-Regression) gewichtet Sätze herunter, die deutlich neben den anderen liegen, z. B. einen
          verpatzten Versuch. Sie braucht mindestens vier Lasten. Bei sauberen Profilen ändert sie das 1RM kaum.
        </p>
        <p className="hint">
          Aktuell{" "}
          {dropped === 0
            ? "wird keine schnellste Wiederholung"
            : dropped === 1
              ? "wird in einem Satz die schnellste Wiederholung"
              : `wird in ${dropped} Sätzen die schnellste Wiederholung`}{" "}
          wegen zu kurzen Wegs übergangen.
        </p>

        <h3>Ablauf des Stufentests</h3>
        <div className="mvt-grid">
          <label className="field">
            <span>Wiederholungen pro Stufe</span>
            <NumInput value={state.protocol.repsHigh} step={1} min={1} max={10} onChange={(v) => v != null && update((s) => ({ protocol: { ...s.protocol, repsHigh: Math.round(v) } }))} />
          </label>
          <label className="field">
            <span>bis der erste Rep langsamer ist als [m/s]</span>
            <NumInput value={state.protocol.switchV} min={0.1} max={2} onChange={(v) => v != null && update((s) => ({ protocol: { ...s.protocol, switchV: v } }))} />
          </label>
          <label className="field">
            <span>danach Wiederholungen pro Stufe</span>
            <NumInput value={state.protocol.repsLow} step={1} min={1} max={10} onChange={(v) => v != null && update((s) => ({ protocol: { ...s.protocol, repsLow: Math.round(v) } }))} />
          </label>
        </div>
        <p className="hint">
          Abweichungen vom Ablauf zeigt die Einzelauswertung als Hinweis. Die Geschwindigkeit des ersten Reps ist immer die Mean
          Velocity, wie sie GymAware im Training anzeigt.
        </p>

        <h3>Übungen</h3>
        {exercises.length ? (
          <div className="scroll">
            <table className="tbl compact">
              <thead>
                <tr>
                  <th>Übung im Export</th>
                  <th>Erkannt als</th>
                  <th>Metrik</th>
                  <th className="n">v bei 1RM [m/s]</th>
                  <th className="n" title="Anteil der Körpermasse, der für das Kraft-Geschwindigkeits-Profil mitbewegt wird">Körpermasse [%]</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {exercises.map((ex) => {
                  const st = settingsFor(ex);
                  const custom = !!state.overrides[ex];
                  return (
                    <tr key={ex}>
                      <td className="strong">{ex}</td>
                      <td>
                        {st.def.label}
                        <div className="note">{st.def.mvtNote}</div>
                      </td>
                      <td>
                        <select value={st.metric} onChange={(e) => setOverride(ex, { metric: e.target.value as VelocityMetric })}>
                          <option value="mv">Mean Velocity</option>
                          <option value="pv">Peak Velocity</option>
                          <option value="mpv">Mean Propulsive Velocity</option>
                        </select>
                      </td>
                      <td className="n">
                        <NumInput
                          value={st.mvt}
                          min={0.05}
                          max={3}
                          placeholder="kein 1RM"
                          ariaLabel={`Geschwindigkeit bei 1RM für ${ex}`}
                          onChange={(v) => setOverride(ex, { mvt: v })}
                        />
                        {(() => {
                          const n = Object.keys(state.athleteMvt).filter((k) => k.endsWith(`|${ex}`)).length;
                          return n ? <div className="note">{n === 1 ? "1 Person mit eigenem Wert" : `${n} Personen mit eigenem Wert`}</div> : null;
                        })()}
                      </td>
                      <td className="n">
                        <NumInput
                          value={Math.round(st.bodyFactor * 100)}
                          step={5}
                          min={0}
                          max={100}
                          ariaLabel={`Körpermassen-Anteil für ${ex}`}
                          onChange={(v) => v != null && setOverride(ex, { bodyFactor: Math.min(100, Math.max(0, v)) / 100 })}
                        />
                      </td>
                      <td>
                        <button className="linkbtn" disabled={!custom} onClick={() => resetOverride(ex)}>
                          {custom ? "Standard" : ""}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="empty">Sobald Daten da sind, erscheinen hier die Übungen mit ihren Einstellungen.</p>
        )}
        <p className="hint">Ein leeres Feld bei „v bei 1RM“ bedeutet: Profil und Pmax ja, aber keine 1RM-Schätzung.</p>
      </section>

      <section className="panel prose">
        <h2>So wird gerechnet</h2>
        <p>
          Pro Satz zählt die schnellste Wiederholung, sofern ihr Weg mindestens den eingestellten Anteil des typischen Wegs
          erreicht. Typisch heißt: Median aller Wiederholungen der Person in dieser Übung. So fallen abgebrochene oder verkürzte
          Wiederholungen heraus.
        </p>
        <p>
          Durch die besten Wiederholungen aller gewerteten Sätze wird eine Gerade gelegt (lineare Regression, Geschwindigkeit über
          Last). Das geschätzte 1RM ist die Last, bei der diese Gerade die eingestellte Geschwindigkeit bei 1RM erreicht.
        </p>
        <p>
          <strong>Neu: 90-%-Intervall.</strong> Aus der Streuung der Punkte um die Gerade folgt, wie genau das 1RM bestimmt ist
          (Delta-Methode, t-Verteilung). Das Intervall wird breiter, je weniger Lasten es gibt, je stärker die Punkte streuen und je
          weiter das 1RM über der schwersten getesteten Last liegt. Das hellblaue Band im Diagramm zeigt denselben Bereich für die
          ganze Gerade. Bei nur zwei Lasten lässt sich kein Intervall angeben.
        </p>
        <p>
          <strong>V0 – Geschwindigkeit bei 0 kg.</strong> Die Profilgerade wird (gestrichelt) bis 0 kg Zusatzlast verlängert; dort
          wird nur noch der eigene Körper bewegt. Das ist eine lineare Extrapolation von der leichtesten Last aus und umso
          verlässlicher, je leichter diese war (im Stufentest ab 20 kg gut, ab mehr als 40 % des 1RM wird gewarnt). Zum Vergleich
          mit dem Squat Jump (Samozino/Morin): V0 aus der Mean Velocity entspricht der mittleren Geschwindigkeit der Streckphase,
          das ist etwa die halbe Absprunggeschwindigkeit (v̄ = v_Absprung / 2). Bei einer Kniebeuge ohne Absprung wird am Ende
          abgebremst, V0 liegt dann etwas tiefer als beim Sprung.
        </p>
        <p>
          <strong>Unsicherheit des 1RM (CV).</strong> Wie bei GymAware als „± kg“ und in % des 1RM: der Standardfehler der
          1RM-Schätzung (etwa 68 % Sicherheit), geteilt durch das 1RM. Der farbige Korridor um die Gerade ist genau so breit, dass er
          die Geschwindigkeit bei 1RM bei 1RM ± Standardfehler schneidet. Farbe: grün bis 2,5 %, gelb bis 5 %, rot darüber
          (Richtwerte). Das 90-%-Intervall ist bewusst breiter und bleibt als Zahl erhalten. Ohne Geschwindigkeit bei 1RM wird
          stattdessen das 90-%-Band der Geraden gezeigt.
        </p>
        <p>
          Pmax stammt aus einer Parabel durch die Mean-Power-Werte über der Last; ihr Scheitel ist die Last mit maximaler Leistung.
          Die Geschwindigkeit bei Pmax wird aus dem Last-Geschwindigkeits-Profil abgelesen. Öffnet sich die Parabel nach oben, gibt
          es kein Maximum im Messbereich und die App zeigt keinen Wert.
        </p>
        <p>
          Der GymAware-Export enthält die Mean Velocity der gesamten konzentrischen Phase, nicht die Mean Propulsive Velocity. Bei
          leichten Lasten ist die Mean Velocity etwas niedriger. Literaturwerte für die Geschwindigkeit bei 1RM beziehen sich oft
          auf die Propulsive Velocity; verwende deshalb möglichst eigene Referenzwerte und bleib bei einem Wert, damit Tests
          vergleichbar sind. Bei Power Clean und Power Snatch wertet die App standardmäßig die Peak Velocity und schätzt kein 1RM.
        </p>
        <p>
          <strong>Robuste Gerade.</strong> Wahlweise gewichtet eine Huber-Regression Sätze herunter, die deutlich neben den anderen
          liegen. Die Streuung wird dabei mindestens mit 0,03 m/s angesetzt, damit saubere Profile unverändert bleiben.
        </p>
        <p>
          <strong>Genauigkeit und Tagesform.</strong> Wurde bis zu einer Einzelwiederholung getestet, schätzt die App das 1RM nur
          aus den Sätzen mit mehreren Wiederholungen und vergleicht es mit der schwersten bewältigten Last. An Trainingstagen
          ergibt sich das Tages-1RM aus den Sätzen des Tages und der Steigung des letzten Profiltests. Eine Veränderung zwischen
          zwei Tests gilt als deutlich, wenn sie größer ist als die gemeinsame Unsicherheit beider Schätzungen (90 %).
        </p>
        <p>
          <strong>Kraft-Geschwindigkeits-Profil.</strong> Kraft je Satz = (Last + Anteil der Körpermasse) · (g + a). Den Faktor
          (g + a) liefert die Mean Force von GymAware geteilt durch die Hantelmasse; ohne Mean Force wird mit g gerechnet. Durch
          Kraft und Mean Velocity wird eine Gerade gelegt: F0 (Kraft bei v = 0), V0 (v ohne Kraft), Pmax = F0 · V0 / 4 und die
          Steigung S_FV. Den Anteil der Körpermasse je Übung legst du oben in der Übungstabelle fest.
        </p>
        <p>
          <strong>Rep Builder.</strong> Reps-Max-Modelle (Epley, Epley modifiziert, linear), Anpassungsmethoden (RIR-Inkrement,
          Deducted Intensity, Relative Intensity, % Max Reps) und Progressionstabellen folgen Mladen Jovanović (R-Paket STMr) mit
          dessen Standardwerten. Die erwarteten Geschwindigkeiten kommen aus dem Last-Geschwindigkeits-Profil der Person.
        </p>
        <p>
          Gespeichert wird entweder in der Datenbank auf dem Server (wenn die App vom Firmenserver kommt) oder in diesem Browser
          (IndexedDB). Es werden keine Messdaten an Dritte übertragen.
        </p>
      </section>
    </div>
  );
}
