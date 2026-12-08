/**
 * Daten für den PDF-Bericht eines Profiltests: alles, was für die Auswertung eines Termins
 * wichtig ist, an einer Stelle gesammelt (ohne Darstellung).
 */
import {
  buildFvProfile,
  buildProfile,
  byGerman,
  e1rmChange,
  e1rmCv,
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
  bw: number | null;
  e1rm: number | null;
  lo: number | null;
  hi: number | null;
  /** schwerste bewältigte Last (Einzelwiederholung) */
  top: { load: number; v: number; single: boolean } | null;
  /** Profilgerade v = a + b · Last */
  a: number | null;
  b: number | null;
  minL: number | null;
  maxL: number | null;
  r2: number | null;
  nLoads: number;
  /** Geschwindigkeit bei 1RM, mit der gerechnet wurde */
  mvt: number | null;
  v0: number | null;
  l0: number | null;
  pmax: number | null;
  pmaxLoad: number | null;
  f0: number | null;
  fvV0: number | null;
  fvPmax: number | null;
  /** Unsicherheit des 1RM: Standardfehler in % des 1RM (CV) */
  cv: number | null;
  cvLevel: "good" | "ok" | "poor" | null;
  /** Veränderung des 1RM zum vorherigen Test */
  change: Change | null;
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

function exerciseReport(app: AppState, athlete: string, exercise: string, date: string): ExerciseReport {
  const { processedAll, sessionInfo, state } = app;
  const mine = processedAll.filter((s) => s.athlete === athlete);
  const st = app.settingsFor(exercise, athlete);
  const byDate = new Map<string, ProcessedSet[]>();
  for (const s of mine) if (s.exercise === exercise) (byDate.get(s.date) ?? byDate.set(s.date, []).get(s.date)!).push(s);
  const kind = (d: string) => sessionInfo(athlete, exercise, d)?.kind;
  const profile = profileFor(app, athlete, exercise, byDate.get(date)!);
  const isTest = kind(date) === "test";
  const prevDate = [...byDate.keys()].filter((d) => d < date && kind(d) === "test").sort().pop();
  const previous = prevDate ? { date: prevDate, profile: profileFor(app, athlete, exercise, byDate.get(prevDate)!) } : null;
  const testDates = [...byDate.keys()].filter((d) => d <= date && kind(d) === "test").sort();
  const history: HistoryPoint[] = [];
  let before: Profile | null = null;
  for (const d of testDates) {
    const p = d === date ? profile : profileFor(app, athlete, exercise, byDate.get(d)!);
    const r = e1rmValue(p);
    const fv = buildFvProfile(p.all, { excluded: state.excluded, bodyFactor: st.bodyFactor });
    const lin = p.valid ? p.lin! : null;
    history.push({
      date: d,
      bw: byDate.get(d)!.find((x) => x.bw)?.bw ?? null,
      e1rm: r,
      lo: r ? (p.e1rm?.lo ?? null) : null,
      hi: r ? (p.e1rm?.hi ?? null) : null,
      top: heaviestLift(p.inc),
      a: lin?.a ?? null,
      b: lin?.b ?? null,
      minL: p.minL ?? null,
      maxL: p.maxL ?? null,
      r2: lin?.r2 ?? null,
      nLoads: p.nLoads,
      mvt: p.mvt ?? null,
      v0: lin?.a ?? null,
      l0: lin && lin.b < 0 ? -lin.a / lin.b : null,
      pmax: p.pmax?.power ?? null,
      pmaxLoad: p.pmax?.load ?? null,
      f0: fv.valid ? fv.f0 : null,
      fvV0: fv.valid ? fv.v0 : null,
      fvPmax: fv.valid ? fv.pmax : null,
      cv: e1rmCv(p)?.pct ?? null,
      cvLevel: e1rmCv(p)?.level ?? null,
      change: before ? e1rmChange(p, before) : null,
      isTest: true,
    });
    before = p;
  }
  return {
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
  };
}

/** Bericht für eine Person an einem Termin: alle an diesem Tag getesteten Übungen. */
export function athleteReport(app: AppState, athlete: string, date: string): AthleteReport {
  const mine = app.processedAll.filter((s) => s.athlete === athlete);
  const exercises = [...new Set(mine.filter((s) => s.date === date).map((s) => s.exercise))].sort(byGerman);
  return {
    athlete,
    date,
    bw: mine.find((s) => s.date === date && s.bw)?.bw ?? null,
    exercises: exercises.map((ex) => exerciseReport(app, athlete, ex, date)),
  };
}

/** Entwicklungsbericht: alle Übungen mit Profiltests, jeweils bezogen auf den letzten Test */
export function developmentReport(app: AppState, athlete: string): AthleteReport | null {
  const mine = app.processedAll.filter((s) => s.athlete === athlete);
  const lastTest = new Map<string, string>();
  for (const s of mine)
    if (app.sessionInfo(athlete, s.exercise, s.date)?.kind === "test" && s.date > (lastTest.get(s.exercise) ?? "")) lastTest.set(s.exercise, s.date);
  if (!lastTest.size) return null;
  const date = [...lastTest.values()].sort().pop()!;
  const withBw = mine.filter((s) => s.bw).sort((x, y) => (x.date < y.date ? 1 : -1));
  return {
    athlete,
    date,
    bw: withBw[0]?.bw ?? null,
    exercises: [...lastTest.entries()].sort((x, y) => byGerman(x[0], y[0])).map(([ex, d]) => exerciseReport(app, athlete, ex, d)),
  };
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
