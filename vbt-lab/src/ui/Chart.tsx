import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  bandHalfWidth,
  ceilTo,
  e1rmCv,
  e1rmValue,
  fmt,
  isNum,
  niceStep,
  ticks,
  type ProcessedSet,
  type Profile,
} from "../engine";
import { C } from "./theme";

/** Farben des 1RM-Korridors nach CV */
export const CV_COLOR = { good: C.green, ok: C.yellow, poor: C.red } as const;

export interface ChartItem {
  key: string;
  prof: Profile;
  vColor: string;
  pColor: string;
  muted?: boolean;
  name?: string;
}

interface Pt {
  x: number;
  y: number;
  set: ProcessedSet;
}
interface XY {
  x: number;
  y: number;
}

interface Series {
  item: ChartItem;
  vPts: Pt[];
  vGhost: Pt[];
  pPts: Pt[];
  pGhost: Pt[];
  vLine: XY[];
  vExt: XY[];
  /** Verlängerung der Geraden bis 0 kg Zusatzlast und V0 dort */
  vZero: XY[];
  v0: XY | null;
  band: { x: number; lo: number; hi: number }[];
  /** Farbe des Bands: Korridor der 1RM-Unsicherheit (nach CV) oder 90-%-Band der Geraden */
  bandColor: string;
  bandTitle: string;
  pCurve: XY[];
  oneRm: (XY & { value: number }) | null;
  pmax: (XY & { value: number; load: number }) | null;
  mvt: number | null;
}

function series(item: ChartItem, rel: boolean): Series | null {
  const p = item.prof;
  if (rel && !p.bw) return null;
  const r = rel ? 1 / p.bw! : 1;
  const { lin, valid, minL, maxL, inc, exc, quad, pmax, mvt } = p;
  const vAt = (L: number) => lin!.a + lin!.b * L;
  const rm = e1rmValue(p);
  const rmShown = rm && maxL && rm < maxL * 3 ? rm : null;
  const hasP = (s: ProcessedSet) => isNum(s.best.mp);
  const pt = (s: ProcessedSet, y: number): Pt => ({ x: s.load * r, y, set: s });

  let pCurve: XY[] = [];
  if (quad && inc.length && minL != null && maxL != null) {
    let lo = minL;
    let hi = maxL;
    if (pmax && !pmax.inRange && pmax.load > 0 && pmax.load < maxL * 1.5) {
      lo = Math.min(lo, pmax.load);
      hi = Math.max(hi, pmax.load);
    }
    pCurve = Array.from({ length: 31 }, (_, i) => {
      const L = lo + ((hi - lo) * i) / 30;
      return { x: L * r, y: (quad.c0 + quad.c1 * L + quad.c2 * L * L) * r };
    });
  }

  let band: Series["band"] = [];
  let bandColor = item.vColor;
  let bandTitle = "90-%-Konfidenzband der Profilgeraden";
  const cv = e1rmCv(p);
  if (valid && !item.muted && cv && rmShown && minL != null && maxL != null) {
    // Korridor der 1RM-Unsicherheit: Gerade ± |Steigung| · SE, schneidet v bei 1RM genau bei 1RM ± SE
    const hi = Math.max(maxL, rmShown + cv.kg);
    band = Array.from({ length: 2 }, (_, i) => {
      const L = minL + (hi - minL) * i;
      return { x: L * r, lo: vAt(L) - cv.dv, hi: vAt(L) + cv.dv };
    });
    bandColor = CV_COLOR[cv.level];
    bandTitle = `Unsicherheit des 1RM: ± ${fmt(cv.kg)} kg (CV ${fmt(cv.pct)} %)`;
  } else if (valid && !item.muted && lin!.s != null && minL != null && maxL != null) {
    const hi = Math.max(maxL, rmShown ?? maxL);
    band = Array.from({ length: 41 }, (_, i) => {
      const L = minL + ((hi - minL) * i) / 40;
      const h = bandHalfWidth(lin!, L)!;
      return { x: L * r, lo: vAt(L) - h, hi: vAt(L) + h };
    });
  }

  return {
    item,
    vPts: inc.map((s) => pt(s, s.best.v)),
    vGhost: exc.map((s) => pt(s, s.best.v)),
    pPts: inc.filter(hasP).map((s) => pt(s, s.best.mp! * r)),
    pGhost: exc.filter(hasP).map((s) => pt(s, s.best.mp! * r)),
    vLine:
      valid && minL != null && maxL != null
        ? [
            { x: minL * r, y: vAt(minL) },
            { x: maxL * r, y: vAt(maxL) },
          ]
        : [],
    vExt:
      rmShown && maxL != null && rmShown > maxL && mvt != null
        ? [
            { x: maxL * r, y: vAt(maxL) },
            { x: rmShown * r, y: mvt },
          ]
        : [],
    vZero: valid && minL != null && minL > 0 ? [{ x: 0, y: vAt(0) }, { x: minL * r, y: vAt(minL) }] : [],
    v0: valid && lin!.a > 0 ? { x: 0, y: vAt(0) } : null,
    band,
    bandColor,
    bandTitle,
    pCurve,
    oneRm: rmShown && mvt != null ? { x: rmShown * r, y: mvt, value: rmShown } : null,
    pmax: pmax ? { x: pmax.load * r, y: pmax.power * r, value: pmax.power, load: pmax.load } : null,
    mvt,
  };
}

export function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [w, setW] = useState(800);
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(320, e.contentRect.width)));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

export interface ProfileChartProps {
  items: ChartItem[];
  mode: "v" | "p" | "both";
  rel?: boolean;
  onToggle?: (id: string) => void;
  height?: number;
  annotate?: boolean;
  powerDash?: string;
}

export function ProfileChart({ items, mode, rel = false, onToggle, height = 420, annotate, powerDash }: ProfileChartProps) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const all = items.map((it) => series(it, rel)).filter((s): s is Series => !!s);
  if (!all.length) return <p className="empty">Für die gewählten Profile gibt es nichts darzustellen.</p>;

  const showV = mode !== "p";
  const showP = mode !== "v";
  const metricLabel = all.some((s) => s.item.prof.metric === "pv")
    ? "Peak Velocity"
    : all.some((s) => s.item.prof.metric === "mpv")
      ? "Mean Propulsive Velocity"
      : "Mean Velocity";

  // ---- Achsen
  const xs = all.flatMap((s) => [
    ...(showV ? [...s.vPts, ...s.vGhost, ...s.vExt, ...(s.item.muted ? [] : s.vZero)] : []),
    ...(showP ? [...s.pPts, ...s.pGhost, ...s.pCurve] : []),
  ]).map((p) => p.x);
  const xRaw = Math.max(...xs, 0.001) * 1.06;
  const xStep = niceStep(xRaw, width < 600 ? 4 : 8);
  const xMax = ceilTo(xRaw, xStep);

  const vs = all
    .flatMap((s) => [...s.vPts, ...s.vGhost].map((p) => p.y))
    .concat(all.map((s) => s.mvt ?? 0))
    .concat(all.flatMap((s) => (s.v0 && !s.item.muted ? [s.v0.y + 0.08] : [])));
  const vTop = Math.max(...vs) + 0.1;
  const vStep = vTop > 2.2 ? 0.4 : 0.2;
  const vMax = ceilTo(vTop, vStep);

  const ps = all.flatMap((s) => [...s.pPts, ...s.pGhost, ...s.pCurve].map((p) => p.y));
  const pLo = ps.length ? Math.min(...ps) : 0;
  const pHi = ps.length ? Math.max(...ps) : 1;
  const pSpan = Math.max(pHi - pLo, pHi * 0.2, 0.001);
  const pStep = niceStep(pSpan * 1.3, width < 600 ? 4 : 6);
  const pMin = Math.max(0, Math.floor((pLo - pSpan * 0.1) / pStep) * pStep);
  const pMax = ceilTo(pHi + pSpan * 0.12, pStep);

  const m = { top: 28, right: showP && showV ? 70 : 24, bottom: 46, left: showV ? 64 : 70 };
  const W = width;
  const H = height;
  const iw = W - m.left - m.right;
  const ih = H - m.top - m.bottom;
  const X = (x: number) => m.left + (x / xMax) * iw;
  const YV = (y: number) => m.top + ih - (y / vMax) * ih;
  const YP = (y: number) => m.top + ih - ((y - pMin) / (pMax - pMin)) * ih;
  const path = (pts: XY[], Y: (y: number) => number) =>
    pts.map((p, i) => `${i ? "L" : "M"}${X(p.x).toFixed(1)} ${Y(p.y).toFixed(1)}`).join("");

  const unit = rel ? "× KG" : "kg";
  const pUnit = rel ? "W/kg" : "W";
  const fx = (x: number) => (rel ? fmt(x, xStep < 0.1 ? 2 : 1) : fmt(x, xStep < 1 ? 1 : 0));
  const fp = (y: number) => fmt(y, rel && pStep < 1 ? 1 : 0);
  const clipId = `clip-${items.map((i) => i.key).join("-")}`;

  const tip = (s: Series, p: Pt) =>
    `${s.item.name ? `${s.item.name}, ` : ""}${fmt(p.set.load, 1)} kg: ${fmt(p.set.best.v, 2)} m/s, ${fmt(p.set.best.mp, 0)} W.` +
    (onToggle && !s.item.muted ? " Anklicken, um den Satz ein- oder auszuschließen." : "");

  const dot = (s: Series, p: Pt, Y: (y: number) => number, opts: { hollow?: boolean; square?: boolean; color: string }): ReactNode => {
    const cx = X(p.x);
    const cy = Y(p.y);
    const clickable = !!onToggle && !s.item.muted;
    const style = {
      fill: opts.hollow ? C.paper : opts.color,
      stroke: opts.hollow ? C.ghost : C.paper,
      strokeWidth: 1.5,
    };
    return (
      <g
        key={`${s.item.key}-${opts.square ? "p" : "v"}-${p.set.id}`}
        style={{ cursor: clickable ? "pointer" : "default" }}
        onClick={() => clickable && onToggle!(p.set.id)}
      >
        {opts.square ? (
          <rect x={cx - 5} y={cy - 5} width={10} height={10} {...style} />
        ) : (
          <circle cx={cx} cy={cy} r={opts.hollow ? 5 : 6} {...style} />
        )}
        <title>{tip(s, p)}</title>
      </g>
    );
  };

  const mvts = [...new Set(all.filter((s) => !s.item.muted && s.mvt != null).map((s) => s.mvt!))];
  const primaryTicks = showV ? ticks(0, vMax, vStep) : ticks(pMin, pMax, pStep);
  const primaryY = showV ? YV : YP;

  return (
    <div ref={ref} className="chart">
      <svg width={W} height={H} role="img" aria-label="Profil-Diagramm">
        <defs>
          <clipPath id={clipId}>
            <rect x={m.left} y={m.top} width={iw} height={ih} />
          </clipPath>
        </defs>
        {/* Raster */}
        {primaryTicks.map((t) => (
          <line key={`gy${t}`} x1={m.left} x2={m.left + iw} y1={primaryY(t)} y2={primaryY(t)} stroke={C.rule} strokeDasharray="2 4" />
        ))}
        {ticks(0, xMax, xStep).map((t) => (
          <line key={`gx${t}`} x1={X(t)} x2={X(t)} y1={m.top} y2={m.top + ih} stroke={C.rule} strokeDasharray="2 4" />
        ))}
        {/* x-Achse */}
        <line x1={m.left} x2={m.left + iw} y1={m.top + ih} y2={m.top + ih} stroke={C.rule} />
        {ticks(0, xMax, xStep).map((t) => (
          <text key={`tx${t}`} x={X(t)} y={m.top + ih + 18} textAnchor="middle" className="tick">
            {fx(t)}
          </text>
        ))}
        <text x={m.left + iw / 2} y={H - 6} textAnchor="middle" className="axis-label">
          Last [{unit}]
        </text>
        {/* v-Achse */}
        {showV && (
          <g>
            {ticks(0, vMax, vStep).map((t) => (
              <text key={`tv${t}`} x={m.left - 8} y={YV(t) + 4} textAnchor="end" className="tick" fill={annotate ? C.blue : undefined}>
                {fmt(t, 1)}
              </text>
            ))}
            <text
              transform={`translate(16 ${m.top + ih / 2}) rotate(-90)`}
              textAnchor="middle"
              className="axis-label"
              fill={annotate ? C.blue : undefined}
            >
              {metricLabel} [m/s]
            </text>
          </g>
        )}
        {/* p-Achse */}
        {showP && (
          <g>
            {ticks(pMin, pMax, pStep).map((t) => {
              const right = showV;
              return (
                <text
                  key={`tp${t}`}
                  x={right ? m.left + iw + 8 : m.left - 8}
                  y={YP(t) + 4}
                  textAnchor={right ? "start" : "end"}
                  className="tick"
                  fill={annotate ? C.green : undefined}
                >
                  {fp(t)}
                </text>
              );
            })}
            <text
              transform={showV ? `translate(${W - 14} ${m.top + ih / 2}) rotate(90)` : `translate(16 ${m.top + ih / 2}) rotate(-90)`}
              textAnchor="middle"
              className="axis-label"
              fill={annotate ? C.green : undefined}
            >
              Mean Power [{pUnit}]
            </text>
          </g>
        )}

        <g clipPath={`url(#${clipId})`}>
          {/* Konfidenzband der Profilgeraden */}
          {showV &&
            all.map(
              (s) =>
                s.band.length > 0 && (
                  <path
                    key={`band-${s.item.key}`}
                    d={
                      s.band.map((b, i) => `${i ? "L" : "M"}${X(b.x)} ${YV(b.hi)}`).join("") +
                      [...s.band].reverse().map((b) => `L${X(b.x)} ${YV(b.lo)}`).join("") +
                      "Z"
                    }
                    fill={s.bandColor}
                    opacity={s.bandColor === s.item.vColor ? 0.12 : 0.22}
                  >
                    <title>{s.bandTitle}</title>
                  </path>
                ),
            )}
          {/* MVT-Linien */}
          {showV &&
            mvts.map((v) => (
              <g key={`mvt${v}`}>
                <line x1={m.left} x2={m.left + iw} y1={YV(v)} y2={YV(v)} stroke={C.red} strokeDasharray="5 4" />
                <text x={m.left + 6} y={YV(v) - 6} className="mvt-label">
                  Geschwindigkeit bei 1RM: {fmt(v, 2)} m/s
                </text>
              </g>
            ))}
          {showP &&
            all.map(
              (s) =>
                s.pCurve.length > 0 && (
                  <path
                    key={`pc-${s.item.key}`}
                    d={path(s.pCurve, YP)}
                    fill="none"
                    stroke={s.item.pColor}
                    strokeWidth={s.item.muted ? 1.25 : 2}
                    strokeDasharray={powerDash ?? (s.item.prof.pmax ? undefined : "4 4")}
                  />
                ),
            )}
          {showV &&
            all.map(
              (s) =>
                s.vLine.length > 0 && (
                  <path
                    key={`vl-${s.item.key}`}
                    d={path(s.vLine, YV)}
                    fill="none"
                    stroke={s.item.vColor}
                    strokeWidth={s.item.muted ? 1.5 : 2.5}
                  />
                ),
            )}
          {showV &&
            all.map(
              (s) =>
                !s.item.muted &&
                s.vExt.length + s.vZero.length > 0 && (
                  <path
                    key={`ve-${s.item.key}`}
                    d={(s.vExt.length ? path(s.vExt, YV) : "") + (s.vZero.length ? path(s.vZero, YV) : "")}
                    fill="none"
                    stroke={s.item.vColor}
                    strokeWidth={2}
                    strokeDasharray="6 5"
                  />
                ),
            )}
        </g>

        {showP && all.map((s) => s.pGhost.map((p) => dot(s, p, YP, { hollow: true, square: true, color: s.item.pColor })))}
        {showP && all.map((s) => s.pPts.map((p) => dot(s, p, YP, { square: true, color: s.item.pColor })))}
        {showV && all.map((s) => s.vGhost.map((p) => dot(s, p, YV, { hollow: true, color: s.item.vColor })))}
        {showV && all.map((s) => s.vPts.map((p) => dot(s, p, YV, { color: s.item.vColor })))}

        {showP &&
          all.map((s) => {
            if (s.item.muted || !s.pmax) return null;
            const cx = X(s.pmax.x);
            const cy = YP(s.pmax.y);
            if (cx > m.left + iw + 1 || cy < m.top - 1) return null;
            return (
              <g key={`pm-${s.item.key}`}>
                <path
                  d={`M${cx} ${cy - 8} L${cx + 8} ${cy} L${cx} ${cy + 8} L${cx - 8} ${cy} Z`}
                  fill={annotate ? C.ink : s.item.pColor}
                  stroke={C.paper}
                  strokeWidth={2}
                />
                {annotate && (
                  <text x={cx} y={cy - 14} textAnchor="middle" className="pmax-label">
                    Pmax {fp(s.pmax.y)} {pUnit}
                  </text>
                )}
                <title>{`${s.item.name ? `${s.item.name}, ` : ""}Pmax ${fmt(s.pmax.value, 0)} W bei ${fmt(s.pmax.load)} kg`}</title>
              </g>
            );
          })}
        {showV &&
          all.map((s) => {
            if (s.item.muted || !s.oneRm) return null;
            const cx = X(s.oneRm.x);
            const cy = YV(s.oneRm.y);
            return (
              <g key={`rm-${s.item.key}`}>
                <circle cx={cx} cy={cy} r={annotate ? 7 : 8} fill={annotate ? C.red : s.item.vColor} stroke={C.paper} strokeWidth={2} />
                {annotate && (
                  <text x={Math.min(cx, m.left + iw - 60)} y={cy + 28} textAnchor="middle" className="rm-label">
                    1RM ≈ {fmt(s.oneRm.value)} kg
                  </text>
                )}
                <title>{`${s.item.name ? `${s.item.name}, ` : ""}geschätztes 1RM ${fmt(s.oneRm.value)} kg`}</title>
              </g>
            );
          })}
        {showV &&
          all.map((s) => {
            if (s.item.muted || !s.v0) return null;
            const cx = X(s.v0.x);
            const cy = YV(s.v0.y);
            return (
              <g key={`v0-${s.item.key}`}>
                <circle cx={cx} cy={cy} r={6} fill={C.paper} stroke={s.item.vColor} strokeWidth={2.5} />
                {annotate && (
                  <text x={cx + 12} y={cy - 10} className="rm-label v0-label">
                    V0 ≈ {fmt(s.v0.y, 2)} m/s
                  </text>
                )}
                <title>{`${s.item.name ? `${s.item.name}, ` : ""}V0: Geschwindigkeit bei 0 kg Zusatzlast (extrapoliert) ${fmt(s.v0.y, 2)} m/s`}</title>
              </g>
            );
          })}
      </svg>
    </div>
  );
}
