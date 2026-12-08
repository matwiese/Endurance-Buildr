import { fmt, niceStep, ticks, type FvProfile } from "../engine";
import { Kpi } from "./components";
import { useWidth } from "./Chart";
import { C } from "./theme";

/** Kraft-Geschwindigkeits-Profil einer Person an einem Termin */
export function FvPanel({ fv, earlier }: { fv: FvProfile; earlier?: { label: string; fv: FvProfile } | null }) {
  const { f0, v0, pmax, sfv, bw, valid } = fv;
  const rel = (x: number | null) => (x != null && bw ? x / bw : null);
  return (
    <section className="panel">
      <div className="panel-head">
        <h2>Kraft-Geschwindigkeits-Profil</h2>
        <p className="hint">Kraft = (Last + Körpermassen-Anteil) · (g + a), gegen die Mean Velocity</p>
      </div>
      <div className="kpis">
        <Kpi label="F0" value={f0 != null ? fmt(f0, 0) : "–"} unit=" N" sub={rel(f0) != null ? `${fmt(rel(f0), 1)} N/kg` : " "} />
        <Kpi label="V0" value={v0 != null ? fmt(v0, 2) : "–"} unit=" m/s" sub=" " />
        <Kpi label="Pmax (F-v)" value={pmax != null ? fmt(pmax, 0) : "–"} unit=" W" sub={rel(pmax) != null ? `${fmt(rel(pmax), 1)} W/kg` : "F0 · V0 / 4"} />
        <Kpi label="Steigung S_FV" value={sfv != null ? fmt(sfv, 0) : "–"} unit=" N·s/m" sub={rel(sfv) != null ? `${fmt(rel(sfv), 1)} N·s/m/kg` : " "} />
        <Kpi label="R²" value={valid && fv.r2 != null ? fmt(fv.r2, 2) : "–"} sub={`${fv.points.length} Sätze`} />
      </div>
      {valid && <FvChart fv={fv} earlier={earlier} />}
      {fv.flags.length > 0 && (
        <ul className="flags">
          {fv.flags.map((f, i) => (
            <li key={i} className={`flag ${f.level}`}>
              {f.text}
            </li>
          ))}
        </ul>
      )}
      <p className="hint below">
        F0 ist die theoretische Maximalkraft bei Geschwindigkeit 0, V0 die theoretische Geschwindigkeit ohne Last. Eine flachere
        Steigung (kleinerer Betrag von S_FV) heißt: geschwindigkeitsbetontes Profil; eine steilere: kraftbetontes Profil. Vergleiche
        sind nur innerhalb derselben Übung sinnvoll.
      </p>
    </section>
  );
}

function FvChart({ fv, earlier }: { fv: FvProfile; earlier?: { label: string; fv: FvProfile } | null }) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const h = 300;
  const m = { l: 62, r: 16, t: 14, b: 42 };
  const all = [fv, ...(earlier?.fv.valid ? [earlier.fv] : [])];
  const vMax = Math.max(...all.map((p) => p.v0 ?? 0), ...fv.points.map((p) => p.v)) * 1.05;
  const fMax = Math.max(...all.map((p) => p.f0 ?? 0), ...fv.points.map((p) => p.force)) * 1.08;
  const vStep = niceStep(vMax, w < 600 ? 4 : 8);
  const fStep = niceStep(fMax, 6);
  const x = (v: number) => m.l + (v / (Math.ceil(vMax / vStep) * vStep)) * (w - m.l - m.r);
  const y = (f: number) => h - m.b - (f / (Math.ceil(fMax / fStep) * fStep)) * (h - m.t - m.b);
  const line = (p: FvProfile, color: string, dash?: string) =>
    p.f0 != null && p.v0 != null ? <line x1={x(0)} y1={y(p.f0)} x2={x(p.v0)} y2={y(0)} stroke={color} strokeWidth={2} strokeDasharray={dash} /> : null;
  return (
    <div ref={ref} className="fv-chart">
      <svg width={w} height={h} role="img" aria-label="Kraft-Geschwindigkeits-Diagramm">
        {ticks(0, Math.ceil(fMax / fStep) * fStep, fStep).map((t) => (
          <g key={`f${t}`}>
            <line x1={m.l} x2={w - m.r} y1={y(t)} y2={y(t)} stroke={C.rule} strokeDasharray="2 3" />
            <text x={m.l - 6} y={y(t) + 4} textAnchor="end" fontSize="11" fill={C.muted}>
              {fmt(t, 0)}
            </text>
          </g>
        ))}
        {ticks(0, Math.ceil(vMax / vStep) * vStep, vStep).map((t) => (
          <text key={`v${t}`} x={x(t)} y={h - m.b + 16} textAnchor="middle" fontSize="11" fill={C.muted}>
            {fmt(t, vStep < 0.1 ? 2 : 1)}
          </text>
        ))}
        <text x={(m.l + w - m.r) / 2} y={h - 6} textAnchor="middle" fontSize="12" fill={C.muted}>
          Mean Velocity [m/s]
        </text>
        <text transform={`translate(14 ${(h - m.b + m.t) / 2}) rotate(-90)`} textAnchor="middle" fontSize="12" fill={C.muted}>
          Kraft [N]
        </text>
        {earlier?.fv.valid && line(earlier.fv, C.ghost)}
        {line(fv, C.red, undefined)}
        {fv.points.map((p) => (
          <circle key={p.id} cx={x(p.v)} cy={y(p.force)} r={5} fill={C.red}>
            <title>{`${fmt(p.load)} kg: ${fmt(p.v, 2)} m/s, ${fmt(p.force, 0)} N`}</title>
          </circle>
        ))}
      </svg>
      {earlier?.fv.valid && <p className="hint">Grau: {earlier.label}</p>}
    </div>
  );
}
