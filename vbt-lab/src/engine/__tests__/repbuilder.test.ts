import { describe, expect, it } from "vitest";
import {
  adjustedPerc,
  blockPercents,
  maxPerc,
  maxReps,
  prescribe,
  progressionAdjustment,
  repsToVelocityLoss,
  percForRepsRir,
} from "../index";

describe("Reps-Max-Modelle (STMr)", () => {
  it("Referenzwerte", () => {
    expect(maxPerc(5, "mod_epley")).toBeCloseTo(0.876, 3); // STMr README
    expect(adjustedPerc(5, "di", -0.1)).toBeCloseTo(0.757, 3); // STMr: adj_perc_1RM_DI(5, -0.1)
    expect(maxPerc(1, "mod_epley")).toBe(1);
    expect(maxPerc(1, "linear")).toBe(1);
    expect(maxPerc(10, "epley")).toBeCloseTo(1 / 1.333, 4);
  });
  it("maxReps ist die Umkehrung", () => {
    for (const m of ["epley", "mod_epley", "linear"] as const)
      for (const r of [1, 3, 5, 8, 12]) expect(maxReps(maxPerc(r, m), m)).toBeCloseTo(r, 6);
  });
  it("Anpassungsmethoden", () => {
    expect(adjustedPerc(5, "rir", 2)).toBeCloseTo(maxPerc(7), 10);
    expect(adjustedPerc(5, "rel_int", 0.9)).toBeCloseTo(0.9 * maxPerc(5), 10);
    expect(adjustedPerc(5, "perc_mr", 0.5)).toBeCloseTo(maxPerc(10), 10);
    expect(adjustedPerc(3, "rir", 1, 2)).toBeCloseTo(maxPerc(8), 10); // ballistisch: mfactor 2
  });
  it("Progressionstabellen mit STMr-Standardwerten", () => {
    expect(progressionAdjustment("rir", -3, "normal")).toBe(4);
    expect(progressionAdjustment("rir", 0, "intensive")).toBe(0);
    expect(progressionAdjustment("rir", -1, "extensive")).toBe(3);
    expect(progressionAdjustment("di", -3, "normal")).toBeCloseTo(-0.1, 10);
    expect(progressionAdjustment("di", 0, "intensive")).toBeCloseTo(0, 10);
    expect(progressionAdjustment("rel_int", -3, "normal")).toBeCloseTo(0.775, 10);
    expect(progressionAdjustment("rel_int", 0, "intensive")).toBeCloseTo(1, 10);
    expect(progressionAdjustment("perc_mr", 0, "normal")).toBeCloseTo(0.8, 10);
    expect(progressionAdjustment("perc_mr", -3, "normal")).toBeCloseTo(0.5, 10);
    const b = blockPercents(
      [-3, -2, -1, 0].map((step) => ({ reps: 5, sets: 3, step })),
      { method: "rir", volume: "normal", type: "grinding", model: "epley" },
    );
    expect(b.map((x) => x.adj)).toEqual([4, 3, 2, 1]);
    expect(b[0].perc).toBeLessThan(b[3].perc);
  });
});

describe("Verschreibung mit Geschwindigkeit", () => {
  const line = { a: 1.8, b: -0.01 }; // 1RM 150 kg bei 0,30 m/s
  it("Last, RIR und Geschwindigkeiten", () => {
    const p = prescribe(5, percForRepsRir(5, 2, "mod_epley"), { e1rm: 150, line, model: "mod_epley", roundStep: 2.5 });
    expect(p.load % 2.5).toBe(0);
    expect(p.rir).toBeGreaterThan(1.5);
    expect(p.rir).toBeLessThan(2.6);
    expect(p.vFirst!).toBeCloseTo(1.8 - 0.01 * p.load, 6);
    expect(p.vLast!).toBeLessThan(p.vFirst!);
    expect(p.velocityLoss!).toBeGreaterThan(0.1);
    expect(p.rpe).toBeCloseTo(10 - p.rir, 10);
  });
  it("bis zum Versagen: letzte Wiederholung bei der Geschwindigkeit bei 1RM", () => {
    const p = prescribe(3, maxPerc(3, "mod_epley"), { e1rm: 150, line, model: "mod_epley", roundStep: 0.001 });
    expect(p.rir).toBeCloseTo(0, 2);
    expect(p.vLast!).toBeCloseTo(0.3, 2);
  });
  it("mehr Velocity-Loss erlaubt mehr Wiederholungen", () => {
    const r10 = repsToVelocityLoss(0.7, 0.1, line, 150, "mod_epley");
    const r30 = repsToVelocityLoss(0.7, 0.3, line, 150, "mod_epley");
    expect(r30).toBeGreaterThan(r10);
  });
});
