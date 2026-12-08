/**
 * Statistische Grundbausteine. Reine Funktionen, ohne Abhängigkeiten.
 */

export const isNum = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);

export const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;

export function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export interface LinFit {
  /** Achsenabschnitt */
  a: number;
  /** Steigung */
  b: number;
  /** Bestimmtheitsmaß (null, wenn alle y gleich) */
  r2: number | null;
  n: number;
  xMean: number;
  /** Summe der Abweichungsquadrate von x */
  sxx: number;
  /** Residuen-Standardabweichung (null bei n < 3) */
  s: number | null;
}

/** Einfache lineare Regression y = a + b·x (kleinste Quadrate). */
export function linFit(x: number[], y: number[]): LinFit | null {
  const n = x.length;
  if (n < 2 || y.length !== n) return null;
  const xm = mean(x);
  const ym = mean(y);
  let sxx = 0;
  let sxy = 0;
  let syy = 0;
  for (let i = 0; i < n; i++) {
    const dx = x[i] - xm;
    const dy = y[i] - ym;
    sxx += dx * dx;
    sxy += dx * dy;
    syy += dy * dy;
  }
  if (sxx === 0) return null;
  const b = sxy / sxx;
  const a = ym - b * xm;
  let sse = 0;
  for (let i = 0; i < n; i++) sse += (y[i] - a - b * x[i]) ** 2;
  return {
    a,
    b,
    r2: syy === 0 ? null : (sxy * sxy) / (sxx * syy),
    n,
    xMean: xm,
    sxx,
    s: n > 2 ? Math.sqrt(sse / (n - 2)) : null,
  };
}

export interface QuadFit {
  c0: number;
  c1: number;
  c2: number;
}

/** Quadratische Regression y = c0 + c1·x + c2·x² (braucht mindestens drei verschiedene x). */
export function quadFit(x: number[], y: number[]): QuadFit | null {
  if (new Set(x).size < 3) return null;
  const S = [0, 0, 0, 0, 0];
  const T = [0, 0, 0];
  x.forEach((xi, i) => {
    let p = 1;
    for (let k = 0; k < 5; k++) {
      S[k] += p;
      if (k < 3) T[k] += y[i] * p;
      p *= xi;
    }
  });
  const M = [
    [S[0], S[1], S[2]],
    [S[1], S[2], S[3]],
    [S[2], S[3], S[4]],
  ];
  const det = (m: number[][]) =>
    m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) -
    m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) +
    m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
  const d = det(M);
  if (!d) return null;
  const col = (j: number) => M.map((row, r) => row.map((v, c) => (c === j ? T[r] : v)));
  return { c0: det(col(0)) / d, c1: det(col(1)) / d, c2: det(col(2)) / d };
}

/** Einseitiges 95-%-Quantil der t-Verteilung (= zweiseitiges 90-%-Intervall). */
const T95 = [
  NaN, 6.314, 2.92, 2.353, 2.132, 2.015, 1.943, 1.895, 1.86, 1.833, 1.812, 1.796, 1.782, 1.771, 1.761, 1.753,
  1.746, 1.74, 1.734, 1.729, 1.725, 1.721, 1.717, 1.714, 1.711, 1.708, 1.706, 1.703, 1.701, 1.699, 1.697,
];
export function t95(df: number): number {
  if (!(df >= 1)) return NaN;
  if (df <= 30) return T95[Math.floor(df)];
  return 1.645 + (0.052 * 30) / df;
}

/** Halbe Breite des 90-%-Konfidenzbands der Regressionsgeraden an der Stelle x. */
export function bandHalfWidth(fit: LinFit, x: number): number | null {
  if (fit.s == null) return null;
  return t95(fit.n - 2) * fit.s * Math.sqrt(1 / fit.n + (x - fit.xMean) ** 2 / fit.sxx);
}

export interface InverseEstimate {
  x: number;
  /** Standardfehler (Delta-Methode), null wenn nicht bestimmbar */
  se: number | null;
  lo: number | null;
  hi: number | null;
}

/**
 * x-Wert, an dem die Gerade y0 erreicht (z. B. Last bei MVT = e1RM),
 * mit 90-%-Intervall nach der Delta-Methode:
 * se = s/|b| · √(1/n + (x0 − x̄)²/Sxx)
 */
export function inverseEstimate(fit: LinFit, y0: number): InverseEstimate | null {
  if (fit.b === 0) return null;
  const x0 = (y0 - fit.a) / fit.b;
  if (fit.s == null) return { x: x0, se: null, lo: null, hi: null };
  const se = (fit.s / Math.abs(fit.b)) * Math.sqrt(1 / fit.n + (x0 - fit.xMean) ** 2 / fit.sxx);
  const t = t95(fit.n - 2);
  return { x: x0, se, lo: x0 - t * se, hi: x0 + t * se };
}

/** "Schöne" Schrittweite für Achsen. */
export function niceStep(range: number, targetTicks = 8): number {
  const raw = range / targetTicks;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  for (const m of [1, 2, 2.5, 5, 10]) if (raw <= m * mag + 1e-12) return m * mag;
  return 10 * mag;
}

export const ceilTo = (x: number, step: number) => Math.ceil(x / step) * step;
export const roundTo = (x: number, step: number) => Math.round(x / step) * step;

export function ticks(from: number, to: number, step: number): number[] {
  const out: number[] = [];
  for (let i = 0; from + i * step <= to + 1e-9; i++) out.push(Math.round((from + i * step) * 1e3) / 1e3);
  return out;
}

export interface RobustFit extends LinFit {
  /** Gewicht je Punkt (1 = voll gewertet, kleiner = heruntergewichtet) */
  weights: number[];
}

/**
 * Robuste Gerade (Huber-Regression, iterativ neu gewichtete kleinste Quadrate).
 * Punkte, die weit neben der Geraden liegen, zählen weniger. Die Streuung wird über den MAD
 * geschätzt, mindestens aber mit `minScale` (typisches Messrauschen), damit bei fast perfekten
 * Profilen nicht schon kleinste Abweichungen heruntergewichtet werden.
 */
export function huberFit(x: number[], y: number[], k = 1.345, minScale = 0.03): RobustFit | null {
  const ols = linFit(x, y);
  if (!ols) return null;
  const n = x.length;
  let a = ols.a;
  let b = ols.b;
  let w = x.map(() => 1);
  for (let it = 0; it < 50; it++) {
    const r = x.map((xi, i) => y[i] - a - b * xi);
    const mad = median(r.map((ri) => Math.abs(ri - (median(r) ?? 0))))!;
    const scale = Math.max(mad / 0.6745, minScale);
    w = r.map((ri) => (Math.abs(ri / scale) <= k ? 1 : k / Math.abs(ri / scale)));
    const sw = w.reduce((s, wi) => s + wi, 0);
    const xm = w.reduce((s, wi, i) => s + wi * x[i], 0) / sw;
    const ym = w.reduce((s, wi, i) => s + wi * y[i], 0) / sw;
    let sxx = 0;
    let sxy = 0;
    for (let i = 0; i < n; i++) {
      sxx += w[i] * (x[i] - xm) ** 2;
      sxy += w[i] * (x[i] - xm) * (y[i] - ym);
    }
    if (sxx === 0) break;
    const nb = sxy / sxx;
    const na = ym - nb * xm;
    const done = Math.abs(nb - b) < 1e-9 && Math.abs(na - a) < 1e-9;
    a = na;
    b = nb;
    if (done) break;
  }
  const sw = w.reduce((s, wi) => s + wi, 0);
  const xm = w.reduce((s, wi, i) => s + wi * x[i], 0) / sw;
  const ym = mean(y);
  let sxx = 0;
  let sse = 0;
  let wsse = 0;
  let sst = 0;
  for (let i = 0; i < n; i++) {
    sxx += w[i] * (x[i] - xm) ** 2;
    const r = y[i] - a - b * x[i];
    sse += r * r;
    wsse += w[i] * r * r;
    sst += (y[i] - ym) ** 2;
  }
  return {
    a,
    b,
    r2: sst === 0 ? null : Math.max(0, 1 - sse / sst),
    n,
    xMean: xm,
    sxx,
    s: n > 2 ? Math.sqrt(wsse / (sw - 2 > 0 ? sw - 2 : n - 2)) : null,
    weights: w,
  };
}
