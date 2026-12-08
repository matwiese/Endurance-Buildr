import { describe, expect, it } from "vitest";
import {
  buildProfile,
  classifySessions,
  dailyEstimate,
  demoSets,
  e1rmChange,
  e1rmCv,
  e1rmValue,
  estimateAccuracy,
  huberFit,
  linFit,
  processSets,
  sessionKey,
  summarizeAccuracy,
  type SetRecord,
} from "../index";

const mvOnly = () => "mv" as const;
let n = 0;
const set = (load: number, mvs: number[], date = "2026-01-10"): SetRecord => ({
  id: `t${n++}`,
  athlete: "A",
  exercise: "Back Squat",
  date,
  time: "10:00",
  load,
  bw: 80,
  reps: mvs.map((mv, i) => ({ rep: i + 1, mv, pv: mv * 1.4, mp: load * 9.81 * mv, pp: load * 20 * mv, rom: 60 })),
  source: "demo",
});
const line = (L: number, v0 = 1.8, rm = 150, mvt = 0.3) => +(v0 + ((mvt - v0) / rm) * L).toFixed(3);

describe("robuste Gerade", () => {
  it("entspricht ohne Ausreißer der normalen Geraden", () => {
    const x = [20, 40, 60, 80, 100];
    const y = x.map((L) => line(L) + (L % 40 ? 0.01 : -0.01));
    const r = huberFit(x, y)!;
    const o = linFit(x, y)!;
    expect(r.b).toBeCloseTo(o.b, 4);
    expect(r.weights.every((w) => w === 1)).toBe(true);
  });
  it("gewichtet einen Ausreißer herunter", () => {
    const x = [20, 40, 60, 80, 100, 120];
    const y = x.map((L) => line(L));
    y[3] -= 0.25; // verpatzter Satz
    const r = huberFit(x, y)!;
    const o = linFit(x, y)!;
    expect(r.weights[3]).toBeLessThan(0.3);
    expect(Math.abs(r.b - (0.3 - 1.8) / 150)).toBeLessThan(Math.abs(o.b - (0.3 - 1.8) / 150));
  });
  it("Profil mit robustem Modell meldet den heruntergewichteten Satz", () => {
    const sets = [20, 40, 60, 80, 100, 120].map((L) => set(L, [line(L) - (L === 80 ? 0.25 : 0)]));
    const p = buildProfile(processSets(sets, 85, mvOnly), { mvt: 0.3, metric: "mv", excluded: {}, model: "robust" });
    expect(p.model).toBe("robust");
    expect(p.flags.some((f) => f.text.includes("Robuste Auswertung") && f.text.includes("80"))).toBe(true);
    expect(Math.abs(e1rmValue(p)! - 150)).toBeLessThan(3);
  });
});

describe("Genauigkeit der Schätzung", () => {
  const protocol = () => [
    set(20, [line(20), line(20) - 0.02, line(20) - 0.03]),
    set(60, [line(60), line(60) - 0.02, line(60) - 0.03]),
    set(100, [line(100), line(100) - 0.02, line(100) - 0.03]),
    set(120, [line(120)]),
    set(140, [line(140)]),
  ];
  it("schätzt aus den Sätzen vor den Einzelwiederholungen und vergleicht mit dem Maximum", () => {
    const ps = processSets(protocol(), 85, mvOnly);
    const a = estimateAccuracy(ps, { mvt: 0.3, metric: "mv", excluded: {} })!;
    expect(a.measured).toBe(140);
    expect(a.vAtMax).toBeCloseTo(line(140), 3);
    expect(a.nLoads).toBe(3);
    expect(a.predicted!).toBeCloseTo(150, 0);
    expect(a.errPct!).toBeCloseTo((150 / 140 - 1) * 100, 0);
  });
  it("ohne Einzelwiederholung keine Auswertung", () => {
    const ps = processSets(protocol().slice(0, 3), 85, mvOnly);
    expect(estimateAccuracy(ps, { mvt: 0.3, metric: "mv", excluded: {} })).toBeNull();
  });
  it("Zusammenfassung", () => {
    const s = summarizeAccuracy([
      { measured: 100, vAtMax: 0.3, predicted: 105, predictedLo: 100, predictedHi: 110, errPct: 5, inInterval: true, nLoads: 3 },
      { measured: 100, vAtMax: 0.32, predicted: 97, predictedLo: 98, predictedHi: 99, errPct: -3, inInterval: false, nLoads: 3 },
    ]);
    expect(s.meanErr).toBe(1);
    expect(s.meanAbsErr).toBe(4);
    expect(s.hitRate).toBe(0.5);
    expect(s.meanVAtMax).toBeCloseTo(0.31, 5);
  });
});

describe("Tagesform und Veränderung", () => {
  it("Tages-1RM aus Aufwärmsätzen mit der Steigung des Tests", () => {
    const base = buildProfile(processSets([20, 60, 100, 120].map((L) => set(L, [line(L) + (L === 60 ? 0.01 : 0)])), 85, mvOnly), {
      mvt: 0.3,
      metric: "mv",
      excluded: {},
    });
    // heute 5 % stärker: Gerade um 7,5 kg nach rechts verschoben (gleiche Steigung)
    const today = processSets([50, 70].map((L) => set(L, [line(L - 7.5)], "2026-02-01")), 85, mvOnly);
    const d = dailyEstimate(base, today, 0.3)!;
    expect(d.diffPct).toBeGreaterThan(3);
    expect(d.diffPct).toBeLessThan(7);
    expect(d.lo!).toBeLessThan(d.e1rm);
    expect(dailyEstimate(base, [], 0.3)).toBeNull();
    expect(dailyEstimate(base, today, null)).toBeNull();
  });
  it("Veränderung jenseits der Messunsicherheit", () => {
    const mk = (rm: number, noise: number) =>
      buildProfile(processSets([20, 50, 80, 110].map((L, i) => set(L, [line(L, 1.8, rm) + (i % 2 ? noise : -noise)])), 85, mvOnly), {
        mvt: 0.3,
        metric: "mv",
        excluded: {},
      });
    expect(e1rmChange(mk(165, 0.005), mk(150, 0.005))!.clear).toBe(true);
    expect(e1rmChange(mk(152, 0.04), mk(150, 0.04))!.clear).toBe(false);
  });
});

describe("Beispieldaten", () => {
  it("enthalten einen Stufentest bis zum Maximum und einen Trainingstag", () => {
    const sets = demoSets();
    const cls = classifySessions(sets);
    const k = (date: string) => sessionKey({ athlete: "Jana Muster", exercise: "Back Squat", date });
    expect(cls.get(k("2026-12-04"))?.kind).toBe("test");
    expect(cls.get(k("2026-12-07"))?.kind).toBe("training");
    const ps = processSets(sets.filter((s) => s.date === "2026-12-04" && s.athlete === "Jana Muster" && s.exercise === "Back Squat"), 85, mvOnly);
    expect(estimateAccuracy(ps, { mvt: 0.3, metric: "mv", excluded: {} })?.measured).toBeGreaterThan(80);
  });
});

describe("e1rmCv", () => {
  const mk = (noise: number) =>
    buildProfile(processSets([20, 50, 80, 110].map((L, i) => set(L, [line(L, 1.8, 150) + (i % 2 ? noise : -noise)])), 85, mvOnly), {
      mvt: 0.3,
      metric: "mv",
      excluded: {},
    });
  it("CV = Standardfehler / 1RM, Korridor = |Steigung| · SE", () => {
    const p = mk(0.01);
    const cv = e1rmCv(p)!;
    expect(cv.kg).toBeCloseTo(p.e1rm!.se!, 9);
    expect(cv.pct).toBeCloseTo((p.e1rm!.se! / e1rmValue(p)!) * 100, 9);
    expect(cv.dv).toBeCloseTo(Math.abs(p.lin!.b) * cv.kg, 9);
  });
  it("Einordnung nach Streuung", () => {
    expect(e1rmCv(mk(0.002))!.level).toBe("good");
    expect(e1rmCv(mk(0.06))!.level).toBe("poor");
    expect(e1rmCv(buildProfile([], { mvt: 0.3, metric: "mv", excluded: {} }))).toBeNull();
  });
});
