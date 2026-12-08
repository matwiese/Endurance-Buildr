import { fmt } from "./format";
import { median } from "./stats";
import type { Flag, ProcessedSet, SetRecord } from "./types";

export type SessionKind = "test" | "training";

export interface SessionInfo {
  kind: SessionKind;
  /** Kurze Begründung, wird als Tooltip/Hinweis angezeigt */
  reason: string;
}

export const sessionKey = (s: Pick<SetRecord, "athlete" | "exercise" | "date">) => `${s.athlete}|${s.exercise}|${s.date}`;

/**
 * Unterscheidet Profiltests (Stufentest) von normalem Training.
 *
 * Profiltest, wenn die Einheit "test" im Namen trägt (GymAware activityName), oder wenn alles zutrifft:
 *  - mindestens 3 verschiedene Lasten, die leichteste höchstens 80 % der schwersten
 *  - Sätze im Median mit höchstens 3 Wiederholungen
 *  - jede Last höchstens zweimal (Training wiederholt die Arbeitslast, z. B. 5×3)
 *  - die Last steigt über die Zeit (höchstens ein Rückschritt, z. B. ein wiederholter Versuch)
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
    const ordered = [...g].sort((a, b) => a.time.localeCompare(b.time));
    const loads = [...new Set(g.map((s) => s.load))];
    const minL = Math.min(...loads);
    const maxL = Math.max(...loads);
    const medReps = median(g.map((s) => s.reps.length)) ?? 0;
    const perLoad = new Map<number, number>();
    for (const s of g) perLoad.set(s.load, (perLoad.get(s.load) ?? 0) + 1);
    const maxRepeats = Math.max(...perLoad.values());
    let drops = 0;
    for (let i = 1; i < ordered.length; i++) if (ordered[i].load < ordered[i - 1].load) drops++;

    if (g.some((s) => /test/i.test(s.activity ?? ""))) {
      out.set(k, { kind: "test", reason: "Einheit ist in GymAware als Test benannt" });
      continue;
    }
    const why =
      loads.length < 3
        ? `nur ${loads.length} ${loads.length === 1 ? "Last" : "Lasten"}`
        : minL / maxL > 0.8
          ? "Lasten liegen zu nah beieinander"
          : medReps > 3
            ? `Sätze mit im Median ${medReps} Wiederholungen`
            : maxRepeats > 2
              ? `${fmt(maxRepeats === perLoad.get(maxL) ? maxL : [...perLoad].find(([, n]) => n === maxRepeats)![0], 0)} kg wurde ${maxRepeats}-mal gehoben`
              : drops > 1
                ? "die Last steigt nicht durchgehend"
                : null;
    out.set(
      k,
      why
        ? { kind: "training", reason: why }
        : { kind: "test", reason: `${loads.length} Lasten von ${fmt(minL, 0)} bis ${fmt(maxL, 0)} kg, kurze Sätze` },
    );
  }
  return out;
}

/** Ablauf eures Stufentests */
export interface TestProtocol {
  /** Geschwindigkeit des ersten Reps, ab der nur noch Einzelwiederholungen folgen [m/s] */
  switchV: number;
  /** Wiederholungen oberhalb der Schwelle */
  repsHigh: number;
  /** Wiederholungen unterhalb der Schwelle */
  repsLow: number;
}

export const DEFAULT_PROTOCOL: TestProtocol = { switchV: 0.6, repsHigh: 3, repsLow: 1 };

/**
 * Prüft einen Stufentest gegen das Protokoll (Mean Velocity des ersten Reps):
 * oberhalb der Schwelle repsHigh Wiederholungen, darunter repsLow.
 * Liefert Hinweise, keine Warnungen: Abweichungen verfälschen das Profil nicht,
 * machen Tests aber schlechter vergleichbar.
 */
export function protocolFlags(sets: ProcessedSet[], p: TestProtocol): Flag[] {
  const ordered = [...sets].sort((a, b) => a.time.localeCompare(b.time) || a.load - b.load);
  const flags: Flag[] = [];
  let crossed = false;
  for (const s of ordered) {
    const first = s.reps.reduce((a, r) => (r.rep < a.rep ? r : a), s.reps[0]);
    const n = s.reps.length;
    if (first.mv < p.switchV) {
      if (crossed && n > p.repsLow)
        flags.push({
          level: "info",
          text: `Protokoll: Bei ${fmt(s.load, 0)} kg lag schon der vorige Satz unter ${fmt(p.switchV, 2)} m/s, trotzdem ${n} statt ${p.repsLow} Wiederholung${p.repsLow === 1 ? "" : "en"}.`,
        });
      crossed = true;
    } else if (n !== p.repsHigh && !crossed) {
      flags.push({
        level: "info",
        text: `Protokoll: Bei ${fmt(s.load, 0)} kg war der erste Rep mit ${fmt(first.mv, 2)} m/s noch über ${fmt(p.switchV, 2)} m/s, es wurden aber ${n} statt ${p.repsHigh} Wiederholungen gemacht.`,
      });
    }
  }
  return flags;
}

/** Schwerster gewerteter Satz eines Tests (bei Tests bis zum Maximum = gemessenes 1RM). */
export function heaviestLift(sets: ProcessedSet[]): { load: number; v: number; single: boolean } | null {
  if (!sets.length) return null;
  const top = sets.reduce((a, s) => (s.load > a.load || (s.load === a.load && s.best.v > a.best.v) ? s : a));
  return { load: top.load, v: top.best.v, single: top.reps.length === 1 };
}
