/**
 * Kraft-Geschwindigkeits-Profil (F-v) für Hantelübungen.
 *
 * Kraft je Satz: F = m_sys · (g + a). m_sys = Hantellast + Anteil der Körpermasse, der mitbewegt
 * wird (übungsabhängig). Den Faktor (g + a) liefert die Mean Force von GymAware (MF ÷ Hantelmasse);
 * fehlt sie, wird nur mit g gerechnet (mittlere Beschleunigung über die ganze konzentrische Phase ≈ 0).
 * Daraus die Gerade F = F0 − (F0/V0)·v, Pmax = F0·V0/4, Steigung S_FV = −F0/V0.
 */
import { fmt } from "./format";
import { isNum, linFit } from "./stats";
import type { Flag, ProcessedSet } from "./types";

export const G = 9.81;

export interface FvPoint {
  id: string;
  load: number;
  /** Mean Velocity der gewerteten Wiederholung [m/s] */
  v: number;
  /** Systemkraft [N] */
  force: number;
  /** (g + a)/g aus der Mean Force, null wenn nicht vorhanden */
  accFactor: number | null;
}

export interface FvProfile {
  points: FvPoint[];
  f0: number | null;
  v0: number | null;
  pmax: number | null;
  /** Steigung [N·s/m] (negativ) */
  sfv: number | null;
  r2: number | null;
  bw: number | null;
  bodyFactor: number;
  /** Mean Force aus den Daten verwendet */
  usesMeanForce: boolean;
  valid: boolean;
  flags: Flag[];
}

export interface FvOptions {
  excluded: Record<string, boolean>;
  /** Anteil der Körpermasse, der mitbewegt wird (0–1) */
  bodyFactor: number;
}

export function buildFvProfile(sets: ProcessedSet[], o: FvOptions): FvProfile {
  const inc = sets.filter((s) => !o.excluded[s.id] && s.load > 0);
  const bw = sets.find((s) => s.bw)?.bw ?? null;
  const flags: Flag[] = [];
  const body = o.bodyFactor > 0 && bw ? o.bodyFactor * bw : 0;
  let implausible = 0;
  const points: FvPoint[] = inc.map((s) => {
    const r = s.best;
    let accFactor: number | null = null;
    if (isNum(r.mf) && r.mf > 0) {
      const f = r.mf / (s.load * G);
      // Werte außerhalb dieses Bereichs passen nicht zu einer Kraft auf die Hantel allein
      if (f >= 0.7 && f <= 2) accFactor = f;
      else implausible++;
    }
    return { id: s.id, load: s.load, v: r.mv, force: (s.load + body) * G * (accFactor ?? 1), accFactor };
  });
  const usesMeanForce = points.some((p) => p.accFactor != null);
  const fit = linFit(
    points.map((p) => p.v),
    points.map((p) => p.force),
  );
  const valid = !!fit && fit.b < 0 && fit.a > 0;
  const f0 = valid ? fit!.a : null;
  const v0 = valid ? -fit!.a / fit!.b : null;

  if (new Set(points.map((p) => p.load)).size < 3)
    flags.push({ level: "warn", text: "Für ein Kraft-Geschwindigkeits-Profil braucht es mindestens drei Lasten." });
  else if (!valid) flags.push({ level: "warn", text: "Die Kraft sinkt mit steigender Geschwindigkeit nicht; kein F-v-Profil bestimmbar." });
  if (!usesMeanForce)
    flags.push({
      level: "info",
      text: "In den Daten fehlt die Mean Force. Gerechnet wird mit Masse · g; das F-v-Profil entspricht dann dem Last-Geschwindigkeits-Profil in Newton.",
    });
  if (implausible)
    flags.push({
      level: "warn",
      text: `Bei ${implausible} ${implausible === 1 ? "Satz passt" : "Sätzen passt"} die Mean Force nicht zur Hantellast (eventuell mit Körpergewicht gerechnet); dort wurde nur mit g gerechnet.`,
    });
  if (o.bodyFactor > 0 && !bw)
    flags.push({ level: "warn", text: "Kein Körpergewicht in den Daten: Die Körpermasse fehlt in der Kraft, F0 ist zu niedrig." });
  if (o.bodyFactor > 0 && bw)
    flags.push({ level: "info", text: `Kraft inklusive ${fmt(o.bodyFactor * 100, 0)} % der Körpermasse (${fmt(body)} kg).` });

  return {
    points,
    f0,
    v0,
    pmax: f0 != null && v0 != null ? (f0 * v0) / 4 : null,
    sfv: valid ? fit!.b : null,
    r2: fit?.r2 ?? null,
    bw,
    bodyFactor: o.bodyFactor,
    usesMeanForce,
    valid,
    flags,
  };
}
