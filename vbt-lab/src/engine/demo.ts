import type { SetRecord } from "./types";

/** Deterministischer Zufallsgenerator (mulberry32), damit die Beispieldaten immer gleich sind. */
function rng(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface DemoAthlete {
  name: string;
  bw: number;
  /** 1RM je Übung [kg] */
  rm: Record<string, number>;
}

const ATHLETES: DemoAthlete[] = [
  { name: "Alex Beispiel", bw: 82, rm: { "Bench Press": 100, "Bench Pull": 95, "Back Squat": 140, "Trap Bar Deadlift": 180, "Power Clean": 95 } },
  { name: "Jana Muster", bw: 64, rm: { "Bench Press": 55, "Bench Pull": 60, "Back Squat": 95, "Trap Bar Deadlift": 120, "Power Clean": 62 } },
  { name: "Kim Probe", bw: 91, rm: { "Bench Press": 120, "Bench Pull": 105, "Back Squat": 165, "Trap Bar Deadlift": 210, "Power Clean": 110 } },
  { name: "Lou Test", bw: 70, rm: { "Bench Press": 72, "Bench Pull": 78, "Back Squat": 120, "Trap Bar Deadlift": 150, "Power Clean": 80 } },
];

/** Geschwindigkeit bei 1RM (MV) und ohne Last (V0) für die Beispielprofile */
const SHAPE: Record<string, { mvt: number; v0: number; pct: number[] }> = {
  "Bench Press": { mvt: 0.2, v0: 1.75, pct: [30, 45, 60, 70, 80, 88] },
  "Bench Pull": { mvt: 0.48, v0: 1.85, pct: [30, 45, 60, 70, 80] },
  "Back Squat": { mvt: 0.3, v0: 1.85, pct: [30, 45, 60, 70, 80, 88] },
  "Trap Bar Deadlift": { mvt: 0.2, v0: 1.6, pct: [40, 55, 70, 80, 88] },
  "Power Clean": { mvt: 1.3, v0: 2.6, pct: [40, 55, 70, 80, 88] },
};

/** Weg pro Übung [m] */
const ROM: Record<string, number> = {
  "Bench Press": 0.42,
  "Bench Pull": 0.38,
  "Back Squat": 0.62,
  "Trap Bar Deadlift": 0.52,
  "Power Clean": 1.05,
};

/** Erzeugt fiktive Testtermine und einen Trainingstag für vier Personen. */
export function demoSets(): SetRecord[] {
  const rand = rng(20260911);
  const noise = (sd: number) => (rand() + rand() + rand() - 1.5) * sd * 1.2;
  const sets: SetRecord[] = [];
  let id = 900000;
  const dates: [string, number][] = [
    ["2026-09-11", 1],
    ["2026-11-20", 1.04],
  ];
  for (const [date, gain] of dates) {
    for (const a of ATHLETES) {
      let minute = 6 * 60;
      for (const [ex, shape] of Object.entries(SHAPE)) {
        const rm = a.rm[ex] * gain;
        const slope = (shape.mvt - shape.v0) / rm;
        for (const pct of shape.pct) {
          const load = Math.round((rm * pct) / 100 / 2.5) * 2.5;
          const nReps = pct < 60 ? 3 : 2;
          const vTrue = shape.v0 + slope * load;
          const reps = Array.from({ length: nReps }, (_, i) => {
            // Beim Power Clean beschreibt das Profil die Peak Velocity, sonst die Mean Velocity
            const vObs = Math.max(0.08, vTrue + noise(0.035) - i * 0.01);
            const olympic = ex === "Power Clean";
            const mv = olympic ? vObs * 0.55 : vObs;
            const pv = olympic ? vObs : vObs * 1.45 + noise(0.03);
            const romM = ROM[ex] * (1 + noise(0.02));
            return {
              rep: i + 1,
              mv: Math.round(mv * 100) / 100,
              pv: Math.round(pv * 100) / 100,
              mp: Math.round(load * 9.81 * mv * 100) / 100,
              pp: Math.round(load * 9.81 * pv * 1.6 * 100) / 100,
              rom: Math.round(romM * 1000) / 10,
            };
          });
          minute += 3;
          sets.push({
            id: String(id++),
            athlete: a.name,
            exercise: ex,
            date,
            time: `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`,
            load,
            bw: a.bw,
            reps,
            source: "demo",
          });
        }
      }
    }
  }
  sets.push(...protocolDemo(id));
  return sets;
}

/**
 * Dritter Termin nach dem Stufentest-Protokoll (ab 20 kg, 3 Wdh. bis die erste Wiederholung
 * unter 0,6 m/s fällt, danach Einzelwiederholungen bis zum Maximum) und ein Trainingstag mit
 * Aufwärmsätzen, bei dem die Tagesform je Person etwas anders ist.
 */
function protocolDemo(startId: number): SetRecord[] {
  const rand = rng(20261204);
  const noise = (sd: number) => (rand() + rand() + rand() - 1.5) * sd * 1.2;
  const out: SetRecord[] = [];
  let id = startId;
  const form = [1.03, 0.95, 1.0, 1.06];
  const make = (a: DemoAthlete, ex: string, date: string, minute: number, load: number, nReps: number, rmToday: number) => {
    const shape = SHAPE[ex];
    const vTrue = shape.v0 + ((shape.mvt - shape.v0) / rmToday) * load;
    const reps = Array.from({ length: nReps }, (_, i) => {
      const mv = Math.max(0.1, vTrue + noise(0.03) - i * 0.015);
      return {
        rep: i + 1,
        mv: Math.round(mv * 100) / 100,
        pv: Math.round((mv * 1.45 + noise(0.03)) * 100) / 100,
        mp: Math.round(load * 9.81 * mv * 100) / 100,
        pp: Math.round(load * 9.81 * mv * 1.45 * 1.6 * 100) / 100,
        rom: Math.round(ROM[ex] * (1 + noise(0.02)) * 1000) / 10,
        // Mean Force auf die Hantel: bei schnellen Wiederholungen etwas über m·g
        mf: Math.round(load * 9.81 * (1 + 0.12 * mv + noise(0.01))),
      };
    });
    out.push({
      id: String(id++),
      athlete: a.name,
      exercise: ex,
      date,
      time: `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`,
      load,
      bw: a.bw,
      reps,
      source: "demo",
    });
  };
  ATHLETES.forEach((a, ai) => {
    let minute = 7 * 60;
    for (const ex of ["Back Squat", "Bench Press"]) {
      const rm = a.rm[ex] * 1.06;
      const shape = SHAPE[ex];
      const v = (L: number) => shape.v0 + ((shape.mvt - shape.v0) / rm) * L;
      const step = rm > 100 ? 20 : 10;
      let load = 20;
      let singles = false;
      // Stufentest: solange die erwartete Geschwindigkeit über der Geschwindigkeit bei 1RM liegt
      while (v(load) > shape.mvt + 0.02) {
        make(a, ex, "2026-12-04", (minute += 3), load, singles ? 1 : 3, rm);
        if (v(load) < 0.6 || v(load + step) <= shape.mvt + 0.02) singles = true;
        load += singles ? (rm > 100 ? 5 : 2.5) : step;
      }
      // Trainingstag: Aufwärmen (50 % × 5, 60 % × 3, 70 % × 2), dann 3 × 5 mit 75 %
      for (const [pct, n] of [[50, 5], [60, 3], [70, 2], [75, 5], [75, 5], [75, 5]]) {
        const L = Math.round((rm * pct) / 100 / 2.5) * 2.5;
        make(a, ex, "2026-12-07", (minute += 3), L, n, rm * form[ai]);
      }
    }
  });
  return out;
}
