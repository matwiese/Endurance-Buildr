import { fmt } from "./format";
import {
  huberFit,
  inverseEstimate,
  isNum,
  linFit,
  quadFit,
  type InverseEstimate,
  type LinFit,
  type QuadFit,
} from "./stats";
import type { Flag, ProcessedSet, VelocityMetric } from "./types";

export interface Pmax {
  load: number;
  power: number;
  /** Geschwindigkeit bei Pmax laut Last-Geschwindigkeits-Gerade */
  v: number | null;
  inRange: boolean;
}

export interface Profile {
  all: ProcessedSet[];
  inc: ProcessedSet[];
  exc: ProcessedSet[];
  lin: LinFit | null;
  model: FitModel;
  /** Nur beim robusten Modell: Gewicht je gewertetem Satz (Reihenfolge wie `inc`) */
  weights: number[] | null;
  /** Gerade fällt mit steigender Last */
  valid: boolean;
  mvt: number | null;
  metric: VelocityMetric;
  /** Geschätztes 1RM mit 90-%-Intervall */
  e1rm: InverseEstimate | null;
  minL: number | null;
  maxL: number | null;
  bw: number | null;
  quad: QuadFit | null;
  pmax: Pmax | null;
  nLoads: number;
  flags: Flag[];
}

/** Auswertungsmodell der Last-Geschwindigkeits-Geraden */
export type FitModel = "ols" | "robust";

export interface ProfileOptions {
  mvt: number | null;
  metric: VelocityMetric;
  excluded: Record<string, boolean>;
  /** "ols" (Standard, wie bisher) oder "robust" (Huber: Ausreißer zählen weniger) */
  model?: FitModel;
}

/** Werte e1RM nur aus, wenn es positiv und nicht absurd extrapoliert ist. */
export const e1rmValue = (p: Profile): number | null =>
  p.valid && p.e1rm && p.e1rm.x > 0 ? p.e1rm.x : null;

/** R² unter 0,90 (auf zwei Stellen gerundet) gilt als unsicheres Profil. */
export const lowR2 = (r2: number | null | undefined) => isNum(r2) && Math.round(r2 * 100) / 100 < 0.9;

/**
 * Last-Geschwindigkeits- und Last-Leistungs-Profil für eine Person, eine Übung, einen Testtermin.
 * Methodik identisch zur bisherigen VBT-Profil-App, ergänzt um das 90-%-Intervall des 1RM.
 */
export function buildProfile(sets: ProcessedSet[], opt: ProfileOptions): Profile {
  const { mvt, metric, excluded } = opt;
  const model: FitModel = opt.model ?? "ols";
  const all = [...sets].sort((a, b) => a.load - b.load || a.time.localeCompare(b.time));
  const inc = all.filter((s) => !excluded[s.id]);
  const exc = all.filter((s) => excluded[s.id]);
  const loads = inc.map((s) => s.load);
  const vels = inc.map((s) => s.best.v);

  const robust = model === "robust" && new Set(loads).size >= 4 ? huberFit(loads, vels) : null;
  const lin: LinFit | null = robust ?? linFit(loads, vels);
  const weights = robust ? robust.weights : null;
  const valid = !!lin && lin.b < 0;
  const e1rm = valid && mvt != null ? inverseEstimate(lin!, mvt) : null;
  const minL = loads.length ? Math.min(...loads) : null;
  const maxL = loads.length ? Math.max(...loads) : null;
  const bw = all.find((s) => s.bw)?.bw ?? null;

  const withPower = inc.filter((s) => isNum(s.best.mp));
  const quad = quadFit(
    withPower.map((s) => s.load),
    withPower.map((s) => s.best.mp as number),
  );
  let pmax: Pmax | null = null;
  if (quad && quad.c2 < 0) {
    const L = -quad.c1 / (2 * quad.c2);
    pmax = {
      load: L,
      power: quad.c0 + quad.c1 * L + quad.c2 * L * L,
      v: valid ? lin!.a + lin!.b * L : null,
      inRange: L >= minL! && L <= maxL!,
    };
  }

  const nLoads = new Set(loads).size;
  const flags: Flag[] = [];
  const warn = (text: string) => flags.push({ level: "warn", text });
  const info = (text: string) => flags.push({ level: "info", text });

  if (nLoads < 2) warn("Für ein Profil braucht es mindestens zwei unterschiedliche Lasten.");
  else if (!valid)
    warn("Die Geschwindigkeit sinkt mit steigender Last nicht. Aus diesen Sätzen lässt sich kein 1RM schätzen.");

  const perLoad = [...new Set(loads)]
    .sort((a, b) => a - b)
    .map((L) => ({ L, v: Math.max(...inc.filter((s) => s.load === L).map((s) => s.best.v)) }));
  for (let i = 1; i < perLoad.length; i++) {
    const lo = perLoad[i - 1];
    const hi = perLoad[i];
    if (hi.v > lo.v + 0.03)
      warn(
        `Bei ${fmt(hi.L, 0)} kg war die Stange schneller (${fmt(hi.v, 2)} m/s) als bei ${fmt(lo.L, 0)} kg (${fmt(lo.v, 2)} m/s). ` +
          "Prüfe, ob einer der Sätze ein Aufwärmsatz war, und nimm ihn gegebenenfalls aus der Auswertung.",
      );
  }
  if (valid && lowR2(lin!.r2))
    warn(
      `Profilgüte R² = ${fmt(lin!.r2, 2)}: Die Punkte liegen nicht gut auf einer Geraden, die 1RM-Schätzung ist unsicher.`,
    );
  const est = e1rm && e1rm.x > 0 ? e1rm.x : null;
  if (est && maxL! / est < 0.7)
    warn(
      `Der schwerste Satz lag bei rund ${Math.round((maxL! / est) * 100)} % des geschätzten 1RM. ` +
        "Das 1RM ist eine weite Extrapolation; ein schwererer Satz würde die Schätzung deutlich absichern.",
    );
  if (est && e1rm!.se != null && (e1rm!.hi! - e1rm!.lo!) / 2 > est * 0.1)
    info(
      `Das 90-%-Intervall des 1RM ist breit (${fmt(e1rm!.lo, 0)}–${fmt(e1rm!.hi, 0)} kg). ` +
        "Mehr Lasten oder ein schwererer Satz machen die Schätzung genauer.",
    );
  if (valid && mvt == null)
    info(
      "Für diese Übung ist keine Geschwindigkeit bei 1RM hinterlegt, daher gibt es keine 1RM-Schätzung. " +
        "Du kannst einen eigenen Referenzwert eintragen.",
    );
  const metricName = { mv: "Mean Velocity", pv: "Peak Velocity", mpv: "Mean Propulsive Velocity" }[metric];
  if (metric !== "mv" && inc.some((s) => !isNum(metric === "pv" ? s.best.pv : s.best.mpv)))
    warn(
      `Für diese Übung ist ${metricName} eingestellt, in den Daten fehlt sie aber bei manchen Wiederholungen. ` +
        "Dort wurde die Mean Velocity verwendet; das Profil mischt damit zwei Metriken.",
    );
  if (nLoads === 3)
    info(
      "Nur drei Lasten: Die Leistungsparabel geht exakt durch alle Punkte, Pmax ist daher wenig belastbar. " +
        "Vier bis sechs Lasten ergeben ein stabileres Profil.",
    );
  if (quad && quad.c2 >= 0)
    warn(
      "Die Leistung fällt bei den schwersten Lasten noch nicht ab. Pmax liegt vermutlich über der schwersten getesteten Last " +
        "und lässt sich hier nicht bestimmen.",
    );
  if (pmax && !pmax.inRange)
    info(`Pmax liegt außerhalb der getesteten Lasten (bei ${fmt(pmax.load)} kg) und ist extrapoliert.`);
  for (const s of all)
    if (s.fastestDropped)
      info(
        `${fmt(s.load, 0)} kg: Wiederholung ${s.fastest.rep} (${fmt(s.fastest.v, 2)} m/s) nicht gewertet, ` +
          `weil der Weg nur ${fmt(s.fastest.rom)} cm statt typisch ${fmt(s.typicalRom)} cm betrug.`,
      );
  if (model === "robust" && !robust && nLoads >= 2)
    info("Robuste Auswertung braucht mindestens vier Lasten; hier wurde die normale Gerade verwendet.");
  if (weights)
    inc.forEach((s, i) => {
      if (weights[i] < 0.6)
        info(
          `Robuste Auswertung: Der Satz mit ${fmt(s.load, 1)} kg (${fmt(s.best.v, 2)} m/s) liegt weit neben der Geraden ` +
            `und zählt nur zu ${Math.round(weights[i] * 100)} %.`,
        );
    });
  if (exc.length)
    info(`${exc.length === 1 ? "Ein Satz ist" : `${exc.length} Sätze sind`} von dir aus der Auswertung genommen.`);
  if (!bw) info("Im Export steht kein Körpergewicht, daher fehlen die relativen Werte.");

  return { all, inc, exc, lin, model, weights, valid, mvt, metric, e1rm, minL, maxL, bw, quad, pmax, nLoads, flags };
}

/** Erwartete Geschwindigkeit bei einer Last laut Profil. */
export const velocityAt = (p: Profile, load: number) => (p.valid ? p.lin!.a + p.lin!.b * load : null);

export interface LoadRow {
  pct: number;
  load: number;
  v: number | null;
}

/** Trainingslasten 40–100 % 1RM mit erwarteter Geschwindigkeit. */
export function loadTable(p: Profile, roundStep = 0.5, pcts = [40, 50, 60, 70, 80, 90, 100]): LoadRow[] {
  const rm = e1rmValue(p);
  if (!rm) return [];
  return pcts.map((pct) => {
    const load = Math.round((rm * pct) / 100 / roundStep) * roundStep;
    return { pct, load, v: velocityAt(p, load) };
  });
}
