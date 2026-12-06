import Papa from "papaparse";
import { isNum } from "./stats";
import type { Rep, SetRecord } from "./types";

/** Zahl aus CSV, akzeptiert auch Dezimalkomma. */
export function parseNum(raw: unknown): number {
  if (raw == null) return NaN;
  let t = String(raw).trim();
  if (t.includes(",") && !t.includes(".")) t = t.replace(",", ".");
  return parseFloat(t);
}

/** Datum in ISO-Form JJJJ-MM-TT; akzeptiert ISO, TT.MM.JJJJ und TT/MM/JJ. */
export function parseDate(raw: unknown): string | null {
  const t = String(raw ?? "").trim();
  let m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
  m = t.match(/^(\d{1,2})[./](\d{1,2})[./](\d{2,4})/);
  if (!m) return null;
  let d = +m[1];
  let mo = +m[2];
  const y = m[3].length === 2 ? "20" + m[3] : m[3];
  // US-Format (MM/TT) erkennen, wenn der zweite Wert kein Monat sein kann
  if (mo > 12 && d <= 12) [d, mo] = [mo, d];
  return `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/** Name hübsch: "MÜLLER" -> "Müller", "Anna-LENA" -> "Anna-Lena" */
const tidyPart = (s: string) =>
  s
    .split("-")
    .map((p) => (p.length > 1 && p === p.toUpperCase() && p !== p.toLowerCase() ? p[0] + p.slice(1).toLowerCase() : p))
    .join("-");
export const personName = (first?: string, last?: string) =>
  `${first ?? ""} ${last ?? ""}`.split(/\s+/).filter(Boolean).map(tidyPart).join(" ");

const REQUIRED = [
  "first name",
  "last name",
  "date",
  "exercise",
  "set id",
  "total weight (kg)",
  "row type",
  "rep number",
  "mean velocity (m/s)",
] as const;

export type CsvResult = { sets: SetRecord[]; warnings: string[] } | { error: string };

/**
 * Liest den GymAware-Export "Rep-Statistik" (CSV).
 * Spaltennamen werden ohne Rücksicht auf Groß-/Kleinschreibung erkannt.
 * Optional: time, body weight (kg), Mean Power (W), Peak Power (W), Peak Velocity (m/s), Lift Distance (m).
 */
export function parseGymAwareCsv(text: string): CsvResult {
  const parsed = Papa.parse<Record<string, string>>(text, { header: true, skipEmptyLines: true });
  const fields = (parsed.meta.fields ?? []).map((f) => f.trim().toLowerCase());
  const missing = REQUIRED.filter((r) => !fields.includes(r));
  if (missing.length)
    return {
      error: `In der Datei fehlen die Spalten ${missing.join(", ")}. Erwartet wird der Rep-Statistik-Export als CSV.`,
    };

  const bySet = new Map<string, SetRecord>();
  let skipped = 0;
  for (const raw of parsed.data) {
    const row: Record<string, string> = {};
    for (const k in raw) row[k.trim().toLowerCase()] = raw[k];
    if (String(row["row type"]).trim() !== "Rep") continue;

    const id = String(row["set id"] ?? "").trim();
    const date = parseDate(row["date"]);
    const mv = parseNum(row["mean velocity (m/s)"]);
    const load = parseNum(row["total weight (kg)"]);
    if (!id || !date || !isNum(mv) || !isNum(load)) {
      skipped++;
      continue;
    }
    const bw = parseNum(row["body weight (kg)"]);
    if (!bySet.has(id)) {
      bySet.set(id, {
        id,
        athlete: personName(row["first name"], row["last name"]),
        exercise: String(row["exercise"]).trim(),
        date,
        time: String(row["time"] ?? "").trim(),
        load,
        bw: bw > 0 ? bw : null,
        reps: [],
        source: "csv",
      });
    }
    const set = bySet.get(id)!;
    const num = (k: string) => {
      const v = parseNum(row[k]);
      return isNum(v) ? v : null;
    };
    const dist = num("lift distance (m)");
    const rep: Rep = {
      rep: parseNum(row["rep number"]) || set.reps.length + 1,
      mv,
      pv: num("peak velocity (m/s)"),
      mp: num("mean power (w)"),
      pp: num("peak power (w)"),
      rom: dist == null ? null : Math.round(dist * 1e3) / 10,
      mpv: num("mean propulsive velocity (m/s)"),
      mf: num("mean force (n)"),
      pf: num("peak force (n)"),
    };
    set.reps.push(rep);
  }
  const sets = [...bySet.values()];
  if (!sets.length) return { error: "Die Datei enthält keine Wiederholungen (Zeilen mit Row Type „Rep“)." };
  const warnings = skipped ? [`${skipped} Zeilen ohne Satz-ID, Datum, Geschwindigkeit oder Last übersprungen.`] : [];
  return { sets, warnings };
}
