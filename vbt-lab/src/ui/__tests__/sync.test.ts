import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { exerciseSettings, type SetRecord } from "../../engine";
import { diffShared, extractShared, type Shared } from "../serverSync";

const set = (id: string, load = 60): SetRecord => ({
  id,
  athlete: "Alex Beispiel",
  exercise: "Back Squat",
  date: "2026-01-10",
  time: "10:00",
  load,
  bw: null,
  reps: [{ rep: 1, mv: 0.8, pv: 1.2, mp: 500, pp: 900, rom: 60 }],
  source: "demo",
});

const base = (): Shared =>
  extractShared({
    sets: [set("a"), set("b")],
    excluded: {},
    overrides: {},
    athleteMvt: {},
    romPct: 85,
    roundStep: 0.5,
    protocol: { switchV: 0.6, repsHigh: 3, repsLow: 1 },
    groups: [],
    lastSync: null,
    activityFilter: "",
    fitModel: "ols",
  });

describe("individuelle Geschwindigkeit bei 1RM", () => {
  it("Vorrang: Person > Übung > Standard", () => {
    expect(exerciseSettings("Back Squat", {}, "A", {}).mvtSource).toBe("default");
    const ex = exerciseSettings("Back Squat", { "Back Squat": { mvt: 0.28 } }, "A", {});
    expect([ex.mvt, ex.mvtSource]).toEqual([0.28, "exercise"]);
    const own = exerciseSettings("Back Squat", { "Back Squat": { mvt: 0.28 } }, "A", { "A|Back Squat": 0.34 });
    expect([own.mvt, own.mvtSource, own.baseMvt]).toEqual([0.34, "athlete", 0.28]);
    // andere Person bleibt beim Wert der Übung
    expect(exerciseSettings("Back Squat", {}, "B", { "A|Back Squat": 0.34 }).mvt).toBe(0.3);
  });
});

describe("Abgleich mit dem Server", () => {
  it("ohne Änderung keine Operationen", () => {
    const a = base();
    expect(diffShared(a, { ...a })).toEqual([]);
  });

  it("nur geänderte, neue und gelöschte Sätze", () => {
    const a = base();
    const changed = { ...a.sets[1], load: 70 };
    const ops = diffShared(a, { ...a, sets: [changed, set("c")] });
    expect(ops).toContainEqual({ op: "deleteSets", ids: ["a"] });
    expect(ops).toContainEqual({ op: "upsertSets", sets: [changed, set("c")] });
  });

  it("gleicher Inhalt in neuem Objekt zählt nicht als Änderung", () => {
    const a = base();
    expect(diffShared(a, { ...a, sets: a.sets.map((s) => ({ ...s })) })).toEqual([]);
  });

  it("Einträge einzeln statt der ganzen Liste", () => {
    const a = { ...base(), excluded: { x: true, y: true } };
    const ops = diffShared(a, { ...a, excluded: { y: true, z: true }, athleteMvt: { "A|Back Squat": 0.33 }, romPct: 80 });
    expect(ops).toEqual(
      expect.arrayContaining([
        { op: "setSub", key: "excluded", sub: "x", value: null },
        { op: "setSub", key: "excluded", sub: "z", value: true },
        { op: "setSub", key: "athleteMvt", sub: "A|Back Squat", value: 0.33 },
        { op: "setKey", key: "romPct", value: 80 },
      ]),
    );
    expect(ops).toHaveLength(4);
  });
});

describe("Datenbank (server/db.mjs)", () => {
  it("speichert Operationen, zählt Versionen und führt gleichzeitige Änderungen zusammen", async () => {
    // @ts-expect-error – JavaScript-Modul des Servers
    const { openDb } = await import("../../../server/db.mjs");
    const dir = mkdtempSync(join(tmpdir(), "fvlab-"));
    const db = openDb(join(dir, "t.sqlite"));
    expect(db.snapshot()).toEqual({ version: 0, sets: [], settings: {} });

    expect(db.apply([{ op: "upsertSets", sets: [set("a"), set("b")] }], "anna")).toEqual({ prevVersion: 0, version: 1 });
    // zwei Coaches ändern verschiedene Einträge derselben Liste – beides bleibt erhalten
    db.apply([{ op: "setSub", key: "excluded", sub: "a", value: true }], "anna");
    db.apply([{ op: "setSub", key: "excluded", sub: "b", value: true }], "ben");
    db.apply([{ op: "setSub", key: "excluded", sub: "a", value: null }, { op: "deleteSets", ids: ["b"] }], "ben");
    const snap = db.snapshot();
    expect(snap.version).toBe(4);
    expect(snap.sets.map((s: SetRecord) => s.id)).toEqual(["a"]);
    expect(snap.settings.excluded).toEqual({ b: true });

    // ungültige Operationen ändern nichts
    expect(() => db.apply([{ op: "upsertSets", sets: [set("c")] }, { op: "setKey", key: "unbekannt", value: 1 }], "x")).toThrow();
    expect(db.snapshot().version).toBe(4);
    expect(db.countSets()).toBe(1);

    db.backupTo(join(dir, "copy.sqlite"));
    const copy = openDb(join(dir, "copy.sqlite"));
    expect(copy.snapshot()).toEqual(db.snapshot());
    copy.close();
    db.close();
  });
});
