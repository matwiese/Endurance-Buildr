/**
 * Load-Velocity-Profiling 2.0: Genauigkeit der Schätzung, Tagesform aus dem Aufwärmen,
 * Veränderungen jenseits der Messunsicherheit.
 */
import { buildProfile, e1rmValue, type Profile, type ProfileOptions } from "./profile";
import { heaviestLift } from "./sessions";
import { mean, t95 } from "./stats";
import type { ProcessedSet } from "./types";

export interface Accuracy {
  /** Schwerste bewältigte Einzelwiederholung (gemessenes 1RM, wenn bis zum Maximum getestet) */
  measured: number;
  /** Geschwindigkeit an dieser Wiederholung = individuelle Geschwindigkeit bei 1RM */
  vAtMax: number;
  /** 1RM-Schätzung nur aus den Sätzen mit mehreren Wiederholungen (vor den Einzelwiederholungen) */
  predicted: number | null;
  predictedLo: number | null;
  predictedHi: number | null;
  /** Abweichung Schätzung − gemessen, in % des gemessenen */
  errPct: number | null;
  /** Liegt das gemessene 1RM im 90-%-Intervall der Schätzung? */
  inInterval: boolean | null;
  /** Anzahl Lasten, auf denen die Schätzung beruht */
  nLoads: number;
}

/**
 * Wie gut hätte das Profil das 1RM vorhergesagt? Geschätzt wird nur aus den Sätzen mit mehreren
 * Wiederholungen (im Stufentest die Sätze vor den Einzelwiederholungen) und mit der gemessenen
 * schwersten Einzelwiederholung verglichen.
 * Liefert null, wenn nicht bis zu einer Einzelwiederholung getestet wurde.
 */
export function estimateAccuracy(sets: ProcessedSet[], opt: ProfileOptions): Accuracy | null {
  const inc = sets.filter((s) => !opt.excluded[s.id]);
  const top = heaviestLift(inc);
  if (!top || !top.single) return null;
  const sub = inc.filter((s) => s.load < top.load && s.reps.length > 1);
  const nLoads = new Set(sub.map((s) => s.load)).size;
  const p = nLoads >= 2 ? buildProfile(sub, opt) : null;
  const predicted = p ? e1rmValue(p) : null;
  return {
    measured: top.load,
    vAtMax: top.v,
    predicted,
    predictedLo: predicted ? (p!.e1rm?.lo ?? null) : null,
    predictedHi: predicted ? (p!.e1rm?.hi ?? null) : null,
    errPct: predicted ? ((predicted - top.load) / top.load) * 100 : null,
    inInterval: predicted && p!.e1rm?.lo != null ? top.load >= p!.e1rm.lo! && top.load <= p!.e1rm.hi! : null,
    nLoads,
  };
}

export interface AccuracySummary {
  n: number;
  /** mittlere Abweichung (Vorzeichen: + = überschätzt) */
  meanErr: number | null;
  /** mittlere absolute Abweichung */
  meanAbsErr: number | null;
  /** Anteil, bei dem das gemessene 1RM im 90-%-Intervall lag */
  hitRate: number | null;
  /** Mittel der gemessenen Geschwindigkeiten bei 1RM */
  meanVAtMax: number | null;
}

export function summarizeAccuracy(list: Accuracy[]): AccuracySummary {
  const err = list.map((a) => a.errPct).filter((x): x is number => x != null);
  const hits = list.map((a) => a.inInterval).filter((x): x is boolean => x != null);
  return {
    n: list.length,
    meanErr: err.length ? mean(err) : null,
    meanAbsErr: err.length ? mean(err.map(Math.abs)) : null,
    hitRate: hits.length ? hits.filter(Boolean).length / hits.length : null,
    meanVAtMax: list.length ? mean(list.map((a) => a.vAtMax)) : null,
  };
}

export interface DailyEstimate {
  /** heutiges 1RM aus den Sätzen des Tages und der Steigung des Referenzprofils */
  e1rm: number;
  lo: number | null;
  hi: number | null;
  /** 1RM des Referenztests */
  base: number;
  /** Abweichung zum Referenztest in % */
  diffPct: number;
  /** Anzahl Sätze des Tages */
  n: number;
}

/**
 * Tages-1RM aus Aufwärm- oder Trainingssätzen: Die Steigung kommt aus dem letzten Profiltest
 * (sie ist zwischen Tagen recht stabil), die Höhe der Geraden aus den heutigen Sätzen.
 * Schon ein bis zwei Sätze reichen für eine Einschätzung der Tagesform.
 */
export function dailyEstimate(baseline: Profile, today: ProcessedSet[], mvt: number | null): DailyEstimate | null {
  const base = e1rmValue(baseline);
  if (!base || !baseline.lin || mvt == null || !today.length) return null;
  const b = baseline.lin.b;
  const a = mean(today.map((s) => s.best.v - b * s.load));
  const e1rm = (mvt - a) / b;
  if (!(e1rm > 0)) return null;
  const s = baseline.lin.s;
  const se = s != null ? s / Math.sqrt(today.length) / Math.abs(b) : null;
  const t = t95(baseline.lin.n - 2);
  return {
    e1rm,
    lo: se != null ? e1rm - t * se : null,
    hi: se != null ? e1rm + t * se : null,
    base,
    diffPct: (e1rm / base - 1) * 100,
    n: today.length,
  };
}

export interface Change {
  delta: number;
  pct: number;
  /** halbe Breite des 90-%-Intervalls der Differenz */
  hw: number | null;
  /** Veränderung größer als die kombinierte Messunsicherheit */
  clear: boolean | null;
}

/** Veränderung des 1RM zwischen zwei Profilen, verglichen mit der Messunsicherheit beider Schätzungen. */
export function e1rmChange(now: Profile, before: Profile): Change | null {
  const a = e1rmValue(now);
  const b = e1rmValue(before);
  if (!a || !b) return null;
  const hwA = now.e1rm?.lo != null ? (now.e1rm.hi! - now.e1rm.lo) / 2 : null;
  const hwB = before.e1rm?.lo != null ? (before.e1rm.hi! - before.e1rm.lo) / 2 : null;
  const hw = hwA != null && hwB != null ? Math.sqrt(hwA * hwA + hwB * hwB) : null;
  return { delta: a - b, pct: ((a - b) / b) * 100, hw, clear: hw != null ? Math.abs(a - b) > hw : null };
}

/** Grenzen für die Einordnung des CV des 1RM (Richtwerte, in %) */
export const CV_LIMITS = { good: 2.5, ok: 5 };

export interface E1rmCv {
  /** Standardfehler des 1RM in kg (± 1 SE, entspricht etwa 68 %) */
  kg: number;
  /** Variationskoeffizient: Standardfehler in % des 1RM */
  pct: number;
  level: "good" | "ok" | "poor";
  /** halbe Breite des Korridors um die Gerade in m/s (= |Steigung| · SE) */
  dv: number;
}

/**
 * Unsicherheit des 1RM wie bei GymAware („± kg ≈ % des 1RM“): Standardfehler der 1RM-Schätzung
 * (Delta-Methode) und daraus der CV. Der Korridor um die Gerade ist so breit, dass er die
 * Geschwindigkeit bei 1RM genau bei 1RM ± SE schneidet.
 */
export function e1rmCv(p: Profile): E1rmCv | null {
  const rm = e1rmValue(p);
  const se = p.e1rm?.se;
  if (!rm || se == null || !isFinite(se) || !p.valid) return null;
  const pct = (se / rm) * 100;
  return { kg: se, pct, level: pct <= CV_LIMITS.good ? "good" : pct <= CV_LIMITS.ok ? "ok" : "poor", dv: Math.abs(p.lin!.b) * se };
}

export const CV_LABEL = { good: "gut", ok: "mittel", poor: "unsicher" } as const;
