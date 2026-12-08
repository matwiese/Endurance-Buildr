/**
 * Rep Builder: Verschreibung über Wiederholungen, RIR/RPE und Geschwindigkeit.
 *
 * Reps-Max-Modelle, Anpassungsmethoden und Progressionstabellen folgen Mladen Jovanović,
 * R-Paket STMr (Strength Training Manual), Funktionen max_perc_1RM_*, adj_perc_1RM_* und
 * progression_* mit deren Standardwerten. Die Brücke zur Geschwindigkeit nutzt das
 * Last-Geschwindigkeits-Profil der Person.
 */

export type RepMaxModel = "epley" | "mod_epley" | "linear";
export const REPMAX_DEFAULT_K: Record<RepMaxModel, number> = { epley: 0.0333, mod_epley: 0.0353, linear: 33 };
export const REPMAX_LABEL: Record<RepMaxModel, string> = {
  epley: "Epley",
  mod_epley: "Epley modifiziert",
  linear: "Linear",
};

/** Höchster %1RM (als Anteil), mit dem `reps` Wiederholungen bis zum Versagen möglich sind. */
export function maxPerc(reps: number, model: RepMaxModel = "epley", k = REPMAX_DEFAULT_K[model]): number {
  switch (model) {
    case "epley":
      return 1 / (k * reps + 1);
    case "mod_epley":
      return 1 / (k * (reps - 1) + 1);
    case "linear":
      return (k - reps + 1) / k;
  }
}

/** Höchstzahl an Wiederholungen bei einem %1RM (Umkehrung von maxPerc). */
export function maxReps(perc: number, model: RepMaxModel = "epley", k = REPMAX_DEFAULT_K[model]): number {
  switch (model) {
    case "epley":
      return (1 / perc - 1) / k;
    case "mod_epley":
      return (1 / perc - 1) / k + 1;
    case "linear":
      return k * (1 - perc) + 1;
  }
}

/** Anpassungsmethoden aus STMr */
export type AdjustMethod = "rir" | "di" | "rel_int" | "perc_mr";
export const ADJUST_LABEL: Record<AdjustMethod, string> = {
  rir: "RIR-Inkrement",
  di: "Deducted Intensity",
  rel_int: "Relative Intensity",
  perc_mr: "% Max Reps",
};

/** Art der Übung: Kraftübung bis nahe ans Versagen oder ballistisch/vorsichtig (mfactor 1/2/3) */
export type LiftType = "grinding" | "ballistic" | "conservative";
export const MFACTOR: Record<LiftType, number> = { grinding: 1, ballistic: 2, conservative: 3 };

export type Volume = "intensive" | "normal" | "extensive";

/** %1RM aus Wiederholungen und Anpassung (STMr adj_perc_1RM_*) */
export function adjustedPerc(
  reps: number,
  method: AdjustMethod,
  adjustment: number,
  mfactor = 1,
  model: RepMaxModel = "epley",
  k = REPMAX_DEFAULT_K[model],
): number {
  switch (method) {
    case "rir":
      return maxPerc((reps + adjustment) * mfactor, model, k);
    case "di":
      return maxPerc(reps * mfactor, model, k) + adjustment;
    case "rel_int":
      return adjustment * maxPerc(reps * mfactor, model, k);
    case "perc_mr":
      return maxPerc((reps * mfactor) / adjustment, model, k);
  }
}

/** Standard-Schrittweiten der Progressionstabellen (STMr progression_RIR, _DI, _rel_int, _perc_MR) */
const PROGRESSION: Record<AdjustMethod, { base: number; volumeInc: number; stepInc: number }> = {
  rir: { base: 0, volumeInc: 1, stepInc: 1 },
  di: { base: 0, volumeInc: -0.025, stepInc: -0.025 },
  rel_int: { base: 1, volumeInc: -0.075, stepInc: -0.05 },
  perc_mr: { base: 1, volumeInc: -0.2, stepInc: -0.1 },
};
const VOLUME_FACTOR: Record<Volume, number> = { intensive: 0, normal: 1, extensive: 2 };

/**
 * Anpassung für eine Stufe der Progression. `step` ist 0 in der schwersten Woche und negativ davor
 * (z. B. −3, −2, −1, 0). Entspricht STMr progression_* mit den Standardwerten.
 */
export function progressionAdjustment(method: AdjustMethod, step: number, volume: Volume = "normal"): number {
  const p = PROGRESSION[method];
  const vol = VOLUME_FACTOR[volume] * p.volumeInc;
  // RIR und DI: Volumen-Anteil − Stufe · Schritt; RI und %MR: zusätzlich ab 1 (= 100 %)
  return vol + p.base - step * p.stepInc;
}

/** Lesbare Angabe der Anpassung */
export function formatAdjustment(method: AdjustMethod, adj: number): string {
  const r = (x: number, d = 1) => x.toLocaleString("de-AT", { minimumFractionDigits: d, maximumFractionDigits: d });
  switch (method) {
    case "rir":
      return `RIR ${r(adj, Number.isInteger(adj) ? 0 : 1)}`;
    case "di":
      return `${adj <= 0 ? "−" : "+"}${r(Math.abs(adj) * 100)} %`;
    case "rel_int":
      return `${r(adj * 100)} % RI`;
    case "perc_mr":
      return `${r(adj * 100, 0)} % MR`;
  }
}

/** RPE aus RIR (Skala nach Zourdos/Helms: RPE 10 = keine Wiederholung mehr möglich) */
export const rpeFromRir = (rir: number) => 10 - rir;
export const rirFromRpe = (rpe: number) => 10 - rpe;

export interface LvLine {
  /** v = a + b · Last */
  a: number;
  b: number;
}

export interface Prescription {
  /** gerundete Last [kg] */
  load: number;
  /** tatsächlicher %1RM der gerundeten Last */
  perc: number;
  /** Höchstzahl an Wiederholungen mit dieser Last */
  maxReps: number;
  /** erwartete Wiederholungen in Reserve */
  rir: number;
  rpe: number;
  /** erwartete Geschwindigkeit der ersten Wiederholung */
  vFirst: number | null;
  /** erwartete Geschwindigkeit der letzten Wiederholung */
  vLast: number | null;
  /** erwarteter Geschwindigkeitsverlust im Satz (Anteil) */
  velocityLoss: number | null;
}

export interface PrescribeOptions {
  e1rm: number;
  line?: LvLine | null;
  model?: RepMaxModel;
  k?: number;
  /** Rundung der Last [kg] */
  roundStep?: number;
}

/**
 * Last und Erwartungswerte für `reps` Wiederholungen mit `perc` (Anteil 1RM).
 *
 * Geschwindigkeit der letzten Wiederholung: Nach `reps` Wiederholungen sind noch RIR möglich,
 * die Last ist dann ein (RIR+1)-RM. Sie bewegt sich daher ungefähr so schnell wie frisch eine Last
 * von maxPerc(RIR+1) · 1RM. Bei RIR 0 ergibt das die Geschwindigkeit bei 1RM.
 */
export function prescribe(reps: number, perc: number, o: PrescribeOptions): Prescription {
  const model = o.model ?? "epley";
  const k = o.k ?? REPMAX_DEFAULT_K[model];
  const step = o.roundStep ?? 2.5;
  const load = Math.max(0, Math.round((o.e1rm * perc) / step) * step);
  const p = load / o.e1rm;
  const mr = maxReps(p, model, k);
  const rir = mr - reps;
  const vAt = (L: number) => (o.line ? o.line.a + o.line.b * L : null);
  const vFirst = vAt(load);
  const vLast = rir >= 0 && o.line ? Math.min(vFirst!, vAt(o.e1rm * Math.min(1, maxPerc(rir + 1, model, k)))!) : null;
  return {
    load,
    perc: p,
    maxReps: mr,
    rir,
    rpe: rpeFromRir(rir),
    vFirst,
    vLast,
    velocityLoss: vFirst && vLast != null ? 1 - vLast / vFirst : null,
  };
}

/** %1RM, bei dem `reps` Wiederholungen mit `rir` in Reserve gelingen */
export const percForRepsRir = (reps: number, rir: number, model: RepMaxModel = "epley", k = REPMAX_DEFAULT_K[model]) =>
  maxPerc(reps + rir, model, k);

/** Last, die laut Profil mit Geschwindigkeit v bewegt wird */
export const loadAtVelocity = (line: LvLine, v: number) => (v - line.a) / line.b;

/**
 * Wiederholungen, bis der Geschwindigkeitsverlust `vl` (Anteil) erreicht ist – Gegenstück zur
 * Abbruchgrenze im Training. Rechnet mit derselben Annahme wie `prescribe`.
 */
export function repsToVelocityLoss(
  perc: number,
  vl: number,
  line: LvLine,
  e1rm: number,
  model: RepMaxModel = "epley",
  k = REPMAX_DEFAULT_K[model],
): number {
  const mr = maxReps(perc, model, k);
  const vFirst = line.a + line.b * e1rm * perc;
  const target = vFirst * (1 - vl);
  // v nach r Wiederholungen: RIR = mr − r → Geschwindigkeit wie frisch bei maxPerc(mr − r + 1)
  for (let r = 1; r <= Math.floor(mr); r++) {
    const v = Math.min(vFirst, line.a + line.b * e1rm * Math.min(1, maxPerc(mr - r + 1, model, k)));
    if (v <= target + 1e-9) return r;
  }
  return Math.max(1, Math.floor(mr));
}

/** Vorlagen für die Abfolge der Stufen über die Wochen */
export const SCHEMES: Record<string, { label: string; steps: number[] }> = {
  linear: { label: "Linear (Stufen −3 bis 0)", steps: [-3, -2, -1, 0] },
  linear3: { label: "Linear, 3 Wochen", steps: [-2, -1, 0] },
  deload: { label: "3 Wochen steigern, 1 Woche entlasten", steps: [-2, -1, 0, -3] },
  undulating: { label: "Wellenförmig", steps: [-2, 0, -3, -1] },
};

export interface BlockWeek {
  reps: number;
  sets: number;
  step: number;
}

export interface BlockOptions {
  method: AdjustMethod;
  volume: Volume;
  type: LiftType;
  model: RepMaxModel;
  k?: number;
}

/** %1RM und Anpassung je Woche */
export function blockPercents(weeks: BlockWeek[], o: BlockOptions): { adj: number; perc: number }[] {
  const mf = MFACTOR[o.type];
  return weeks.map((w) => {
    const adj = progressionAdjustment(o.method, w.step, o.volume);
    return { adj, perc: adjustedPerc(w.reps, o.method, adj, mf, o.model, o.k ?? REPMAX_DEFAULT_K[o.model]) };
  });
}
