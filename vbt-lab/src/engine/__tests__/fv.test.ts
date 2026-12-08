import { describe, expect, it } from "vitest";
import { buildFvProfile, G, processSets, type SetRecord } from "../index";

let n = 0;
const set = (load: number, mv: number, mf: number | null, bw: number | null = 80): SetRecord => ({
  id: `f${n++}`,
  athlete: "A",
  exercise: "Back Squat",
  date: "2026-01-10",
  time: "10:00",
  load,
  bw,
  reps: [{ rep: 1, mv, pv: mv * 1.4, mp: null, pp: null, rom: 60, mf }],
  source: "demo",
});
const ps = (sets: SetRecord[]) => processSets(sets, 85, () => "mv");

describe("Kraft-Geschwindigkeits-Profil", () => {
  it("rechnet F0, V0, Pmax aus einer exakten Geraden", () => {
    // Systemkraft F = 3000 − 1500·v; ohne Körpermasse, Faktor (g+a)/g aus der Mean Force
    const sets = [0.4, 0.7, 1.0, 1.3].map((v) => {
      const f = 3000 - 1500 * v;
      return set(f / (G * 1.1), v, f); // Hantel mit 10 % Beschleunigungsanteil
    });
    const fv = buildFvProfile(ps(sets), { excluded: {}, bodyFactor: 0 });
    expect(fv.valid).toBe(true);
    expect(fv.usesMeanForce).toBe(true);
    expect(fv.f0!).toBeCloseTo(3000, 6);
    expect(fv.v0!).toBeCloseTo(2, 6);
    expect(fv.pmax!).toBeCloseTo(1500, 6);
    expect(fv.sfv!).toBeCloseTo(-1500, 6);
  });
  it("ohne Mean Force: Masse · g, plus Körpermassen-Anteil", () => {
    const sets = [20, 60, 100].map((L, i) => set(L, 1.5 - i * 0.5, null));
    const fv = buildFvProfile(ps(sets), { excluded: {}, bodyFactor: 0.5 });
    expect(fv.usesMeanForce).toBe(false);
    expect(fv.points[0].force).toBeCloseTo((20 + 40) * G, 6);
    expect(fv.flags.some((f) => f.text.includes("Mean Force"))).toBe(true);
  });
  it("unplausible Mean Force wird ignoriert und gemeldet", () => {
    const sets = [set(20, 1.5, 20 * G * 5), set(60, 1.0, 60 * G * 1.1), set(100, 0.5, 100 * G * 1.05)];
    const fv = buildFvProfile(ps(sets), { excluded: {}, bodyFactor: 0 });
    expect(fv.points[0].accFactor).toBeNull();
    expect(fv.flags.some((f) => f.level === "warn" && f.text.includes("passt"))).toBe(true);
  });
  it("fehlendes Körpergewicht wird gemeldet", () => {
    const sets = [20, 60, 100].map((L, i) => set(L, 1.5 - i * 0.5, null, null));
    const fv = buildFvProfile(ps(sets), { excluded: {}, bodyFactor: 0.85 });
    expect(fv.flags.some((f) => f.text.includes("Kein Körpergewicht"))).toBe(true);
  });
});
