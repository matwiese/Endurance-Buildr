/**
 * Daten für den PDF-Bericht eines Profiltests: alles, was für die Auswertung eines Termins
 * wichtig ist, an einer Stelle gesammelt (ohne Darstellung).
 */
import {
  buildFvProfile,
  buildProfile,
  byGerman,
  e1rmChange,
  e1rmValue,
  estimateAccuracy,
  heaviestLift,
  loadTable,
  protocolFlags,
  type Accuracy,
  type Change,
  type ExerciseSettings,
  type Flag,
  type FvProfile,
  type LoadRow,
  type ProcessedSet,
  type Profile,
} from "../engine";
import type { AppState } from "./store";

export interface HistoryPoint {
  date: string;
  e1rm: number | null;
  lo: number | null;
  hi: number | null;
  v0: number | null;
  pmax: number | null;
  f0: number | null;
  isTest: boolean;
}

export interface ExerciseReport {
  exercise: string;
  date: string;
  isTest: boolean;
  settings: ExerciseSettings;
  profile: Profile;
  fv: FvProfile;
  e1rm: number | null;
  /** Last bei v = 0 laut Gerade */
  l0: number | null;
  top: { load: number; v: number; single: boolean } | null;
  accuracy: Accuracy | null;
  protocol: Flag[];
  loads: LoadRow[];
  previous: { date: string; profile: Profile } | null;
  change: Change | null;
  history: HistoryPoint[];
}

export interface AthleteReport {
  athlete: string;
  date: string;
  bw: number | null;
  exercises: ExerciseReport[];
}

export interface ReportContext {
  /** z. B. Name des Coaches im Server-Betrieb */
  author: string | null;
  roundStep: number;
  protocolText: string;
  fitModel: string;
}

function profileFor(app: AppState, athlete: string, exercise: string, sets: ProcessedSet[]) {
  const st = app.settingsFor(exercise, athlete);
  return buildProfile(sets, { mvt: st.mvt, metric: st.metric, excluded: app.state.excluded, model: app.state.fitModel });
}

/** Bericht für eine Person an einem Termin: alle an diesem Tag getesteten Übungen. */
export function athleteReport(app: AppState, athlete: string, date: string): AthleteReport {
  const { processedAll, sessionInfo, state } = app;
  const mine = processedAll.filter((s) => s.athlete === athlete);
  const exercises = [...new Set(mine.filter((s) => s.date === date).map((s) => s.exercise))].sort(byGerman);
  const out: ExerciseReport[] = [];
  for (const exercise of exercises) {
    const st = app.settingsFor(exercise, athlete);
    const byDate = new Map<string, ProcessedSet[]>();
    for (const s of mine) if (s.exercise === exercise) (byDate.get(s.date) ?? byDate.set(s.date, []).get(s.date)!).push(s);
    const kind = (d: string) => sessionInfo(athlete, exercise, d)?.kind;
    const profile = profileFor(app, athlete, exercise, byDate.get(date)!);
    const isTest = kind(date) === "test";
    const prevDate = [...byDate.keys()].filter((d) => d < date && kind(d) === "test").sort().pop();
    const previous = prevDate ? { date: prevDate, profile: profileFor(app, athlete, exercise, byDate.get(prevDate)!) } : null;
    const history: HistoryPoint[] = [...byDate.keys()]
      .filter((d) => d <= date && kind(d) === "test")
      .sort()
      .map((d) => {
        const p = d === date ? profile : profileFor(app, athlete, exercise, byDate.get(d)!);
        const r = e1rmValue(p);
        return {
          date: d,
          e1rm: r,
          lo: r ? (p.e1rm?.lo ?? null) : null,
          hi: r ? (p.e1rm?.hi ?? null) : null,
          v0: p.valid ? p.lin!.a : null,
          pmax: p.pmax?.power ?? null,
          f0: buildFvProfile(p.all, { excluded: state.excluded, bodyFactor: st.bodyFactor }).f0,
          isTest: true,
        };
      });
    out.push({
      exercise,
      date,
      isTest,
      settings: st,
      profile,
      fv: buildFvProfile(profile.all, { excluded: state.excluded, bodyFactor: st.bodyFactor }),
      e1rm: e1rmValue(profile),
      l0: profile.valid ? -profile.lin!.a / profile.lin!.b : null,
      top: heaviestLift(profile.inc),
      accuracy: isTest
        ? estimateAccuracy(byDate.get(date)!, { mvt: st.mvt, metric: st.metric, excluded: state.excluded, model: state.fitModel })
        : null,
      protocol: isTest ? protocolFlags(profile.all, state.protocol) : [],
      loads: loadTable(profile, state.roundStep, [40, 50, 60, 70, 75, 80, 85, 90, 95, 100]),
      previous,
      change: previous ? e1rmChange(profile, previous.profile) : null,
      history,
    });
  }
  return { athlete, date, bw: mine.find((s) => s.date === date && s.bw)?.bw ?? null, exercises: out };
}

/** Alle Personen mit Daten an einem Termin (in der aktuellen Gruppe) */
export function athletesOn(app: AppState, date: string): string[] {
  return [...new Set(app.processedGroup.filter((s) => s.date === date).map((s) => s.athlete))].sort(byGerman);
}

export function reportContext(app: AppState): ReportContext {
  const p = app.state.protocol;
  return {
    author: app.user,
    roundStep: app.state.roundStep,
    protocolText:
      `Stufentest: ${p.repsHigh} Wdh. je Stufe, bis die erste Wiederholung langsamer als ` +
      `${String(p.switchV).replace(".", ",")} m/s ist, danach ${p.repsLow === 1 ? "Einzelwiederholungen" : `${p.repsLow} Wdh.`} bis zum Maximum`,
    fitModel: app.state.fitModel === "robust" ? "robuste Gerade (Huber)" : "lineare Regression (kleinste Quadrate)",
  };
}
