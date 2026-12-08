import { describe, expect, it } from "vitest";
import {
  buildProfile,
  demoSets,
  e1rmValue,
  inverseEstimate,
  linFit,
  loadTable,
  parseDate,
  parseGymAwareCsv,
  processSets,
  quadFit,
  resolveExercise,
  exerciseSettings,
  type SetRecord,
} from "../index";

const mvOnly = () => "mv" as const;

function set(id: string, load: number, mvs: number[], extra: Partial<SetRecord> = {}): SetRecord {
  return {
    id,
    athlete: "Test Person",
    exercise: "Bench Press",
    date: "2026-01-01",
    time: `06:${id.padStart(2, "0")}`,
    load,
    bw: 80,
    reps: mvs.map((mv, i) => ({ rep: i + 1, mv, pv: null, mp: load * 9.81 * mv, pp: null, rom: 40 })),
    source: "csv",
    ...extra,
  };
}

describe("Statistik", () => {
  it("lineare Regression trifft eine exakte Gerade", () => {
    const f = linFit([20, 40, 60, 80], [1.3, 1.0, 0.7, 0.4])!;
    expect(f.a).toBeCloseTo(1.6, 10);
    expect(f.b).toBeCloseTo(-0.015, 10);
    expect(f.r2).toBeCloseTo(1, 10);
    expect(f.s).toBeCloseTo(0, 10);
  });

  it("quadratische Regression trifft eine exakte Parabel", () => {
    const x = [10, 20, 30, 40, 50];
    const q = quadFit(x, x.map((v) => 5 + 30 * v - 0.4 * v * v))!;
    expect(q.c0).toBeCloseTo(5, 6);
    expect(q.c1).toBeCloseTo(30, 6);
    expect(q.c2).toBeCloseTo(-0.4, 8);
  });

  it("Intervall des 1RM ist symmetrisch und schließt den Schätzwert ein", () => {
    const f = linFit([20, 40, 60, 80], [1.32, 0.98, 0.71, 0.39])!;
    const e = inverseEstimate(f, 0.25)!;
    expect(e.lo!).toBeLessThan(e.x);
    expect(e.hi!).toBeGreaterThan(e.x);
    expect(e.x - e.lo!).toBeCloseTo(e.hi! - e.x, 10);
  });
});

describe("Profil (Methodik wie VBT-Profil)", () => {
  it("schätzt das 1RM als Schnittpunkt der Geraden mit der MVT", () => {
    const sets = [set("1", 20, [1.3]), set("2", 40, [1.0]), set("3", 60, [0.7]), set("4", 80, [0.4])];
    const p = buildProfile(processSets(sets, 85, mvOnly), { mvt: 0.25, metric: "mv", excluded: {} });
    // v = 1,6 − 0,015·L  ->  0,25 = 1,6 − 0,015·L  ->  L = 90
    expect(e1rmValue(p)).toBeCloseTo(90, 8);
    expect(p.nLoads).toBe(4);
    expect(loadTable(p).map((r) => r.load)).toEqual([36, 45, 54, 63, 72, 81, 90]);
  });

  it("wählt die Metrik MPV und fällt ohne MPV auf MV zurück", () => {
    const s = set("1", 40, [1.0]);
    s.reps[0].mpv = 1.1;
    const [p] = processSets([s, set("2", 60, [0.7])], 85, () => "mpv");
    expect(p.best.v).toBe(1.1);
    const [, q] = processSets([s, set("2", 60, [0.7])], 85, () => "mpv");
    expect(q.best.v).toBe(0.7);
  });

  it("wertet die schnellste Rep mit ausreichendem Weg", () => {
    const s = set("1", 40, [1.0, 1.1]);
    s.reps[1].rom = 25; // deutlich zu kurz
    const [p] = processSets([s, set("2", 60, [0.7])], 85, mvOnly);
    expect(p.best.mv).toBe(1.0);
    expect(p.fastestDropped).toBe(true);
  });

  it("ausgeschlossene Sätze fließen nicht ein", () => {
    const sets = [set("1", 20, [1.3]), set("2", 40, [1.0]), set("3", 60, [0.7]), set("4", 30, [0.5])];
    const p = buildProfile(processSets(sets, 85, mvOnly), { mvt: 0.25, metric: "mv", excluded: { "4": true } });
    expect(p.inc).toHaveLength(3);
    expect(p.lin!.r2).toBeCloseTo(1, 10);
    expect(p.flags.some((f) => f.text.includes("aus der Auswertung genommen"))).toBe(true);
  });

  it("warnt bei steigender Geschwindigkeit (Aufwärmsatz)", () => {
    const sets = [set("1", 20, [1.0]), set("2", 40, [1.1]), set("3", 60, [0.6])];
    const p = buildProfile(processSets(sets, 85, mvOnly), { mvt: 0.25, metric: "mv", excluded: {} });
    expect(p.flags.some((f) => f.level === "warn" && f.text.includes("Aufwärmsatz"))).toBe(true);
  });

  it("findet Pmax am Scheitel der Leistungsparabel", () => {
    const sets = [20, 40, 60, 80, 100].map((L, i) => {
      const s = set(String(i + 1), L, [1.6 - 0.012 * L]);
      s.reps[0].mp = 50 * L - 0.25 * L * L; // Scheitel bei 100 kg? -> -50/(2·-0.25) = 100
      return s;
    });
    const p = buildProfile(processSets(sets, 85, mvOnly), { mvt: 0.25, metric: "mv", excluded: {} });
    expect(p.pmax!.load).toBeCloseTo(100, 6);
    expect(p.pmax!.power).toBeCloseTo(2500, 4);
  });

  it("ohne MVT gibt es kein 1RM, aber ein Profil", () => {
    const sets = [set("1", 20, [1.3]), set("2", 40, [1.0]), set("3", 60, [0.7])];
    const p = buildProfile(processSets(sets, 85, mvOnly), { mvt: null, metric: "mv", excluded: {} });
    expect(p.valid).toBe(true);
    expect(e1rmValue(p)).toBeNull();
  });
});

describe("Übungskatalog", () => {
  it.each([
    ["Bench Press", "bench_press"],
    ["Bench Pull (Wide Grip)", "bench_pull"],
    ["Close Grip Bench Press", "bench_press_close"],
    ["Incline Bench Press", "bench_press_incline"],
    ["Back Squat", "back_squat"],
    ["Squat", "back_squat"],
    ["Belt Squat", "belt_squat"],
    ["Clean Pull", "clean_pull"],
    ["Bench Press (Wide Grip)", "bench_press"],
    ["Bulgarian Split Squat", "split_squat"],
    ["Power Clean", "power_clean"],
    ["Hang Power Snatch", "power_snatch"],
    ["Trap Bar Deadlift", "trap_bar_deadlift"],
    ["Hex Bar Deadlift", "trap_bar_deadlift"],
    ["Deadlift", "deadlift"],
    ["Kreuzheben", "deadlift"],
    ["Seated Row", "other_pull"],
    ["Hip Thrust", "other"],
  ])("%s -> %s", (name, key) => expect(resolveExercise(name).key).toBe(key));

  it("eigene MVT überschreibt den Standard, auch mit null", () => {
    expect(exerciseSettings("Bench Press", {}).mvt).toBe(0.25);
    expect(exerciseSettings("Bench Press", { "Bench Press": { mvt: 0.17 } }).mvt).toBe(0.17);
    expect(exerciseSettings("Power Clean", {}).mvt).toBeNull();
    expect(exerciseSettings("Power Clean", { "Power Clean": { mvt: 1.4 } }).mvt).toBe(1.4);
  });
});

describe("CSV-Import", () => {
  const header =
    "first name,last name,date,time,exercise,set id,total weight (kg),body weight (kg),Row Type,Rep Number,Mean Velocity (m/s),Peak Velocity (m/s),Mean Power (W),Lift Distance (m)";
  it("liest Reps, gruppiert nach Satz und rechnet den Weg in cm um", () => {
    const csv = [
      header,
      "Anna,MÜLLER,11.09.2026,06:10,Bench Press,123,40,62,Set,,,,,",
      'Anna,MÜLLER,11.09.2026,06:10,Bench Press,123,40,62,Rep,1,"0,95",1.4,370,0.412',
      "Anna,MÜLLER,11.09.2026,06:10,Bench Press,123,40,62,Rep,2,0.97,1.42,380,0.405",
    ].join("\n");
    const r = parseGymAwareCsv(csv);
    expect("sets" in r).toBe(true);
    if (!("sets" in r)) return;
    expect(r.sets).toHaveLength(1);
    const s = r.sets[0];
    expect(s.athlete).toBe("Anna Müller");
    expect(s.date).toBe("2026-09-11");
    expect(s.reps.map((x) => x.mv)).toEqual([0.95, 0.97]);
    expect(s.reps[0].rom).toBe(41.2);
    expect(s.reps[0].pv).toBe(1.4);
  });

  it("meldet fehlende Spalten", () => {
    const r = parseGymAwareCsv("first name,last name\nA,B");
    expect("error" in r && r.error).toMatch(/fehlen die Spalten/);
  });

  it("erkennt Datumsformate", () => {
    expect(parseDate("2026-9-1")).toBe("2026-09-01");
    expect(parseDate("01.09.26")).toBe("2026-09-01");
    expect(parseDate("09/25/2026")).toBe("2026-09-25");
  });
});

describe("Beispieldaten", () => {
  it("ergeben plausible Profile", () => {
    const sets = demoSets();
    const proc = processSets(sets, 85, (ex) => resolveExercise(ex).metric);
    const bench = proc.filter((s) => s.athlete === "Alex Beispiel" && s.exercise === "Bench Press" && s.date === "2026-09-11");
    const p = buildProfile(bench, { mvt: 0.2, metric: "mv", excluded: {} });
    expect(p.valid).toBe(true);
    expect(e1rmValue(p)!).toBeGreaterThan(85);
    expect(e1rmValue(p)!).toBeLessThan(115);
  });
});

describe("GymAware-API-Zuordnung", async () => {
  const { mapGymAwareSets, setFingerprint, localDateTime } = await import("../gymaware");
  const athletes = [{ reference: 1, athleteReference: "a1", firstName: "Anna", lastName: "MÜLLER" }];
  const rec = (extra: Record<string, unknown> = {}) => ({
    reference: 1050798939673681,
    recorded: 1795439978,
    athleteReference: "a1",
    athleteName: "Anna Müller",
    athleteWeight: 64.5,
    exerciseName: "Squat",
    barWeight: 80,
    activityName: "Leistungstest Squat",
    deleted: false,
    reps: [
      // Feldnamen wie von der echten API geliefert (Dez. 2026)
      { REPNUM: 1, REPID: 11, "Mean Velocity (m/s)": 0.62, "Peak Velocity (m/s)": 1.5, "Mean Power (W)": 500, "Peak Power (W)": 1600, "Lift Distance (m)": 0.549, "Mean Propulsive Velocity (m/s)": 0.66, "Mean Force (N)": 1450, "Peak Force (N)": 2100, "Dip (m)": 0.55 },
      { REPNUM: 2, REPID: 12, "Mean Velocity (m/s)": "0.6", "Peak Velocity (m/s)": 1.45, "Mean Power (W)": 480, "Peak Power (W)": 1550, "Lift Distance (m)": 0.55 },
    ],
    ...extra,
  });

  it("übernimmt Satz, Person (über athleteReference), Last, KG, Reps und Weg", () => {
    const { sets } = mapGymAwareSets([rec()], athletes);
    expect(sets).toHaveLength(1);
    const s = sets[0];
    expect(s.id).toBe("ga-1050798939673681");
    expect(s.athlete).toBe("Anna Müller");
    expect(s.exercise).toBe("Squat");
    expect(s.load).toBe(80);
    expect(s.bw).toBe(64.5);
    expect(s.date).toBe(localDateTime(1795439978).date);
    expect(s.reps.map((r) => r.rep)).toEqual([1, 2]);
    expect(s.reps[0]).toMatchObject({ mv: 0.62, pv: 1.5, mp: 500, pp: 1600, rom: 54.9, mpv: 0.66, mf: 1450, pf: 2100 });
    expect(s.reps[1].mv).toBe(0.6); // Wert als Text
    expect(s.source).toBe("api");
  });

  it("überspringt gelöschte Sätze, Sätze ohne Reps und filtert nach Einheit", () => {
    const r = mapGymAwareSets(
      [rec({ reference: 1, deleted: true }), rec({ reference: 2, reps: [] }), rec({ reference: 3, activityName: "Training" }), rec({ reference: 4 })],
      athletes,
      "test",
    );
    expect(r.sets.map((s) => s.id)).toEqual(["ga-4"]);
    expect(r.skipped).toMatchObject({ deleted: 1, noReps: 1, filtered: 1 });
  });

  it("erkennt denselben Satz aus CSV und API am Fingerabdruck", () => {
    const [api] = mapGymAwareSets([rec()], athletes).sets;
    const csv = { ...api, id: "14845359", source: "csv" as const };
    expect(setFingerprint(csv)).toBe(setFingerprint(api));
  });
});

describe("Profiltest oder Training", async () => {
  const { classifySessions, sessionKey } = await import("../sessions");
  const mk = (id: string, load: number, nReps: number, activity?: string): SetRecord => ({
    ...set(id, load, Array.from({ length: nReps }, () => 1)),
    activity,
  });
  it("erkennt einen Stufentest", () => {
    const sets = [mk("1", 40, 3), mk("2", 60, 2), mk("3", 80, 2), mk("4", 100, 1)];
    expect(classifySessions(sets).get(sessionKey(sets[0]))!.kind).toBe("test");
  });
  it("5×5 auf einer Last mit zwei Aufwärmsätzen ist Training", () => {
    const sets = [mk("1", 60, 5), mk("2", 80, 5), ...["3", "4", "5", "6", "7"].map((i) => mk(i, 100, 5))];
    expect(classifySessions(sets).get(sessionKey(sets[0]))!.kind).toBe("training");
  });
  it("Pyramide mit langen Sätzen ist Training", () => {
    const sets = [mk("1", 60, 8), mk("2", 70, 6), mk("3", 80, 5), mk("4", 90, 5)];
    expect(classifySessions(sets).get(sessionKey(sets[0]))!.kind).toBe("training");
  });
  it("Einheit mit 'Test' im Namen zählt als Test", () => {
    const sets = [mk("1", 100, 5, "Leistungstest Herbst"), mk("2", 100, 5, "Leistungstest Herbst")];
    expect(classifySessions(sets).get(sessionKey(sets[0]))!.kind).toBe("test");
  });
});

describe("Stufentest-Protokoll", async () => {
  const { classifySessions, sessionKey, protocolFlags, heaviestLift, DEFAULT_PROTOCOL } = await import("../sessions");
  const seq = (spec: [number, number[]][]) => spec.map(([L, mvs], i) => set(String(i + 1), L, mvs));
  it("Aufwärmen + 5×3 auf einer Last ist Training", () => {
    const sets = seq([[20, [1, 1, 1]], [40, [1, 1, 1]], [60, [1, 1, 1]], [80, [1, 1, 1]], [80, [1, 1, 1]], [80, [1, 1, 1]], [80, [1, 1, 1]]]);
    const info = classifySessions(sets).get(sessionKey(sets[0]))!;
    expect(info.kind).toBe("training");
    expect(info.reason).toMatch(/80 kg wurde 4-mal/);
  });
  it("euer Protokoll: 3 Reps bis < 0,6 m/s, dann Einzel-Reps bis zum Maximum", () => {
    const sets = seq([[20, [1.4, 1.4, 1.3]], [40, [1.1, 1.1, 1.0]], [60, [0.8, 0.8, 0.75]], [70, [0.55]], [80, [0.4]], [90, [0.25]], [95, [0.18]]]);
    expect(classifySessions(sets).get(sessionKey(sets[0]))!.kind).toBe("test");
    expect(protocolFlags(processSets(sets, 85, mvOnly), DEFAULT_PROTOCOL)).toEqual([]);
    expect(heaviestLift(processSets(sets, 85, mvOnly))).toMatchObject({ load: 95, v: 0.18, single: true });
  });
  it("meldet Abweichungen vom Protokoll", () => {
    const sets = seq([[20, [1.4, 1.4]], [40, [1.1, 1.1, 1.0]], [60, [0.55]], [70, [0.45, 0.44, 0.4]]]);
    const f = protocolFlags(processSets(sets, 85, mvOnly), DEFAULT_PROTOCOL).map((x) => x.text);
    expect(f).toHaveLength(2);
    expect(f[0]).toMatch(/20 kg.*2 statt 3/);
    expect(f[1]).toMatch(/70 kg.*3 statt 1/);
  });
});
