import type { VelocityMetric } from "./types";

export type ExerciseGroup = "Drücken" | "Ziehen" | "Kniebeuge" | "Kreuzheben" | "Gewichtheben" | "Sonstige";

export interface ExerciseDef {
  key: string;
  label: string;
  group: ExerciseGroup;
  /** Erkennung des GymAware-Übungsnamens; die erste passende Definition gewinnt. */
  patterns: RegExp[];
  /** Geschwindigkeitsmetrik für das Profil */
  metric: VelocityMetric;
  /**
   * Standard-Geschwindigkeit bei 1RM [m/s] in der gewählten Metrik.
   * null = keine 1RM-Schätzung ohne eigenen Referenzwert.
   */
  mvt: number | null;
  /** Begründung / Quelle des Standardwerts, wird in der App angezeigt */
  mvtNote: string;
  /**
   * Anteil der Körpermasse, der mitbewegt wird (für Kraft = m·(g+a), Phase 5).
   * Richtwerte, in den Einstellungen änderbar.
   */
  bodyMassFactor: number;
}

const BENCH_NOTE =
  "Wie in der bisherigen VBT-Profil-App (0,25 m/s), damit bestehende Tests vergleichbar bleiben. " +
  "Literaturwerte für die Geschwindigkeit bei 1RM im Bankdrücken liegen meist bei 0,15–0,20 m/s; " +
  "ein höherer Wert liefert ein vorsichtigeres (niedrigeres) 1RM.";

/**
 * Übungskatalog. Reihenfolge = Priorität beim Erkennen
 * (spezielle Varianten vor allgemeinen Mustern).
 */
export const EXERCISES: ExerciseDef[] = [
  // --- Ziehen (vor "bench", weil "Bench Pull" sonst als Bankdrücken erkannt würde)
  {
    key: "bench_pull",
    label: "Bench Pull",
    group: "Ziehen",
    patterns: [/bench\s*pull/i, /prone\s*(bench\s*)?row/i, /bankziehen|bankzug/i],
    metric: "mv",
    mvt: 0.5,
    mvtNote: "Wie in der bisherigen App; Literatur zum liegenden Rudern (Bench Pull) etwa 0,50 m/s.",
    bodyMassFactor: 0,
  },
  // --- Drücken
  {
    key: "bench_press_close",
    label: "Bench Press, enger Griff",
    group: "Drücken",
    patterns: [/close[-\s]*grip.*bench|bench.*close[-\s]*grip/i, /\bcgbp\b/i, /eng(er|em)?\s*griff/i],
    metric: "mv",
    mvt: 0.25,
    mvtNote: BENCH_NOTE,
    bodyMassFactor: 0,
  },
  {
    key: "bench_press_incline",
    label: "Incline Bench Press",
    group: "Drücken",
    patterns: [/incline/i, /schrägbank|schraegbank/i],
    metric: "mv",
    mvt: 0.25,
    mvtNote: BENCH_NOTE,
    bodyMassFactor: 0,
  },
  {
    key: "bench_press_smith",
    label: "Bench Press, Multipresse",
    group: "Drücken",
    patterns: [/smith.*bench|bench.*smith/i, /multipresse/i],
    metric: "mv",
    mvt: 0.25,
    mvtNote: BENCH_NOTE,
    bodyMassFactor: 0,
  },
  {
    key: "bench_throw",
    label: "Bench Throw",
    group: "Drücken",
    patterns: [/bench\s*throw/i, /bankwurf/i],
    metric: "pv",
    mvt: null,
    mvtNote: "Ballistische Übung: Profil und Pmax ja, 1RM-Schätzung nein.",
    bodyMassFactor: 0,
  },
  {
    key: "floor_press",
    label: "Floor Press",
    group: "Drücken",
    patterns: [/floor\s*press/i],
    metric: "mv",
    mvt: 0.25,
    mvtNote: BENCH_NOTE,
    bodyMassFactor: 0,
  },
  {
    key: "bench_press",
    label: "Bench Press",
    group: "Drücken",
    patterns: [/bench/i, /bankdrück|bankdrueck/i],
    metric: "mv",
    mvt: 0.25,
    mvtNote: BENCH_NOTE,
    bodyMassFactor: 0,
  },
  // --- Gewichtheben (vor Kniebeuge, wegen "Squat Clean" etc.)
  {
    key: "clean_pull",
    label: "Clean Pull",
    group: "Gewichtheben",
    patterns: [/clean\s*pull/i, /snatch\s*pull/i, /zug\s*(zum|für)\s*umsetzen/i],
    metric: "pv",
    mvt: null,
    mvtNote:
      "Zugvariante der Gewichtheberübungen: Peak Velocity und Leistung, keine 1RM-Schätzung über das Profil " +
      "(Clean Pulls werden oft über 100 % des Power-Clean-1RM trainiert).",
    bodyMassFactor: 0.9,
  },
  {
    key: "power_snatch",
    label: "Power Snatch",
    group: "Gewichtheben",
    patterns: [/snatch/i, /reißen|reissen/i],
    metric: "pv",
    mvt: null,
    mvtNote:
      "Bei Gewichtheberübungen ist die 1RM-Schätzung über das Last-Geschwindigkeits-Profil unzuverlässig. " +
      "Ausgewertet werden Peak Velocity und Leistung. Ein 1RM wird nur geschätzt, wenn du einen eigenen Referenzwert einträgst.",
    bodyMassFactor: 0.9,
  },
  {
    key: "power_clean",
    label: "Power Clean",
    group: "Gewichtheben",
    patterns: [/clean/i, /umsetzen/i],
    metric: "pv",
    mvt: null,
    mvtNote:
      "Bei Gewichtheberübungen ist die 1RM-Schätzung über das Last-Geschwindigkeits-Profil unzuverlässig. " +
      "Ausgewertet werden Peak Velocity und Leistung. Ein 1RM wird nur geschätzt, wenn du einen eigenen Referenzwert einträgst.",
    bodyMassFactor: 0.9,
  },
  // --- Kreuzheben
  {
    key: "trap_bar_deadlift",
    label: "Trap Bar Deadlift",
    group: "Kreuzheben",
    patterns: [/trap\s*bar|hex\s*bar/i, /trapbar|hexbar/i],
    metric: "mv",
    mvt: 0.2,
    mvtNote: "Richtwert. Für die Trap Bar gibt es wenige Studien; die Werte liegen meist etwas über dem klassischen Kreuzheben. Möglichst individuell bestimmen.",
    bodyMassFactor: 0.8,
  },
  {
    key: "deadlift",
    label: "Barbell Deadlift",
    group: "Kreuzheben",
    patterns: [/dead\s*lift/i, /kreuzheben/i],
    metric: "mv",
    mvt: 0.15,
    mvtNote: "Literatur zum konventionellen Kreuzheben: etwa 0,14–0,17 m/s.",
    bodyMassFactor: 0.8,
  },
  // --- Kniebeuge
  {
    key: "split_squat",
    label: "Split Squat",
    group: "Kniebeuge",
    patterns: [/split\s*squat/i, /bulgarian/i, /ausfallschritt|split[-\s]*kniebeuge/i, /lunge/i],
    metric: "mv",
    mvt: 0.3,
    mvtNote: "Richtwert. Einbeinige Varianten sind wenig untersucht. Möglichst individuell bestimmen.",
    bodyMassFactor: 0.85,
  },
  {
    key: "belt_squat",
    label: "Belt Squat",
    group: "Kniebeuge",
    patterns: [/belt\s*squat/i, /gürtel|guertel/i],
    metric: "mv",
    mvt: 0.3,
    mvtNote: "Richtwert analog zur Kniebeuge; zum Belt Squat gibt es kaum Studien. Möglichst individuell bestimmen.",
    bodyMassFactor: 0.85,
  },
  {
    key: "front_squat",
    label: "Front Squat",
    group: "Kniebeuge",
    patterns: [/front\s*squat/i, /frontkniebeuge/i],
    metric: "mv",
    mvt: 0.3,
    mvtNote: "Richtwert analog zur Back Squat.",
    bodyMassFactor: 0.85,
  },
  {
    key: "back_squat",
    label: "Back Squat",
    group: "Kniebeuge",
    patterns: [/squat/i, /kniebeuge/i],
    metric: "mv",
    mvt: 0.3,
    mvtNote: "Literatur zur tiefen Kniebeuge: etwa 0,30–0,33 m/s.",
    bodyMassFactor: 0.85,
  },
];

const FALLBACK_PULL: ExerciseDef = {
  key: "other_pull",
  label: "Zugübung (nicht im Katalog)",
  group: "Ziehen",
  patterns: [],
  metric: "mv",
  mvt: 0.5,
  mvtNote: "Übung nicht im Katalog; Standard für Zugübungen.",
  bodyMassFactor: 0,
};

const FALLBACK: ExerciseDef = {
  key: "other",
  label: "Übung (nicht im Katalog)",
  group: "Sonstige",
  patterns: [],
  metric: "mv",
  mvt: 0.25,
  mvtNote: "Übung nicht im Katalog; bitte Geschwindigkeit bei 1RM selbst festlegen.",
  bodyMassFactor: 0,
};

const cache = new Map<string, ExerciseDef>();

/** Ordnet einen GymAware-Übungsnamen einer Katalogübung zu. */
export function resolveExercise(name: string): ExerciseDef {
  const hit = cache.get(name);
  if (hit) return hit;
  const def =
    EXERCISES.find((e) => e.patterns.some((p) => p.test(name))) ??
    (/pull|row|rudern|zug/i.test(name) ? FALLBACK_PULL : FALLBACK);
  cache.set(name, def);
  return def;
}

/** Überschreibbare Einstellungen pro Übungsname (nicht pro Katalogeintrag). */
export interface ExerciseOverride {
  mvt?: number | null;
  metric?: VelocityMetric;
  /** Anteil der Körpermasse für das Kraft-Geschwindigkeits-Profil (0–1) */
  bodyFactor?: number;
}

export interface ExerciseSettings {
  def: ExerciseDef;
  mvt: number | null;
  metric: VelocityMetric;
  mvtIsDefault: boolean;
  /** Herkunft der Geschwindigkeit bei 1RM: Person, Übung (für alle geändert) oder Standard */
  mvtSource: "athlete" | "exercise" | "default";
  /** Wert, der ohne individuellen Eintrag gelten würde */
  baseMvt: number | null;
  /** Anteil der Körpermasse für das Kraft-Geschwindigkeits-Profil */
  bodyFactor: number;
}

/** Schlüssel für individuelle Werte pro Person und Übung */
export const athleteKey = (athlete: string, exercise: string) => `${athlete}|${exercise}`;

/**
 * Einstellungen für eine Übung; mit Person zusätzlich deren individuelle Geschwindigkeit bei 1RM.
 * Vorrang: individueller Wert > für die Übung geänderter Wert > Standard aus dem Katalog.
 */
export function exerciseSettings(
  name: string,
  overrides: Record<string, ExerciseOverride>,
  athlete?: string,
  athleteMvt?: Record<string, number>,
): ExerciseSettings {
  const def = resolveExercise(name);
  const o = overrides[name] ?? {};
  const hasMvt = Object.prototype.hasOwnProperty.call(o, "mvt");
  const baseMvt = hasMvt ? (o.mvt ?? null) : def.mvt;
  const own = athlete && athleteMvt ? athleteMvt[athleteKey(athlete, name)] : undefined;
  const hasOwn = typeof own === "number" && Number.isFinite(own);
  return {
    def,
    mvt: hasOwn ? own : baseMvt,
    metric: o.metric ?? def.metric,
    mvtIsDefault: !hasMvt,
    mvtSource: hasOwn ? "athlete" : hasMvt ? "exercise" : "default",
    baseMvt,
    bodyFactor: o.bodyFactor ?? def.bodyMassFactor,
  };
}
