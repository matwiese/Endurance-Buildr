import { personName } from "./csv";
import { isNum } from "./stats";
import type { Rep, SetRecord } from "./types";

/**
 * Zuordnung der GymAware-Cloud-API auf das interne Datenmodell.
 *
 * Geprüft mit echten Daten (Dez. 2026): /athletes, /summaries und /reps liefern
 * newline-getrenntes JSON; /reps enthält pro Satz u. a. reference, recorded (Unix-Sekunden),
 * athleteReference, athleteName, athleteWeight, exerciseName, barWeight, activityName, deleted
 * und die Liste reps. Die Feldnamen innerhalb einer Wiederholung werden tolerant gelesen.
 */

export interface GaAthlete {
  reference?: number | string;
  athleteReference?: string;
  firstName?: string;
  lastName?: string;
  displayName?: string;
  deleted?: boolean;
}

export type GaRecord = Record<string, unknown>;

const num = (o: GaRecord, ...keys: string[]): number | null => {
  for (const k of keys) {
    const v = o[k];
    const n = typeof v === "string" ? parseFloat(v) : v;
    if (isNum(n)) return n;
  }
  return null;
};

/** Datum und Uhrzeit in der lokalen Zeitzone des Browsers (wie im CSV-Export). */
export function localDateTime(unixSeconds: number): { date: string; time: string } {
  const d = new Date(unixSeconds * 1000);
  const p = (n: number) => String(n).padStart(2, "0");
  return {
    date: `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`,
    time: `${p(d.getHours())}:${p(d.getMinutes())}`,
  };
}

export function mapRep(r: GaRecord, index: number): Rep | null {
  const mv = num(r, "meanVelocity", "mean_velocity", "meanVel", "mv");
  if (mv == null) return null;
  // Weg: explizites Distanzfeld, sonst der größere Wert aus Absenkung (dip) und Hubhöhe (height)
  const explicit = num(r, "liftDistance", "distance", "rangeOfMotion", "rom", "displacement");
  const dip = num(r, "dip");
  const height = num(r, "height");
  const distM = explicit ?? (dip != null || height != null ? Math.max(dip ?? 0, height ?? 0) : null);
  return {
    rep: num(r, "repNumber", "number", "rep", "index") ?? index + 1,
    mv,
    pv: num(r, "peakVelocity", "peak_velocity", "peakVel", "pv"),
    mp: num(r, "meanPower", "mean_power", "mp"),
    pp: num(r, "peakPower", "peak_power", "pp"),
    rom: distM != null && distM > 0 ? Math.round(distM * 1000) / 10 : null,
  };
}

export interface MapResult {
  sets: SetRecord[];
  skipped: { deleted: number; noReps: number; noLoad: number; filtered: number };
}

/**
 * Wandelt /reps-Datensätze in Sätze um.
 * @param activityFilter nur Einheiten, deren activityName diesen Text enthält (leer = alle)
 */
export function mapGymAwareSets(records: GaRecord[], athletes: GaAthlete[], activityFilter = ""): MapResult {
  const byRef = new Map<string, GaAthlete>();
  for (const a of athletes) {
    if (a.athleteReference) byRef.set(String(a.athleteReference), a);
    if (a.reference != null) byRef.set(String(a.reference), a);
  }
  const skipped = { deleted: 0, noReps: 0, noLoad: 0, filtered: 0 };
  const filter = activityFilter.trim().toLowerCase();
  const sets: SetRecord[] = [];
  const seen = new Set<string>();

  for (const rec of records) {
    if (rec.deleted === true) {
      skipped.deleted++;
      continue;
    }
    const activity = String(rec.activityName ?? "");
    if (filter && !activity.toLowerCase().includes(filter)) {
      skipped.filtered++;
      continue;
    }
    const id = String(rec.reference ?? "");
    if (!id || seen.has(id)) continue;
    const load = num(rec, "barWeight", "totalWeight", "weight", "load");
    const recorded = num(rec, "recorded", "timestamp", "start");
    if (load == null || recorded == null) {
      skipped.noLoad++;
      continue;
    }
    const rawReps = Array.isArray(rec.reps) ? (rec.reps as GaRecord[]) : [];
    const reps = rawReps.map(mapRep).filter((r): r is Rep => !!r);
    if (!reps.length) {
      skipped.noReps++;
      continue;
    }
    const a = byRef.get(String(rec.athleteReference ?? ""));
    const name = a?.firstName || a?.lastName ? personName(a.firstName, a.lastName) : String(rec.athleteName ?? "Unbekannt").trim();
    const bw = num(rec, "athleteWeight", "bodyWeight", "bodyMass");
    const { date, time } = localDateTime(recorded);
    seen.add(id);
    sets.push({
      id: `ga-${id}`,
      athlete: name,
      exercise: String(rec.exerciseName ?? "Unbekannte Übung").trim(),
      date,
      time,
      load,
      bw: bw != null && bw > 0 ? bw : null,
      reps,
      source: "api",
      activity: activity || undefined,
    });
  }
  return { sets, skipped };
}

/**
 * Schlüssel, um denselben Satz aus CSV und API zu erkennen
 * (die Satz-IDs unterscheiden sich zwischen Export und API).
 */
export const setFingerprint = (s: Pick<SetRecord, "athlete" | "exercise" | "date" | "time" | "load">) =>
  `${s.athlete.toLowerCase()}|${s.exercise.toLowerCase()}|${s.date}|${s.time}|${Math.round(s.load * 10)}`;
