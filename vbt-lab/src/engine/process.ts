import { median, isNum } from "./stats";
import type { ProcessedSet, Rep, ScoredRep, SetRecord, VelocityMetric } from "./types";

/** Geschwindigkeit in der gewählten Metrik; fehlt sie, wird die Mean Velocity verwendet. */
export const repVelocity = (r: Rep, metric: VelocityMetric) =>
  metric === "pv" && isNum(r.pv) ? r.pv : metric === "mpv" && isNum(r.mpv) ? r.mpv : r.mv;

const fastestOf = (reps: ScoredRep[]) => reps.reduce<ScoredRep | null>((b, r) => (!b || r.v > b.v ? r : b), null);

/**
 * Bewertet die Wiederholungen jedes Satzes:
 * - typischer Weg = Median aller Wiederholungen der Person in der Übung
 * - eine Wiederholung zählt, wenn ihr Weg ≥ romPct % des typischen Wegs ist
 * - pro Satz zählt die schnellste gültige Wiederholung
 */
export function processSets(
  sets: SetRecord[],
  romPct: number,
  metricFor: (exercise: string) => VelocityMetric,
): ProcessedSet[] {
  const roms = new Map<string, number[]>();
  for (const s of sets) {
    const k = `${s.athlete}|${s.exercise}`;
    if (!roms.has(k)) roms.set(k, []);
    for (const r of s.reps) if (isNum(r.rom)) roms.get(k)!.push(r.rom);
  }
  const typical = new Map([...roms].map(([k, v]) => [k, median(v)]));

  return sets
    .filter((s) => s.reps.length > 0)
    .map((s) => {
      const metric = metricFor(s.exercise);
      const typ = typical.get(`${s.athlete}|${s.exercise}`) ?? null;
      const reps: ScoredRep[] = s.reps.map((r) => ({
        ...r,
        v: repVelocity(r, metric),
        valid: !(isNum(typ) && isNum(r.rom)) || r.rom >= (typ * romPct) / 100,
      }));
      const fastest = fastestOf(reps)!;
      const best = fastestOf(reps.filter((r) => r.valid)) ?? fastest;
      return { ...s, reps, typicalRom: typ, best, fastest, fastestDropped: fastest !== best };
    });
}
