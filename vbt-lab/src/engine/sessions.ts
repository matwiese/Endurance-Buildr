import { median } from "./stats";
import type { SetRecord } from "./types";

export type SessionKind = "test" | "training";

export interface SessionInfo {
  kind: SessionKind;
  /** Kurze Begründung, wird als Tooltip angezeigt */
  reason: string;
}

export const sessionKey = (s: Pick<SetRecord, "athlete" | "exercise" | "date">) => `${s.athlete}|${s.exercise}|${s.date}`;

/**
 * Unterscheidet Profiltests (Stufentest mit mehreren Lasten) von normalem Training.
 *
 * Profiltest, wenn
 *  - die Einheit "test" im Namen trägt (GymAware activityName), oder
 *  - mindestens 3 verschiedene Lasten vorkommen, die leichteste höchstens 80 % der schwersten ist,
 *    und die Sätze im Median höchstens 3 Wiederholungen haben.
 * Sonst Training (z. B. 5×5 auf einer Last, wenige Aufwärmsätze).
 */
export function classifySessions(sets: SetRecord[]): Map<string, SessionInfo> {
  const groups = new Map<string, SetRecord[]>();
  for (const s of sets) {
    const k = sessionKey(s);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k)!.push(s);
  }
  const out = new Map<string, SessionInfo>();
  for (const [k, g] of groups) {
    const loads = [...new Set(g.map((s) => s.load))];
    const minL = Math.min(...loads);
    const maxL = Math.max(...loads);
    const medReps = median(g.map((s) => s.reps.length)) ?? 0;
    if (g.some((s) => /test/i.test(s.activity ?? ""))) {
      out.set(k, { kind: "test", reason: "Einheit ist in GymAware als Test benannt" });
    } else if (loads.length >= 3 && maxL > 0 && minL / maxL <= 0.8 && medReps <= 3) {
      out.set(k, { kind: "test", reason: `${loads.length} Lasten, Sätze mit im Median ${medReps} Wiederholungen` });
    } else {
      const why =
        loads.length < 3
          ? `nur ${loads.length} ${loads.length === 1 ? "Last" : "Lasten"}`
          : minL / maxL > 0.8
            ? "Lasten liegen zu nah beieinander"
            : `Sätze mit im Median ${medReps} Wiederholungen`;
      out.set(k, { kind: "training", reason: why });
    }
  }
  return out;
}
