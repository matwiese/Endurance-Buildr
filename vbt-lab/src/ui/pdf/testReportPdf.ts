/**
 * PDF-Bericht zum Profiltest (A4 hoch), erzeugt im Browser mit jsPDF.
 *
 * Aufbau je Person:
 *  1. Übersicht: Ergebnisse aller Übungen des Termins, Kernaussagen, Testablauf und Methode
 *  2. je Übung eine Seite: Kennwerte, Last-Geschwindigkeits-/Leistungsdiagramm mit 90-%-Band,
 *     Trainingslasten mit Zielgeschwindigkeit, Kraft-Geschwindigkeits-Profil, Sätze,
 *     Hinweise zu Datenqualität und Protokoll, Verlauf
 * Team-Bericht: Deckblatt mit allen Personen, danach die Seiten jeder Person.
 */
import type { jsPDF as JsPDF } from "jspdf";
import { bandHalfWidth, CV_LABEL, e1rmCv, fmt, fmtDate, isNum, niceStep, ticks, type E1rmCv, type FvProfile, type Profile } from "../../engine";
import type { AthleteReport, ExerciseReport, HistoryPoint, ReportContext } from "../reportData";

type Doc = JsPDF;
type AutoTable = (doc: Doc, options: Record<string, unknown>) => void;

const COL = {
  ink: "#16233F",
  blue: "#1D5DB8",
  red: "#D22630",
  green: "#1E8C4E",
  yellow: "#F0B323",
  muted: "#5F6B7E",
  rule: "#D3D9D6",
  ghost: "#A9B2BF",
  chalk: "#EEF1EF",
  white: "#FFFFFF",
};
const PAGE = { w: 210, h: 297, m: 14 };
const CONTENT_W = PAGE.w - 2 * PAGE.m;

/** Text für die Standardschrift (WinAnsi): Zeichen ohne Glyphe ersetzen */
export function pdfText(s: string): string {
  return s
    .replace(/[   ]/g, " ")
    .replace(/−/g, "-")
    .replace(/≈/g, "~")
    .replace(/≥/g, ">=")
    .replace(/≤/g, "<=")
    .replace(/→/g, "->")
    .replace(/✓/g, "")
    .replace(/Δ/g, "Diff. ")
    .replace(/[‘’]/g, "'")
    .replace(/[^\n\x20-\x7E -ÿ–—“”„•…€]/g, "");
}

const f = (x: number | null | undefined, d = 1) => pdfText(fmt(x, d));
const signed = (x: number, d = 1) => `${x >= 0 ? "+" : "-"}${f(Math.abs(x), d)}`;
const METRIC = { mv: "Mean Velocity", pv: "Peak Velocity", mpv: "Mean Propulsive Velocity" } as const;

const CV_COL = { good: COL.green, ok: "#B07A00", poor: COL.red } as const;
const CV_FILL = { good: COL.green, ok: COL.yellow, poor: COL.red } as const;
const cvText = (c: E1rmCv | null) => (c ? `${f(c.pct)} %` : "–");
const cvOf = (p: Profile) => e1rmCv(p);

/** Geschwindigkeitszonen (Mann, Richtwerte für die Mean Velocity) */
function zone(v: number | null): string {
  if (v == null) return "";
  if (v < 0.5) return "Maximalkraft";
  if (v < 0.75) return "Beschleunigungskraft";
  if (v < 1.0) return "Kraft-Schnelligkeit";
  if (v < 1.3) return "Schnellkraft";
  return "Startkraft";
}

class Writer {
  y = PAGE.m;
  constructor(
    public doc: Doc,
    public autoTable: AutoTable,
    public running: string,
  ) {}

  font(size: number, style: "normal" | "bold" = "normal", color = COL.ink) {
    this.doc.setFont("helvetica", style);
    this.doc.setFontSize(size);
    this.doc.setTextColor(color);
  }
  text(s: string, x: number, y: number, opt?: Parameters<Doc["text"]>[3]) {
    this.doc.text(pdfText(s), x, y, opt);
  }
  /** Mehrzeiliger Absatz, gibt die neue y-Position zurück */
  para(s: string, x: number, y: number, w: number, lh = 4) {
    const lines = this.doc.splitTextToSize(pdfText(s), w) as string[];
    lines.forEach((l, i) => this.doc.text(l, x, y + i * lh));
    return y + lines.length * lh;
  }
  newPage() {
    this.doc.addPage();
    this.y = PAGE.m;
    this.runningHeader();
  }
  /** Platz sicherstellen, sonst neue Seite */
  need(h: number) {
    if (this.y + h > PAGE.h - 16) this.newPage();
  }
  headerText() {
    this.font(7.5, "normal", COL.muted);
    this.text(this.running, PAGE.w - PAGE.m, 8, { align: "right" });
  }
  runningHeader() {
    this.headerText();
    this.y = 14;
  }
  section(title: string) {
    this.need(14);
    this.font(10.5, "bold", COL.ink);
    this.text(title, PAGE.m, this.y + 4);
    this.doc.setDrawColor(COL.ink);
    this.doc.setLineWidth(0.4);
    this.doc.line(PAGE.m, this.y + 6, PAGE.w - PAGE.m, this.y + 6);
    this.y += 9;
  }
  table(opts: { head: string[]; body: (string | number)[][]; x?: number; width?: number; cols?: Record<number, object>; fontSize?: number; startY?: number; pad?: number; cellColor?: (row: number, col: number) => string | undefined }) {
    const x = opts.x ?? PAGE.m;
    const width = opts.width ?? CONTENT_W;
    this.autoTable(this.doc, {
      head: [opts.head.map(pdfText)],
      body: opts.body.map((r) => r.map((c) => pdfText(String(c)))),
      startY: opts.startY ?? this.y,
      margin: { left: x, right: PAGE.w - x - width, top: 16, bottom: 16 },
      tableWidth: width,
      theme: "plain",
      styles: { font: "helvetica", fontSize: opts.fontSize ?? 8, cellPadding: { top: opts.pad ?? 1.1, bottom: opts.pad ?? 1.1, left: 1.5, right: 1.5 }, textColor: COL.ink, lineColor: COL.rule },
      headStyles: { fontStyle: "bold", textColor: COL.muted, fontSize: (opts.fontSize ?? 8) - 0.5, lineWidth: { bottom: 0.35 }, lineColor: COL.ink },
      bodyStyles: { lineWidth: { bottom: 0.1 } },
      columnStyles: opts.cols ?? {},
      didParseCell: (d: { section: string; row: { index: number }; column: { index: number }; cell: { styles: { textColor: unknown; fontStyle: string } } }) => {
        const c = d.section === "body" ? opts.cellColor?.(d.row.index, d.column.index) : undefined;
        if (c) {
          d.cell.styles.textColor = c;
          d.cell.styles.fontStyle = "bold";
        }
      },
      didDrawPage: (d: { pageNumber: number }) => {
        if (d.pageNumber > 1) this.headerText();
      },
    });
    return (this.doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY;
  }
  /** Kennwert-Kachel */
  kpi(x: number, y: number, w: number, label: string, value: string, unit: string, sub: string, color = COL.ink) {
    this.doc.setFillColor(COL.chalk);
    this.doc.roundedRect(x, y, w, 19, 1.5, 1.5, "F");
    this.font(7, "normal", COL.muted);
    this.text(label, x + 2.5, y + 4.5);
    this.font(14, "bold", color);
    this.text(value, x + 2.5, y + 11.5);
    if (value !== "–" && unit) {
      const vw = this.doc.getTextWidth(pdfText(value));
      this.font(8, "normal", COL.muted);
      this.text(unit, x + 3.2 + vw, y + 11.5);
    }
    this.font(6.5, "normal", COL.muted);
    const lines = pdfText(sub)
      .split("\n")
      .flatMap((part) => this.doc.splitTextToSize(part, w - 4) as string[]);
    this.doc.text(lines.slice(0, 2), x + 2.5, y + 15.3);
  }
  flags(items: { level: "warn" | "info"; text: string }[]) {
    for (const fl of items) {
      this.font(7.8, "normal", COL.ink);
      const lines = this.doc.splitTextToSize(pdfText(fl.text), CONTENT_W - 6) as string[];
      const h = lines.length * 3.6 + 2.4;
      this.need(h + 1);
      this.doc.setFillColor(COL.chalk);
      this.doc.rect(PAGE.m, this.y, CONTENT_W, h, "F");
      this.doc.setFillColor(fl.level === "warn" ? COL.yellow : COL.blue);
      this.doc.rect(PAGE.m, this.y, 1.2, h, "F");
      this.font(7.8, "normal", COL.ink);
      this.doc.text(lines, PAGE.m + 3.5, this.y + 3.8);
      this.y += h + 1.2;
    }
  }
}

/* ------------------------------------------------------------------ Diagramme */

function axisRange(max: number, n = 6) {
  const step = niceStep(max, n);
  const top = Math.ceil(max / step) * step;
  return { step, top };
}

/** Last-Geschwindigkeits- und Last-Leistungs-Diagramm */
function lvChart(w: Writer, ex: ExerciseReport, x: number, y: number, width: number, height: number) {
  const { doc } = w;
  const p = ex.profile;
  const m = { l: 13, r: 13, t: 5, b: 10 };
  const X0 = x + m.l;
  const X1 = x + width - m.r;
  const Y0 = y + height - m.b;
  const Y1 = y + m.t;
  const loads = p.all.map((s) => s.load);
  const xMaxData = Math.max(...loads, ex.e1rm ?? 0, ex.previous?.profile && ex.previous.profile.valid ? 0 : 0);
  const xr = axisRange(xMaxData * 1.06, width < 120 ? 5 : 9);
  const vs = p.all.map((s) => s.best.v);
  const vr = axisRange(Math.max(...vs, p.valid ? p.lin!.a * 0 : 0) * 1.12, 6);
  const powers = p.all.map((s) => s.best.mp).filter(isNum);
  const pr = powers.length ? axisRange(Math.max(...powers, p.pmax?.power ?? 0) * 1.15, 6) : null;
  const sx = (L: number) => X0 + (L / xr.top) * (X1 - X0);
  const sy = (v: number) => Y0 - (v / vr.top) * (Y0 - Y1);
  const sp = (P: number) => (pr ? Y0 - (P / pr.top) * (Y0 - Y1) : Y0);
  const inside = (v: number) => v >= 0 && v <= vr.top;

  // Raster und Achsen
  doc.setLineWidth(0.1);
  doc.setDrawColor(COL.rule);
  doc.setLineDashPattern([0.6, 0.8], 0);
  for (const t of ticks(0, vr.top, vr.step)) doc.line(X0, sy(t), X1, sy(t));
  for (const t of ticks(0, xr.top, xr.step)) doc.line(sx(t), Y0, sx(t), Y1);
  doc.setLineDashPattern([], 0);
  doc.setDrawColor(COL.ink);
  doc.setLineWidth(0.25);
  doc.line(X0, Y0, X1, Y0);
  w.font(6.5, "normal", COL.muted);
  for (const t of ticks(0, vr.top, vr.step)) w.text(f(t, vr.step < 0.1 ? 2 : 1), X0 - 1.2, sy(t) + 1, { align: "right" });
  for (const t of ticks(0, xr.top, xr.step)) w.text(f(t, 0), sx(t), Y0 + 3.6, { align: "center" });
  if (pr) for (const t of ticks(0, pr.top, pr.step)) w.text(f(t, 0), X1 + 1.2, sp(t) + 1);
  w.font(7, "normal", COL.muted);
  w.text("Last [kg]", (X0 + X1) / 2, y + height - 1.5, { align: "center" });
  w.text(`${METRIC[p.metric]} [m/s]`, x + 4, (Y0 + Y1) / 2, { angle: 90, align: "center" });
  if (pr) w.text("Mean Power [W]", x + width + 4.5, (Y0 + Y1) / 2, { angle: 90, align: "center" });

  // Korridor der 1RM-Unsicherheit (CV), sonst 90-%-Band der Geraden
  const cv = cvOf(p);
  if (cv && ex.e1rm && p.minL != null) {
    const a = Math.max(0, p.minL * 0.85);
    const b = Math.min(xr.top, ex.e1rm + cv.kg);
    const v = (L: number) => p.lin!.a + p.lin!.b * L;
    const poly: [number, number][] = [
      [sx(a), sy(Math.min(vr.top, v(a) + cv.dv))],
      [sx(b), sy(Math.max(0, v(b) + cv.dv))],
      [sx(b), sy(Math.max(0, v(b) - cv.dv))],
      [sx(a), sy(Math.min(vr.top, v(a) - cv.dv))],
    ];
    const seg = poly.slice(1).map((pt, i) => [pt[0] - poly[i][0], pt[1] - poly[i][1]]);
    doc.saveGraphicsState();
    doc.setGState(new (doc as unknown as { GState: new (o: object) => unknown }).GState({ opacity: 0.25 }));
    doc.setFillColor(CV_FILL[cv.level]);
    doc.lines(seg, poly[0][0], poly[0][1], [1, 1], "F", true);
    doc.restoreGraphicsState();
  } else if (p.valid && p.lin!.s != null) {
    const a = Math.max(0, (p.minL ?? 0) * 0.85);
    const b = Math.min(xr.top, ex.e1rm ?? p.maxL ?? xr.top);
    const n = 30;
    const up: [number, number][] = [];
    const lo: [number, number][] = [];
    for (let i = 0; i <= n; i++) {
      const L = a + ((b - a) * i) / n;
      const v = p.lin!.a + p.lin!.b * L;
      const hw = bandHalfWidth(p.lin!, L) ?? 0;
      up.push([sx(L), sy(Math.min(vr.top, v + hw))]);
      lo.push([sx(L), sy(Math.max(0, v - hw))]);
    }
    const poly = [...up, ...lo.reverse()];
    const seg = poly.slice(1).map((pt, i) => [pt[0] - poly[i][0], pt[1] - poly[i][1]]);
    doc.saveGraphicsState();
    doc.setGState(new (doc as unknown as { GState: new (o: object) => unknown }).GState({ opacity: 0.16 }));
    doc.setFillColor(COL.blue);
    doc.lines(seg, poly[0][0], poly[0][1], [1, 1], "F", true);
    doc.restoreGraphicsState();
  }

  // früherer Test (grau)
  const prev = ex.previous?.profile;
  if (prev?.valid) {
    const L1 = Math.min(xr.top, ...[prev.e1rm?.x ?? prev.maxL ?? 0].filter((v) => v > 0));
    const lv = (L: number) => prev.lin!.a + prev.lin!.b * L;
    doc.setDrawColor(COL.ghost);
    doc.setLineWidth(0.35);
    const a = prev.minL ?? 0;
    if (inside(lv(a)) && inside(lv(L1))) doc.line(sx(a), sy(lv(a)), sx(L1), sy(lv(L1)));
  }

  // Gerade: gemessener Bereich durchgezogen, Verlängerung bis 1RM gestrichelt
  if (p.valid) {
    const lv = (L: number) => p.lin!.a + p.lin!.b * L;
    doc.setDrawColor(COL.blue);
    doc.setLineWidth(0.5);
    doc.line(sx(p.minL!), sy(lv(p.minL!)), sx(p.maxL!), sy(lv(p.maxL!)));
    // Verlängerung bis 0 kg Zusatzlast (V0)
    if (p.minL! > 0 && inside(lv(0))) {
      doc.setLineDashPattern([1.2, 1], 0);
      doc.line(sx(0), sy(lv(0)), sx(p.minL!), sy(lv(p.minL!)));
      doc.setLineDashPattern([], 0);
    }
    if (ex.e1rm && ex.e1rm > p.maxL! && ex.e1rm <= xr.top) {
      doc.setLineDashPattern([1.2, 1], 0);
      doc.line(sx(p.maxL!), sy(lv(p.maxL!)), sx(ex.e1rm), sy(lv(ex.e1rm)));
      doc.setLineDashPattern([], 0);
    }
  }
  // Geschwindigkeit bei 1RM
  if (p.mvt != null && inside(p.mvt)) {
    doc.setDrawColor(COL.red);
    doc.setLineWidth(0.25);
    doc.setLineDashPattern([0.8, 0.8], 0);
    doc.line(X0, sy(p.mvt), X1, sy(p.mvt));
    doc.setLineDashPattern([], 0);
    w.font(6.5, "normal", COL.red);
    w.text(`v bei 1RM ${f(p.mvt, 2)} m/s`, X0 + 1, sy(p.mvt) - 1);
  }

  // Leistung: Parabel und Punkte
  if (pr && p.quad && p.quad.c2 < 0) {
    const q = p.quad;
    const a = Math.max(0, (p.minL ?? 0) * 0.9);
    const b = Math.min(xr.top, (p.maxL ?? 0) * 1.05);
    doc.setDrawColor(COL.green);
    doc.setLineWidth(0.4);
    let last: [number, number] | null = null;
    for (let i = 0; i <= 40; i++) {
      const L = a + ((b - a) * i) / 40;
      const P = q.c0 + q.c1 * L + q.c2 * L * L;
      const pt: [number, number] = [sx(L), sp(Math.max(0, Math.min(pr.top, P)))];
      if (last) doc.line(last[0], last[1], pt[0], pt[1]);
      last = pt;
    }
  }
  if (pr)
    for (const s of p.all) {
      if (!isNum(s.best.mp)) continue;
      const off = p.exc.includes(s);
      doc.setFillColor(off ? COL.ghost : COL.green);
      doc.rect(sx(s.load) - 0.9, sp(s.best.mp) - 0.9, 1.8, 1.8, "F");
    }
  if (pr && p.pmax && p.pmax.load <= xr.top) {
    const cx = sx(p.pmax.load);
    const cy = sp(p.pmax.power);
    doc.setFillColor(COL.ink);
    doc.lines([[1.4, 1.4], [-1.4, 1.4], [-1.4, -1.4], [1.4, -1.4]], cx, cy - 1.4, [1, 1], "F", true);
    w.font(6.5, "bold", COL.ink);
    w.text(`Pmax ${f(p.pmax.power, 0)} W`, cx, cy - 2.6, { align: "center" });
  }

  // Geschwindigkeits-Punkte (ausgeschlossene hohl)
  for (const s of p.all) {
    const off = p.exc.includes(s);
    if (!inside(s.best.v)) continue;
    if (off) {
      doc.setDrawColor(COL.ghost);
      doc.setLineWidth(0.3);
      doc.circle(sx(s.load), sy(s.best.v), 1.1, "S");
    } else {
      doc.setFillColor(COL.blue);
      doc.circle(sx(s.load), sy(s.best.v), 1.1, "F");
    }
  }
  // V0 bei 0 kg
  if (p.valid && inside(p.lin!.a)) {
    doc.setFillColor(COL.white);
    doc.setDrawColor(COL.blue);
    doc.setLineWidth(0.45);
    doc.circle(sx(0), sy(p.lin!.a), 1.3, "FD");
    w.font(7, "bold", COL.blue);
    w.text(`V0 ${f(p.lin!.a, 2)} m/s`, sx(0) + 2.5, sy(p.lin!.a) - 1.8);
  }
  // 1RM
  if (ex.e1rm && p.mvt != null && ex.e1rm <= xr.top) {
    doc.setFillColor(COL.red);
    doc.circle(sx(ex.e1rm), sy(p.mvt), 1.3, "F");
    w.font(7, "bold", COL.red);
    w.text(`1RM ${f(ex.e1rm)} kg`, sx(ex.e1rm), sy(p.mvt) + 4, { align: "center" });
  }
  // gemessenes Maximum
  if (ex.top?.single && inside(ex.top.v)) {
    doc.setDrawColor(COL.ink);
    doc.setLineWidth(0.35);
    doc.circle(sx(ex.top.load), sy(ex.top.v), 1.9, "S");
  }

  // Legende
  w.font(6.5, "normal", COL.muted);
  let lx = X0;
  const ly = y + 1;
  const item = (draw: () => void, label: string) => {
    draw();
    w.text(label, lx + 3.2, ly + 1);
    lx += 4.5 + doc.getTextWidth(pdfText(label)) + 3;
  };
  item(() => {
    doc.setFillColor(COL.blue);
    doc.circle(lx + 1, ly, 0.9, "F");
  }, "Geschwindigkeit");
  item(() => {
    doc.saveGraphicsState();
    doc.setGState(new (doc as unknown as { GState: new (o: object) => unknown }).GState({ opacity: cv ? 0.4 : 0.25 }));
    doc.setFillColor(cv ? CV_FILL[cv.level] : COL.blue);
    doc.rect(lx, ly - 1, 2.4, 2, "F");
    doc.restoreGraphicsState();
  }, cv ? `Unsicherheit 1RM ± ${f(cv.kg)} kg (CV ${f(cv.pct)} %)` : "90-%-Band");
  if (pr)
    item(() => {
      doc.setFillColor(COL.green);
      doc.rect(lx + 0.2, ly - 0.9, 1.8, 1.8, "F");
    }, "Mean Power");
  if (prev?.valid)
    item(() => {
      doc.setDrawColor(COL.ghost);
      doc.setLineWidth(0.4);
      doc.line(lx, ly, lx + 2.6, ly);
    }, `Test ${fmtDate(ex.previous!.date)}`);
  if (ex.top?.single)
    item(() => {
      doc.setDrawColor(COL.ink);
      doc.setLineWidth(0.3);
      doc.circle(lx + 1, ly, 1, "S");
    }, "gemessenes Maximum");
}

/** Kraft-Geschwindigkeits-Diagramm */
function fvChart(w: Writer, fv: FvProfile, prev: FvProfile | null, x: number, y: number, width: number, height: number) {
  const { doc } = w;
  const m = { l: 12, r: 3, t: 3, b: 9 };
  const X0 = x + m.l;
  const X1 = x + width - m.r;
  const Y0 = y + height - m.b;
  const Y1 = y + m.t;
  const all = [fv, ...(prev?.valid ? [prev] : [])];
  const vr = axisRange(Math.max(...all.map((p) => p.v0 ?? 0), ...fv.points.map((p) => p.v)) * 1.05, 5);
  const fr = axisRange(Math.max(...all.map((p) => p.f0 ?? 0), ...fv.points.map((p) => p.force)) * 1.08, 5);
  const sx = (v: number) => X0 + (v / vr.top) * (X1 - X0);
  const sy = (F: number) => Y0 - (F / fr.top) * (Y0 - Y1);
  doc.setLineWidth(0.1);
  doc.setDrawColor(COL.rule);
  doc.setLineDashPattern([0.6, 0.8], 0);
  for (const t of ticks(0, fr.top, fr.step)) doc.line(X0, sy(t), X1, sy(t));
  doc.setLineDashPattern([], 0);
  doc.setDrawColor(COL.ink);
  doc.setLineWidth(0.25);
  doc.line(X0, Y0, X1, Y0);
  w.font(6, "normal", COL.muted);
  for (const t of ticks(0, fr.top, fr.step)) w.text(f(t, 0), X0 - 1, sy(t) + 1, { align: "right" });
  for (const t of ticks(0, vr.top, vr.step)) w.text(f(t, vr.step < 0.1 ? 2 : 1), sx(t), Y0 + 3.3, { align: "center" });
  w.font(6.5, "normal", COL.muted);
  w.text("Mean Velocity [m/s]", (X0 + X1) / 2, y + height - 1, { align: "center" });
  w.text("Kraft [N]", x + 2, (Y0 + Y1) / 2, { angle: 90, align: "center" });
  const line = (p: FvProfile, color: string, lw: number) => {
    if (p.f0 == null || p.v0 == null) return;
    doc.setDrawColor(color);
    doc.setLineWidth(lw);
    doc.line(sx(0), sy(p.f0), sx(p.v0), sy(0));
  };
  if (prev?.valid) line(prev, COL.ghost, 0.35);
  line(fv, COL.red, 0.5);
  doc.setFillColor(COL.red);
  for (const pt of fv.points) doc.circle(sx(pt.v), sy(pt.force), 0.9, "F");
}

/* ------------------------------------------------------------------ Seiten */

function qualityLabel(ex: ExerciseReport) {
  const warns = ex.profile.flags.filter((x) => x.level === "warn").length + ex.protocol.filter((x) => x.level === "warn").length;
  return warns ? `${warns} Warnung${warns > 1 ? "en" : ""}` : "ok";
}

function overviewPage(w: Writer, r: AthleteReport, ctx: ReportContext, created: string) {
  const { doc } = w;
  // Kopfband
  doc.setFillColor(COL.ink);
  doc.rect(0, 0, PAGE.w, 26, "F");
  w.font(7.5, "bold", "#B9C3D6");
  w.text("PROFILTEST", PAGE.m, 9);
  w.font(15, "bold", COL.white);
  w.text("Last-Geschwindigkeits- und Kraftprofil", PAGE.m, 17);
  w.font(9, "normal", "#DCE3EE");
  w.text(`Testtermin ${fmtDate(r.date)}`, PAGE.w - PAGE.m, 17, { align: "right" });
  w.y = 36;
  w.font(20, "bold", COL.ink);
  w.text(r.athlete, PAGE.m, w.y);
  w.font(8.5, "normal", COL.muted);
  const meta = [
    r.bw ? `Körpergewicht ${f(r.bw)} kg` : "Körpergewicht nicht erfasst",
    `${r.exercises.length} Übung${r.exercises.length === 1 ? "" : "en"}`,
    `erstellt am ${created}${ctx.author ? ` von ${ctx.author}` : ""}`,
  ].join("  ·  ");
  w.text(meta, PAGE.m, w.y + 6);
  w.y += 13;

  // Ergebnisse auf einen Blick
  w.section("Ergebnisse auf einen Blick");
  w.y = w.table({
    head: ["Übung", "1RM [kg]", "90 %", "gemessen", "1RM/KG", "Diff. 1RM", "V0 [m/s]", "Pmax [W]", "W/kg", "F0 [N/kg]", "CV 1RM", "Daten"],
    body: r.exercises.map((ex) => [
      ex.exercise + (ex.isTest ? "" : " (Training)"),
      f(ex.e1rm),
      ex.e1rm && ex.profile.e1rm?.lo != null ? `${f(ex.profile.e1rm.lo, 0)}–${f(ex.profile.e1rm.hi, 0)}` : "–",
      ex.top?.single ? f(ex.top.load) : "–",
      ex.e1rm && r.bw ? f(ex.e1rm / r.bw, 2) : "–",
      ex.change ? `${signed(ex.change.pct)} %${ex.change.clear ? " *" : ""}` : "–",
      ex.profile.valid ? f(ex.profile.lin!.a, 2) : "–",
      ex.profile.pmax ? f(ex.profile.pmax.power, 0) : "–",
      ex.profile.pmax && r.bw ? f(ex.profile.pmax.power / r.bw, 1) : "–",
      ex.fv.f0 != null && r.bw ? f(ex.fv.f0 / r.bw, 1) : "–",
      cvText(cvOf(ex.profile)),
      qualityLabel(ex),
    ]),
    cellColor: (row, col) => {
      const c = col === 10 ? cvOf(r.exercises[row].profile) : null;
      return c ? CV_COL[c.level] : undefined;
    },
    cols: { 0: { fontStyle: "bold", cellWidth: 34 }, 1: { halign: "right", fontStyle: "bold" }, ...Object.fromEntries([2, 3, 4, 5, 6, 7, 8, 9, 10].map((i) => [i, { halign: "right" }])) },
    fontSize: 7.8,
  });
  w.font(6.5, "normal", COL.muted);
  w.text("* Veränderung größer als die gemeinsame Messunsicherheit beider Tests (90 %).  gemessen = schwerste bewältigte Einzelwiederholung.", PAGE.m, w.y + 3.5);
  w.y += 8;

  // Kernaussagen
  w.section("Kernaussagen");
  w.font(8.3, "normal", COL.ink);
  for (const ex of r.exercises) {
    const parts: string[] = [];
    if (ex.e1rm)
      parts.push(
        `geschätztes 1RM ${f(ex.e1rm)} kg${ex.profile.e1rm?.lo != null ? ` (90 %: ${f(ex.profile.e1rm.lo, 0)}–${f(ex.profile.e1rm.hi, 0)} kg)` : ""} bei ${f(ex.settings.mvt, 2)} m/s${ex.settings.mvtSource === "athlete" ? " (individuell)" : ""}` +
          (cvOf(ex.profile) ? `, Unsicherheit ± ${f(cvOf(ex.profile)!.kg)} kg (CV ${f(cvOf(ex.profile)!.pct)} %, ${CV_LABEL[cvOf(ex.profile)!.level]})` : ""),
      );
    else if (ex.settings.mvt == null) parts.push("keine 1RM-Schätzung (für diese Übung ist keine Geschwindigkeit bei 1RM hinterlegt)");
    else parts.push("keine verlässliche 1RM-Schätzung möglich");
    if (ex.top?.single) parts.push(`gemessenes Maximum ${f(ex.top.load)} kg mit ${f(ex.top.v, 2)} m/s`);
    if (ex.accuracy?.errPct != null) parts.push(`Schätzung nur aus den Mehrfach-Sätzen ${signed(ex.accuracy.errPct)} % zum Maximum`);
    if (ex.change)
      parts.push(`${signed(ex.change.pct)} % zum Test vom ${fmtDate(ex.previous!.date)} (${ex.change.clear ? "deutliche Veränderung" : "innerhalb der Messunsicherheit"})`);
    if (ex.profile.pmax) parts.push(`Pmax ${f(ex.profile.pmax.power, 0)} W bei ${f(ex.profile.pmax.load)} kg`);
    w.need(9);
    doc.setFillColor(COL.blue);
    doc.circle(PAGE.m + 1, w.y - 1, 0.7, "F");
    w.font(8.3, "bold", COL.ink);
    const head = `${ex.exercise}: `;
    w.text(head, PAGE.m + 3.5, w.y);
    const hw = doc.getTextWidth(pdfText(head));
    w.font(8.3, "normal", COL.ink);
    const lines = doc.splitTextToSize(pdfText(parts.join("; ") + "."), CONTENT_W - 3.5 - hw) as string[];
    doc.text(lines[0], PAGE.m + 3.5 + hw, w.y);
    let yy = w.y + 4;
    if (lines.length > 1) yy = w.para(lines.slice(1).join(" "), PAGE.m + 3.5, w.y + 4, CONTENT_W - 3.5);
    w.y = yy + 1.5;
  }
  w.y += 2;

  developmentSummary(w, r);

  // Testablauf und Methode
  w.section("Testablauf und Auswertung");
  w.font(7.8, "normal", COL.ink);
  const method = [
    ctx.protocolText + ".",
    `Je Satz zählt die schnellste Wiederholung mit ausreichendem Bewegungsweg. Profilgerade: ${ctx.fitModel}; das 1RM ist die Last, bei der die Gerade die Geschwindigkeit bei 1RM erreicht, mit 90-%-Intervall (Delta-Methode).`,
    `V0 ist die Geschwindigkeit der Profilgeraden bei 0 kg Zusatzlast (nur der eigene Körper wird bewegt), linear extrapoliert von der leichtesten Last; L0 die Last bei Geschwindigkeit 0. Zum Vergleich mit dem Squat Jump: V0 aus der Mean Velocity entspricht der mittleren Geschwindigkeit der Streckphase, also etwa der halben Absprunggeschwindigkeit (Samozino); bei einer Kniebeuge ohne Absprung liegt sie wegen des Abbremsens am Ende etwas tiefer.`,
    `Unsicherheit des 1RM (CV): Standardfehler der Schätzung in kg und in % des 1RM, wie bei GymAware „± kg“. Der farbige Korridor um die Gerade schneidet die Geschwindigkeit bei 1RM genau bei 1RM ± Standardfehler; grün bis 2,5 %, gelb bis 5 %, rot darüber (Richtwerte).`,
    "Pmax aus einer Parabel durch die Mean Power über der Last. Kraft-Geschwindigkeits-Profil: Kraft = (Last + Körpermassen-Anteil) · (g + a) gegen die Mean Velocity; F0 und V0 sind die Achsenabschnitte, Pmax = F0 · V0 / 4.",
    "Geschwindigkeiten bei 1RM: " +
      r.exercises
        .map(
          (ex) =>
            `${ex.exercise} ${f(ex.settings.mvt, 2)} m/s (${ex.settings.mvtSource === "athlete" ? "individuell" : ex.settings.mvtSource === "exercise" ? "für die Übung festgelegt" : "Standard"}, ${METRIC[ex.settings.metric]})`,
        )
        .join("; ") +
      ".",
  ];
  for (const s of method) w.y = w.para(s, PAGE.m, w.y, CONTENT_W, 3.6) + 1.5;
}

function exercisePage(w: Writer, r: AthleteReport, ex: ExerciseReport, ctx: ReportContext) {
  const { doc } = w;
  w.newPage();
  const p = ex.profile;
  // Titel
  w.font(16, "bold", COL.ink);
  w.text(ex.exercise, PAGE.m, w.y + 5);
  const tw = doc.getTextWidth(pdfText(ex.exercise));
  w.font(9, "normal", COL.muted);
  w.text(`${fmtDate(ex.date)}  ·  ${ex.isTest ? "Profiltest" : "Trainingseinheit"}  ·  ${METRIC[ex.settings.metric]}`, PAGE.m + tw + 4, w.y + 5);
  w.y += 10;

  // Kennwerte
  const kw = (CONTENT_W - 5 * 2) / 6;
  const ky = w.y;
  const e = p.e1rm;
  const cv1 = cvOf(p);
  w.kpi(
    PAGE.m,
    ky,
    kw,
    "Geschätztes 1RM",
    f(ex.e1rm),
    "kg",
    ex.e1rm && cv1 ? `± ${f(cv1.kg)} kg · CV ${f(cv1.pct)} %` + (e?.lo != null ? `\n90 %: ${f(e.lo, 0)}–${f(e.hi, 0)} kg` : "") : ex.e1rm && e?.lo != null ? `90 %: ${f(e.lo, 0)}–${f(e.hi, 0)} kg` : "ohne Intervall",
    COL.ink,
  );
  if (cv1) {
    doc.setFillColor(CV_FILL[cv1.level]);
    doc.circle(PAGE.m + kw - 3, ky + 3.6, 1.2, "F");
  }
  w.kpi(
    PAGE.m + (kw + 2),
    ky,
    kw,
    "Gemessenes Maximum",
    ex.top?.single ? f(ex.top.load) : "–",
    "kg",
    ex.top?.single ? `mit ${f(ex.top.v, 2)} m/s${ex.e1rm ? `; Schätzung ${signed((ex.e1rm / ex.top.load - 1) * 100)} %` : ""}` : "keine Einzelwiederholung",
  );
  w.kpi(
    PAGE.m + 2 * (kw + 2),
    ky,
    kw,
    "v bei 1RM",
    f(ex.settings.mvt, 2),
    "m/s",
    ex.settings.mvtSource === "athlete" ? "individuell" : ex.settings.mvtSource === "exercise" ? "für die Übung festgelegt" : "Standard der Übung",
  );
  w.kpi(
    PAGE.m + 3 * (kw + 2),
    ky,
    kw,
    "V0 · v bei 0 kg",
    p.valid ? f(p.lin!.a, 2) : "–",
    "m/s",
    p.valid ? `extrapoliert ab ${f(p.minL, 0)} kg${ex.l0 ? `\nL0 ${f(ex.l0, 0)} kg` : ""}` : " ",
    COL.blue,
  );
  w.kpi(
    PAGE.m + 4 * (kw + 2),
    ky,
    kw,
    "Pmax",
    p.pmax ? f(p.pmax.power, 0) : "–",
    "W",
    p.pmax ? `${r.bw ? `${f(p.pmax.power / r.bw, 1)} W/kg · ` : ""}bei ${f(p.pmax.load)} kg${p.pmax.inRange ? "" : " (extrapoliert)"}` : "nicht bestimmbar",
  );
  w.kpi(
    PAGE.m + 5 * (kw + 2),
    ky,
    kw,
    "Profilgüte R²",
    p.valid && p.lin!.r2 != null ? f(p.lin!.r2, 3) : "–",
    "",
    p.valid && p.lin!.s != null ? `${p.nLoads} Lasten · SEE ${f(p.lin!.s, 3)} m/s` : `${p.nLoads} Lasten`,
    p.valid && p.lin!.r2 != null && p.lin!.r2 < 0.9 ? COL.red : COL.ink,
  );
  w.y = ky + 23;

  // Diagramm
  lvChart(w, ex, PAGE.m, w.y, CONTENT_W, 72);
  w.y += 75;
  if (p.valid) {
    w.font(7.5, "normal", COL.muted);
    w.text(
      `Profilgerade: v = ${f(p.lin!.a, 3)} ${p.lin!.b < 0 ? "-" : "+"} ${f(Math.abs(p.lin!.b), 5)} · Last   (Steigung ${f(p.lin!.b * 100, 3)} m/s je 100 kg)`,
      PAGE.m,
      w.y,
    );
    w.y += 5;
  }

  // Trainingslasten | Kraft-Geschwindigkeit
  const colW = (CONTENT_W - 6) / 2;
  const startY = w.y;
  w.section("Trainingslasten aus dem Profil");
  let leftEnd = w.y;
  if (ex.loads.length) {
    const showZone = ex.settings.metric !== "pv";
    leftEnd = w.table({
      head: ["% 1RM", "Last [kg]", "v 1. Wdh [m/s]", ...(showZone ? ["Zone (Richtwert)"] : [])],
      body: ex.loads.map((l) => [`${l.pct} %`, f(l.load), f(l.v, 2), ...(showZone ? [zone(l.v)] : [])]),
      width: colW,
      cols: { 0: { halign: "right" }, 1: { halign: "right", fontStyle: "bold" }, 2: { halign: "right" } },
      fontSize: 7.5,
      pad: 0.75,
    });
    w.font(6, "normal", COL.muted);
    w.text(`Lasten gerundet auf ${f(ctx.roundStep, ctx.roundStep % 1 ? 1 : 0)} kg; Zonen nach Mann (Mean Velocity).`, PAGE.m, leftEnd + 3);
    leftEnd += 5;
  } else {
    w.font(7.8, "normal", COL.muted);
    w.text("Ohne 1RM-Schätzung keine Trainingslasten.", PAGE.m, w.y + 3);
    leftEnd = w.y + 6;
  }
  // rechte Spalte: F-v
  const rx = PAGE.m + colW + 6;
  w.font(10.5, "bold", COL.ink);
  // Überschrift wurde durch section über die ganze Breite gezogen; Titel rechts ergänzen
  w.text("Kraft-Geschwindigkeits-Profil", rx, startY + 4);
  let ry = startY + 9;
  const fv = ex.fv;
  if (fv.valid) {
    fvChart(w, fv, ex.previous ? null : null, rx, ry, colW, 40);
    ry += 42;
    const rel = (x: number | null) => (x != null && r.bw ? x / r.bw : null);
    ry = w.table({
      head: ["Kennwert", "absolut", "pro kg KG"],
      body: [
        ["F0", `${f(fv.f0, 0)} N`, rel(fv.f0) != null ? `${f(rel(fv.f0), 1)} N/kg` : "–"],
        ["V0", `${f(fv.v0, 2)} m/s`, ""],
        ["Pmax (F0·V0/4)", `${f(fv.pmax, 0)} W`, rel(fv.pmax) != null ? `${f(rel(fv.pmax), 1)} W/kg` : "–"],
        ["Steigung S_FV", `${f(fv.sfv, 0)} N·s/m`, rel(fv.sfv) != null ? `${f(rel(fv.sfv), 1)} N·s/m/kg` : "–"],
      ],
      x: rx,
      width: colW,
      startY: ry,
      cols: { 1: { halign: "right" }, 2: { halign: "right" } },
      fontSize: 7.5,
    });
    w.font(6, "normal", COL.muted);
    w.para(
      `Kraft inkl. ${f(fv.bodyFactor * 100, 0)} % der Körpermasse${fv.usesMeanForce ? ", Beschleunigung aus der Mean Force" : ", ohne Mean Force (nur m · g)"}.`,
      rx,
      ry + 3,
      colW,
      2.8,
    );
    ry += 7;
  } else {
    w.font(7.8, "normal", COL.muted);
    w.text("Kein Kraft-Geschwindigkeits-Profil bestimmbar.", rx, ry + 3);
    ry += 6;
  }
  w.y = Math.max(leftEnd, ry) + 3;

  // Sätze
  w.section("Gewertete Sätze");
  w.y = w.table({
    head: ["Last [kg]", "% 1RM", "Wdh", "gewertete Wdh", "v [m/s]", "Weg [cm]", "Mean Power [W]", "Mean Force [N]", "gewertet"],
    body: p.all.map((s) => [
      f(s.load, 1),
      ex.e1rm ? `${f((s.load / ex.e1rm) * 100, 0)} %` : "–",
      String(s.reps.length),
      `Nr. ${s.best.rep}${s.fastestDropped ? " (schnellste zu kurz)" : ""}`,
      f(s.best.v, 2),
      f(s.best.rom, 1),
      f(s.best.mp, 0),
      f(s.best.mf, 0),
      p.exc.includes(s) ? "nein (ausgeschlossen)" : "ja",
    ]),
    cols: Object.fromEntries([0, 1, 2, 4, 5, 6, 7].map((i) => [i, { halign: "right" }])),
    fontSize: 7.3,
    pad: p.all.length > 8 ? 0.7 : 1,
  });
  w.y += 4;

  // Hinweise
  const notes = [...p.flags.filter((x) => x.level === "warn"), ...ex.protocol, ...p.flags.filter((x) => x.level === "info"), ...fv.flags.filter((x) => x.level === "warn")];
  if (ex.accuracy?.predicted != null)
    notes.unshift({
      level: "info",
      text: `Genauigkeit: Nur aus den Sätzen mit mehreren Wiederholungen (${ex.accuracy.nLoads} Lasten) geschätzt ergibt sich ein 1RM von ${f(ex.accuracy.predicted)} kg${ex.accuracy.predictedLo != null ? ` (90 %: ${f(ex.accuracy.predictedLo, 0)}–${f(ex.accuracy.predictedHi, 0)} kg)` : ""}, ${signed(ex.accuracy.errPct!)} % zum gemessenen Maximum von ${f(ex.accuracy.measured)} kg.`,
    });
  if (notes.length) {
    w.need(26);
    w.section("Hinweise zu Datenqualität und Ablauf");
    w.flags(notes);
    w.y += 2;
  }

}

/* ------------------------------------------------------------------ Entwicklung */

const dShort = (d: string) => `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(2, 4)}`;
const dayNo = (d: string) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)) / 864e5;
const pctCh = (a: number | null, b: number | null) => (a != null && b != null && b !== 0 ? ((a - b) / Math.abs(b)) * 100 : null);
/** Farbe von hell (alt) nach kräftig (neu) */
function shade(i: number, n: number) {
  const t = n <= 1 ? 1 : i / (n - 1);
  const from = [0xc3, 0xcf, 0xe2];
  const to = [0x1d, 0x5d, 0xb8];
  return "#" + from.map((c, k) => Math.round(c + (to[k] - c) * t).toString(16).padStart(2, "0")).join("");
}

interface TrendPoint {
  date: string;
  y: number | null;
  lo?: number | null;
  hi?: number | null;
  /** zweiter Wert, z. B. gemessenes Maximum */
  y2?: number | null;
}

/** Verlauf eines Kennwerts über die Zeit (Datum proportional auf der x-Achse) */
function trendChart(
  w: Writer,
  pts: TrendPoint[],
  x: number,
  y: number,
  width: number,
  height: number,
  opt: { title: string; unit: string; d: number; color?: string; y2Label?: string; labels?: boolean },
) {
  const { doc } = w;
  const color = opt.color ?? COL.blue;
  const m = { l: 11, r: 4, t: 7, b: 8 };
  const X0 = x + m.l;
  const X1 = x + width - m.r;
  const Y0 = y + height - m.b;
  const Y1 = y + m.t;
  // Titel
  w.font(8, "bold", COL.ink);
  w.text(opt.title, x, y + 3);
  if (opt.unit) {
    const tw = doc.getTextWidth(pdfText(opt.title));
    w.font(7, "normal", COL.muted);
    w.text(`[${opt.unit}]`, x + tw + 1.2, y + 3);
  }
  const vals = pts.flatMap((p) => [p.y, p.lo, p.hi, p.y2]).filter((v): v is number => v != null && isFinite(v));
  if (!vals.length) {
    w.font(7, "normal", COL.muted);
    w.text("keine Werte", x + width / 2, y + height / 2, { align: "center" });
    return;
  }
  let lo = Math.min(...vals);
  let hi = Math.max(...vals);
  const mid = (lo + hi) / 2;
  // kleine Schwankungen nicht übertreiben: mindestens ±4 % des Mittelwerts zeigen
  const minSpan = Math.max(Math.abs(mid) * 0.08, 10 ** -opt.d * 4);
  if (hi - lo < minSpan) {
    lo = mid - minSpan / 2;
    hi = mid + minSpan / 2;
  }
  const step = niceStep(hi - lo, 4);
  const yMin = Math.floor((lo - (hi - lo) * 0.08) / step) * step;
  const yMax = Math.ceil((hi + (hi - lo) * 0.15) / step) * step;
  const t0 = dayNo(pts[0].date);
  const t1 = dayNo(pts[pts.length - 1].date);
  const pad = Math.max(3, (t1 - t0) * 0.06);
  const sx = (d: string) => (t1 === t0 ? (X0 + X1) / 2 : X0 + ((dayNo(d) - t0 + pad) / (t1 - t0 + 2 * pad)) * (X1 - X0));
  const sy = (v: number) => Y0 - ((v - yMin) / (yMax - yMin)) * (Y0 - Y1);
  // Raster
  doc.setLineWidth(0.1);
  doc.setDrawColor(COL.rule);
  doc.setLineDashPattern([0.6, 0.8], 0);
  w.font(6, "normal", COL.muted);
  const stepD = Math.abs(step - Math.round(step)) < 1e-9 ? 0 : Math.abs(step * 10 - Math.round(step * 10)) < 1e-9 ? 1 : 2;
  for (const t of ticks(yMin, yMax, step)) {
    doc.line(X0, sy(t), X1, sy(t));
    w.text(f(t, stepD), X0 - 1, sy(t) + 0.9, { align: "right" });
  }
  doc.setLineDashPattern([], 0);
  doc.setDrawColor(COL.ink);
  doc.setLineWidth(0.25);
  doc.line(X0, Y0, X1, Y0);
  // Datumsbeschriftung, bei Platzmangel ausdünnen
  // vom neuesten Test aus beschriften, damit der letzte Termin immer lesbar ist
  let lastX = 1e9;
  w.font(5.8, "normal", COL.muted);
  for (let i = pts.length - 1; i >= 0; i--) {
    const px = sx(pts[i].date);
    if (lastX - px < 11.5) continue;
    w.text(dShort(pts[i].date), px, Y0 + 3.2, { align: "center" });
    lastX = px;
  }
  // Unsicherheit als Fehlerbalken
  doc.setDrawColor(color);
  doc.setLineWidth(0.25);
  for (const p of pts)
    if (p.lo != null && p.hi != null) {
      const px = sx(p.date);
      doc.line(px, sy(p.lo), px, sy(p.hi));
      doc.line(px - 0.8, sy(p.lo), px + 0.8, sy(p.lo));
      doc.line(px - 0.8, sy(p.hi), px + 0.8, sy(p.hi));
    }
  // Linie
  const ok = pts.filter((p) => p.y != null);
  doc.setLineWidth(0.5);
  for (let i = 1; i < ok.length; i++) doc.line(sx(ok[i - 1].date), sy(ok[i - 1].y!), sx(ok[i].date), sy(ok[i].y!));
  // zweiter Wert (Ringe)
  doc.setDrawColor(COL.ink);
  doc.setLineWidth(0.3);
  for (const p of pts) if (p.y2 != null) doc.circle(sx(p.date), sy(p.y2), 1.1, "S");
  // Punkte und Werte
  const showLabels = opt.labels !== false && ok.length <= 10;
  ok.forEach((p, i) => {
    const px = sx(p.date);
    doc.setFillColor(i === ok.length - 1 ? color : COL.white);
    doc.setDrawColor(color);
    doc.setLineWidth(0.4);
    doc.circle(px, sy(p.y!), 1.1, "FD");
    if (showLabels) {
      w.font(6.2, i === ok.length - 1 ? "bold" : "normal", COL.ink);
      const top = p.hi != null ? Math.min(sy(p.hi), sy(p.y!)) : sy(p.y!);
      w.text(f(p.y, opt.d), px, top - 1.6, { align: "center" });
    }
  });
  if (opt.y2Label && pts.some((p) => p.y2 != null)) {
    w.font(6, "normal", COL.muted);
    const lx = X1 - doc.getTextWidth(pdfText(opt.y2Label));
    doc.setDrawColor(COL.ink);
    doc.setLineWidth(0.3);
    doc.circle(lx - 2, y + 2.3, 1, "S");
    w.text(opt.y2Label, lx, y + 3);
  }
}

/** alle Profilgeraden übereinander */
function overlayChart(w: Writer, hist: HistoryPoint[], metric: keyof typeof METRIC, x: number, y: number, width: number, height: number) {
  const { doc } = w;
  const m = { l: 11, r: 3, t: 7, b: 9 };
  const X0 = x + m.l;
  const X1 = x + width - m.r;
  const Y0 = y + height - m.b;
  const Y1 = y + m.t;
  const ok = hist.filter((h) => h.a != null && h.b != null && h.minL != null);
  w.font(8, "bold", COL.ink);
  w.text("Profilgeraden aller Tests", x, y + 3);
  if (!ok.length) return;
  const xMax = Math.max(...ok.map((h) => h.e1rm ?? h.maxL ?? 0));
  const xr = axisRange(xMax * 1.05, 5);
  const vr = axisRange(Math.max(...ok.map((h) => h.a!)) * 1.05, 5);
  const sx = (L: number) => X0 + (L / xr.top) * (X1 - X0);
  const sy = (v: number) => Y0 - (v / vr.top) * (Y0 - Y1);
  doc.setLineWidth(0.1);
  doc.setDrawColor(COL.rule);
  doc.setLineDashPattern([0.6, 0.8], 0);
  for (const t of ticks(0, vr.top, vr.step)) doc.line(X0, sy(t), X1, sy(t));
  doc.setLineDashPattern([], 0);
  doc.setDrawColor(COL.ink);
  doc.setLineWidth(0.25);
  doc.line(X0, Y0, X1, Y0);
  w.font(6, "normal", COL.muted);
  for (const t of ticks(0, vr.top, vr.step)) w.text(f(t, vr.step < 0.1 ? 2 : 1), X0 - 1, sy(t) + 0.9, { align: "right" });
  for (const t of ticks(0, xr.top, xr.step)) w.text(f(t, 0), sx(t), Y0 + 3.2, { align: "center" });
  w.text(`Last [kg] · ${METRIC[metric]} [m/s]`, (X0 + X1) / 2, y + height - 1, { align: "center" });
  ok.forEach((h, i) => {
    const last = i === ok.length - 1;
    const L0 = Math.max(0, h.minL! * 0.6);
    const L1 = Math.min(xr.top, h.e1rm ?? h.maxL!);
    const v = (L: number) => h.a! + h.b! * L;
    doc.setDrawColor(shade(i, ok.length));
    doc.setLineWidth(last ? 0.7 : 0.35);
    doc.line(sx(L0), sy(Math.min(vr.top, v(L0))), sx(L1), sy(Math.max(0, v(L1))));
    if (h.e1rm && h.mvt != null && h.e1rm <= xr.top) {
      doc.setFillColor(shade(i, ok.length));
      doc.circle(sx(h.e1rm), sy(h.mvt), last ? 1.1 : 0.8, "F");
    }
  });
  // Legende
  let ly = Y1 + 1;
  w.font(6, "normal", COL.muted);
  const shown = ok.length > 6 ? [...ok.slice(0, 2), ...ok.slice(-4)] : ok;
  for (const h of shown) {
    const i = ok.indexOf(h);
    doc.setDrawColor(shade(i, ok.length));
    doc.setLineWidth(i === ok.length - 1 ? 0.7 : 0.35);
    doc.line(X1 - 16, ly, X1 - 12.5, ly);
    w.text(dShort(h.date), X1 - 11.5, ly + 0.9);
    ly += 3.1;
  }
}

/** lineare Veränderung pro 4 Wochen (Regression über die Tage) */
function trendPer4Weeks(hist: HistoryPoint[]) {
  const pts = hist.filter((h) => h.e1rm != null).map((h) => [dayNo(h.date), h.e1rm!] as const);
  if (pts.length < 3) return null;
  const mx = pts.reduce((s, p) => s + p[0], 0) / pts.length;
  const my = pts.reduce((s, p) => s + p[1], 0) / pts.length;
  const sxx = pts.reduce((s, p) => s + (p[0] - mx) ** 2, 0);
  if (sxx === 0) return null;
  return (pts.reduce((s, p) => s + (p[0] - mx) * (p[1] - my), 0) / sxx) * 28;
}

/** Einordnung in Worten */
function developmentText(ex: ExerciseReport): string[] {
  const h = ex.history;
  const first = h[0];
  const last = h[h.length - 1];
  const out: string[] = [];
  const weeks = Math.round((dayNo(last.date) - dayNo(first.date)) / 7);
  if (first.e1rm && last.e1rm) {
    const d = last.e1rm - first.e1rm;
    const clear = h.filter((x) => x.change?.clear).length;
    const comparisons = h.filter((x) => x.change).length;
    out.push(
      `1RM in ${weeks} Wochen von ${f(first.e1rm)} auf ${f(last.e1rm)} kg (${signed(d)} kg, ${signed(pctCh(last.e1rm, first.e1rm)!)} %). ` +
        (comparisons ? `${clear} von ${comparisons} Veränderungen von Test zu Test waren größer als die Messunsicherheit.` : ""),
    );
    const tr = trendPer4Weeks(h);
    if (tr != null) out.push(`Mittlerer Trend über alle Tests: ${signed(tr)} kg je 4 Wochen.`);
  }
  if (!h.some((x) => x.e1rm != null))
    out.push(
      `Für diese Übung wird kein 1RM geschätzt (keine Geschwindigkeit bei 1RM hinterlegt). Die Entwicklung zeigt sich an der Geschwindigkeit bei gleicher Last, an V0, Pmax und F0. Schwerste Last von ${f(first.top?.load ?? first.maxL)} auf ${f(last.top?.load ?? last.maxL)} kg.`,
    );
  const dv0 = pctCh(last.v0, first.v0);
  const dl0 = pctCh(last.l0, first.l0);
  if (dv0 != null && dl0 != null) {
    const up = (x: number) => x > 3;
    const down = (x: number) => x < -3;
    let shape: string;
    if (up(dv0) && up(dl0)) shape = "Die Profilgerade liegt insgesamt höher: schneller bei leichten und bei schweren Lasten.";
    else if (down(dv0) && down(dl0)) shape = "Die Profilgerade liegt insgesamt tiefer: langsamer bei leichten und bei schweren Lasten.";
    else if (up(dv0) && !up(dl0)) shape = "Das Profil ist steiler geworden: schneller bei leichten Lasten, bei schweren kaum verändert. Die Entwicklung geht in Richtung Schnelligkeit.";
    else if (!up(dv0) && up(dl0)) shape = "Das Profil ist flacher geworden: Zugewinn bei schweren Lasten, bei leichten kaum verändert. Die Entwicklung geht in Richtung Maximalkraft.";
    else if (down(dv0)) shape = "Das Profil ist flacher geworden: langsamer bei leichten Lasten.";
    else if (down(dl0)) shape = "Das Profil ist steiler geworden: weniger Last bei v = 0.";
    else shape = "Die Form des Profils ist weitgehend unverändert (V0 und L0 jeweils innerhalb ±3 %).";
    out.push(`${shape} V0 ${signed(dv0)} %, L0 ${signed(dl0)} %.`);
  }
  if (first.pmax != null && last.pmax != null)
    out.push(`Pmax von ${f(first.pmax, 0)} auf ${f(last.pmax, 0)} W (${signed(pctCh(last.pmax, first.pmax)!)} %).`);
  if (first.bw && last.bw && Math.abs(last.bw - first.bw) >= 1)
    out.push(`Körpergewicht von ${f(first.bw)} auf ${f(last.bw)} kg; 1RM pro kg von ${f(first.e1rm ? first.e1rm / first.bw : null, 2)} auf ${f(last.e1rm ? last.e1rm / last.bw : null, 2)}.`);
  const mvts = new Set(h.map((x) => x.mvt));
  if (mvts.size === 1 && last.mvt != null) out.push(`Alle Tests sind mit derselben Geschwindigkeit bei 1RM (${f(last.mvt, 2)} m/s) und denselben Einstellungen berechnet und damit direkt vergleichbar.`);
  return out;
}

/** Entwicklungsseite einer Übung */
function developmentPage(w: Writer, ex: ExerciseReport) {
  const { doc } = w;
  const h = ex.history;
  w.newPage();
  const first = h[0];
  const last = h[h.length - 1];
  w.font(16, "bold", COL.ink);
  w.text(`Entwicklung ${ex.exercise}`, PAGE.m, w.y + 5);
  const tw = doc.getTextWidth(pdfText(`Entwicklung ${ex.exercise}`));
  w.font(9, "normal", COL.muted);
  w.text(`${fmtDate(first.date)} – ${fmtDate(last.date)}  ·  ${h.length} Profiltests`, PAGE.m + tw + 4, w.y + 5);
  w.y += 10;

  // Kennwerte: erster gegen letzten Test
  const kw = (CONTENT_W - 5 * 2) / 6;
  const ky = w.y;
  const tile = (i: number, label: string, a: number | null, b: number | null, d: number, unit: string, pctToo = true) => {
    const diff = a != null && b != null ? b - a : null;
    const pc = pctCh(b, a);
    w.kpi(
      PAGE.m + i * (kw + 2),
      ky,
      kw,
      label,
      diff != null ? signed(diff, d) : "–",
      unit,
      diff != null ? `${f(a, d)} -> ${f(b, d)}${pctToo && pc != null ? ` (${signed(pc)} %)` : ""}` : "nicht in beiden Tests",
      diff == null ? COL.ink : diff > 0 ? COL.green : diff < 0 ? COL.red : COL.ink,
    );
  };
  tile(0, "1RM", first.e1rm, last.e1rm, 1, "kg");
  tile(1, "1RM pro kg KG", first.e1rm && first.bw ? first.e1rm / first.bw : null, last.e1rm && last.bw ? last.e1rm / last.bw : null, 2, "", true);
  const tr = trendPer4Weeks(h);
  w.kpi(PAGE.m + 2 * (kw + 2), ky, kw, "Trend 1RM", tr != null ? signed(tr) : "–", "kg/4 Wo.", tr != null ? `Regression über ${h.filter((x) => x.e1rm).length} Tests` : "ab 3 Tests", tr == null ? COL.ink : tr > 0 ? COL.green : COL.red);
  tile(3, "V0", first.v0, last.v0, 2, "m/s");
  tile(4, "Pmax", first.pmax, last.pmax, 0, "W");
  tile(5, "F0 (Kraft-Geschw.)", first.f0, last.f0, 0, "N");
  w.y = ky + 23;

  // Einordnung
  w.section("Einordnung");
  for (const t of developmentText(ex)) {
    w.need(5);
    doc.setFillColor(COL.blue);
    doc.circle(PAGE.m + 1, w.y - 1, 0.6, "F");
    w.font(8, "normal", COL.ink);
    w.y = w.para(t, PAGE.m + 3.5, w.y, CONTENT_W - 3.5, 3.7) + 1.2;
  }
  w.y += 2;

  // 1RM-Verlauf (ohne 1RM-Schätzung: schwerste Last)
  w.need(60);
  const hasRm = h.some((x) => x.e1rm != null);
  trendChart(
    w,
    hasRm
      ? h.map((x) => ({ date: x.date, y: x.e1rm, lo: x.lo, hi: x.hi, y2: x.top?.single ? x.top.load : null }))
      : h.map((x) => ({ date: x.date, y: x.top?.load ?? x.maxL })),
    PAGE.m,
    w.y,
    CONTENT_W,
    56,
    hasRm
      ? { title: "Geschätztes 1RM mit 90-%-Bereich", unit: "kg", d: 1, y2Label: "gemessenes Maximum" }
      : { title: "Schwerste Last im Test (keine 1RM-Schätzung für diese Übung)", unit: "kg", d: 1 },
  );
  w.y += 59;

  // Profilgeraden | Geschwindigkeit bei festen Lasten
  const colW = (CONTENT_W - 6) / 2;
  w.need(52);
  const rowY = w.y;
  overlayChart(w, h, ex.settings.metric, PAGE.m, rowY, colW, 50);
  const rx = PAGE.m + colW + 6;
  w.font(8, "bold", COL.ink);
  w.text("Geschwindigkeit bei gleicher Last", rx, rowY + 3);
  const base = first.e1rm ?? last.e1rm ?? first.maxL;
  const shares = first.e1rm ?? last.e1rm ? [0.5, 0.7, 0.9] : [0.5, 0.75, 1];
  let rightEnd = rowY + 8;
  if (base) {
    const loads = [...new Set(shares.map((p) => Math.round((base * p) / 5) * 5))];
    const shown = h.length > 8 ? [...h.slice(0, 2), ...h.slice(-6)] : h;
    rightEnd = w.table({
      head: ["Test", ...loads.map((L) => `${f(L, 0)} kg`)],
      body: shown.map((x) => [
        dShort(x.date),
        ...loads.map((L) => {
          if (x.a == null || x.b == null) return "–";
          const v = x.a + x.b * L;
          const inRange = x.minL != null && x.maxL != null && L >= x.minL * 0.9 && L <= x.maxL * 1.05;
          return inRange ? f(v, 2) : `(${f(v, 2)})`;
        }),
      ]),
      x: rx,
      width: colW,
      startY: rowY + 6,
      cols: Object.fromEntries(loads.map((_, i) => [i + 1, { halign: "right" }])),
      fontSize: 7.2,
      pad: 0.7,
    });
    w.font(5.8, "normal", COL.muted);
    w.para(
      `m/s laut Profilgerade bei ca. ${hasRm ? "50/70/90 % des 1RM" : "50/75/100 % der schwersten Last"} aus dem ersten Test. Höhere Werte bei gleicher Last zeigen Fortschritt auch ohne Maximaltest. In Klammern: außerhalb der gemessenen Lasten.`,
      rx,
      rightEnd + 2.6,
      colW,
      2.5,
    );
    rightEnd += 10;
  }
  w.y = Math.max(rowY + 52, rightEnd) + 2;

  // kleine Verläufe
  w.need(40);
  const sw = (CONTENT_W - 2 * 5) / 3;
  const sy0 = w.y;
  trendChart(w, h.map((x) => ({ date: x.date, y: x.v0 })), PAGE.m, sy0, sw, 36, { title: "V0", unit: "m/s", d: 2, color: COL.blue });
  trendChart(w, h.map((x) => ({ date: x.date, y: x.pmax })), PAGE.m + sw + 5, sy0, sw, 36, { title: "Pmax", unit: "W", d: 0, color: COL.green });
  trendChart(
    w,
    h.map((x) => ({ date: x.date, y: x.f0 != null && x.bw ? x.f0 / x.bw : null })),
    PAGE.m + 2 * (sw + 5),
    sy0,
    sw,
    36,
    { title: "F0 relativ", unit: "N/kg", d: 1, color: COL.red },
  );
  w.y = sy0 + 39;

  // Tabelle
  w.section("Alle Profiltests im Vergleich");
  w.y = w.table({
    head: ["Testtermin", "KG", "1RM", "90 %", "gemessen", "1RM/KG", "Diff. Vortest", "V0", "L0", "Pmax", "W/kg", "F0/kg", "CV 1RM"],
    body: [...h].reverse().map((x) => [
      fmtDate(x.date),
      f(x.bw),
      f(x.e1rm),
      x.lo != null ? `${f(x.lo, 0)}–${f(x.hi, 0)}` : "–",
      x.top?.single ? f(x.top.load) : "–",
      x.e1rm && x.bw ? f(x.e1rm / x.bw, 2) : "–",
      x.change ? `${signed(x.change.pct)} %${x.change.clear ? " *" : ""}` : "–",
      f(x.v0, 2),
      f(x.l0, 0),
      f(x.pmax, 0),
      x.pmax != null && x.bw ? f(x.pmax / x.bw, 1) : "–",
      x.f0 != null && x.bw ? f(x.f0 / x.bw, 1) : "–",
      x.cv != null ? `${f(x.cv)} %` : "–",
    ]),
    cellColor: (row, col) => {
      const x = [...h].reverse()[row];
      return col === 12 && x.cvLevel ? CV_COL[x.cvLevel] : undefined;
    },
    cols: { 0: { fontStyle: "bold" }, 2: { fontStyle: "bold", halign: "right" }, ...Object.fromEntries([1, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((i) => [i, { halign: "right" }])) },
    fontSize: 7.2,
    pad: 0.8,
  });
  w.font(6, "normal", COL.muted);
  w.text("Einheiten: KG, 1RM, gemessen, L0 in kg; V0 in m/s; Pmax in W; F0 in N/kg; CV = Unsicherheit des 1RM in %.  * größer als die Messunsicherheit beider Tests (90 %).", PAGE.m, w.y + 3);
  w.y += 6;
}

/** Übersicht der Entwicklung über alle Übungen (für die erste Seite) */
function developmentSummary(w: Writer, r: AthleteReport) {
  const rows = r.exercises.filter((ex) => ex.history.length > 1);
  if (!rows.length) return;
  w.section("Entwicklung seit dem ersten Profiltest");
  w.y = w.table({
    head: ["Übung", "Tests", "erster Test", "1RM damals", "1RM jetzt", "Diff. [kg]", "Diff. [%]", "Trend [kg/4 Wo.]", "V0", "Pmax"],
    body: rows.map((ex) => {
      const a = ex.history[0];
      const b = ex.history[ex.history.length - 1];
      const tr = trendPer4Weeks(ex.history);
      const pv = pctCh(b.v0, a.v0);
      const pp = pctCh(b.pmax, a.pmax);
      return [
        ex.exercise,
        String(ex.history.length),
        fmtDate(a.date),
        f(a.e1rm),
        f(b.e1rm),
        a.e1rm && b.e1rm ? signed(b.e1rm - a.e1rm) : "–",
        a.e1rm && b.e1rm ? `${signed(pctCh(b.e1rm, a.e1rm)!)} %` : "–",
        tr != null ? signed(tr) : "–",
        pv != null ? `${signed(pv)} %` : "–",
        pp != null ? `${signed(pp)} %` : "–",
      ];
    }),
    cols: { 0: { fontStyle: "bold", cellWidth: 34 }, 4: { fontStyle: "bold", halign: "right" }, ...Object.fromEntries([1, 3, 5, 6, 7, 8, 9].map((i) => [i, { halign: "right" }])) },
    fontSize: 7.8,
  });
  w.y += 4;
}

function teamCover(w: Writer, date: string, reports: AthleteReport[], ctx: ReportContext, created: string) {
  const { doc } = w;
  doc.setFillColor(COL.ink);
  doc.rect(0, 0, PAGE.w, 26, "F");
  w.font(7.5, "bold", "#B9C3D6");
  w.text("PROFILTEST · TEAM", PAGE.m, 9);
  w.font(15, "bold", COL.white);
  w.text("Ergebnisübersicht", PAGE.m, 17);
  w.font(9, "normal", "#DCE3EE");
  w.text(`Testtermin ${fmtDate(date)}`, PAGE.w - PAGE.m, 17, { align: "right" });
  w.y = 34;
  w.font(8.5, "normal", COL.muted);
  w.text(`${reports.length} Personen  ·  erstellt am ${created}${ctx.author ? ` von ${ctx.author}` : ""}`, PAGE.m, w.y);
  w.y += 6;
  const exercises = [...new Set(reports.flatMap((r) => r.exercises.map((e) => e.exercise)))].sort((a, b) => a.localeCompare(b, "de"));
  for (const exName of exercises) {
    w.section(exName);
    const rows = reports
      .map((r) => ({ r, ex: r.exercises.find((e) => e.exercise === exName) }))
      .filter((x): x is { r: AthleteReport; ex: ExerciseReport } => !!x.ex)
      .sort((a, b) => (b.ex.e1rm ?? 0) / (b.r.bw ?? 1) - (a.ex.e1rm ?? 0) / (a.r.bw ?? 1));
    w.y = w.table({
      head: ["Name", "KG [kg]", "1RM [kg]", "CV 1RM", "gemessen", "1RM/KG", "Diff. 1RM", "V0", "Pmax [W]", "W/kg", "F0 [N/kg]", "Daten"],
      body: rows.map(({ r, ex }) => [
        r.athlete,
        f(r.bw),
        f(ex.e1rm),
        cvText(cvOf(ex.profile)),
        ex.top?.single ? f(ex.top.load) : "–",
        ex.e1rm && r.bw ? f(ex.e1rm / r.bw, 2) : "–",
        ex.change ? `${signed(ex.change.pct)} %${ex.change.clear ? " *" : ""}` : "–",
        ex.profile.valid ? f(ex.profile.lin!.a, 2) : "–",
        ex.profile.pmax ? f(ex.profile.pmax.power, 0) : "–",
        ex.profile.pmax && r.bw ? f(ex.profile.pmax.power / r.bw, 1) : "–",
        ex.fv.f0 != null && r.bw ? f(ex.fv.f0 / r.bw, 1) : "–",
        qualityLabel(ex),
      ]),
      cellColor: (row, col) => {
        const c = col === 3 ? cvOf(rows[row].ex.profile) : null;
        return c ? CV_COL[c.level] : undefined;
      },
      cols: { 0: { fontStyle: "bold" }, 2: { fontStyle: "bold", halign: "right" }, ...Object.fromEntries([1, 3, 4, 5, 6, 7, 8, 9, 10].map((i) => [i, { halign: "right" }])) },
      fontSize: 7.5,
    });
    w.y += 5;
  }
  w.font(6.5, "normal", COL.muted);
  w.text("Sortiert nach 1RM pro kg Körpergewicht. * Veränderung größer als die Messunsicherheit beider Tests (90 %).", PAGE.m, w.y);
}

function footers(doc: Doc, left: string) {
  const n = doc.getNumberOfPages();
  for (let i = 1; i <= n; i++) {
    doc.setPage(i);
    doc.setDrawColor(COL.rule);
    doc.setLineWidth(0.2);
    doc.line(PAGE.m, PAGE.h - 11, PAGE.w - PAGE.m, PAGE.h - 11);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7);
    doc.setTextColor(COL.muted);
    doc.text(pdfText(left), PAGE.m, PAGE.h - 7);
    doc.text(`Seite ${i} von ${n}`, PAGE.w - PAGE.m, PAGE.h - 7, { align: "right" });
  }
}

async function load() {
  const [{ jsPDF }, at] = await Promise.all([import("jspdf"), import("jspdf-autotable")]);
  return { jsPDF, autoTable: at.default as unknown as AutoTable };
}

const today = () => {
  const d = new Date();
  return `${String(d.getDate()).padStart(2, "0")}.${String(d.getMonth() + 1).padStart(2, "0")}.${d.getFullYear()}`;
};
const safe = (s: string) => s.normalize("NFKD").replace(/[^\w-]+/g, "_").replace(/_+/g, "_").replace(/^_|_$/g, "");

/** PDF für eine Person erzeugen; gibt das Dokument zurück (zum Speichern oder Testen) */
export async function athletePdf(r: AthleteReport, ctx: ReportContext): Promise<Doc> {
  const { jsPDF, autoTable } = await load();
  const doc = new jsPDF({ unit: "mm", format: "a4", compress: true });
  doc.setProperties({ title: pdfText(`Profiltest ${r.athlete} ${fmtDate(r.date)}`), creator: "Force-Velocity-Lab" });
  const w = new Writer(doc, autoTable, `${r.athlete}  ·  Profiltest ${fmtDate(r.date)}`);
  overviewPage(w, r, ctx, today());
  for (const ex of r.exercises) if (ex.history.length > 1) developmentPage(w, ex);
  for (const ex of r.exercises) exercisePage(w, r, ex, ctx);
  footers(doc, `Force-Velocity-Lab  ·  ${r.athlete}  ·  ${fmtDate(r.date)}`);
  return doc;
}

export async function teamPdf(date: string, reports: AthleteReport[], ctx: ReportContext): Promise<Doc> {
  const { jsPDF, autoTable } = await load();
  const doc = new jsPDF({ unit: "mm", format: "a4", compress: true });
  doc.setProperties({ title: pdfText(`Profiltest Team ${fmtDate(date)}`), creator: "Force-Velocity-Lab" });
  const cover = new Writer(doc, autoTable, `Profiltest Team ${fmtDate(date)}`);
  teamCover(cover, date, reports, ctx, today());
  for (const r of reports) {
    doc.addPage();
    const w = new Writer(doc, autoTable, `${r.athlete}  ·  Profiltest ${fmtDate(r.date)}`);
    overviewPage(w, r, ctx, today());
    for (const ex of r.exercises) if (ex.history.length > 1) developmentPage(w, ex);
    for (const ex of r.exercises) exercisePage(w, r, ex, ctx);
  }
  footers(doc, `Force-Velocity-Lab  ·  Profiltest ${fmtDate(date)}`);
  return doc;
}

export const athletePdfName = (r: AthleteReport) => `Profiltest_${safe(r.athlete)}_${r.date}.pdf`;
export const teamPdfName = (date: string) => `Profiltest_Team_${date}.pdf`;

/** Entwicklungsbericht: alle Profiltests einer Person über alle Übungen */
export async function developmentPdf(r: AthleteReport, ctx: ReportContext): Promise<Doc> {
  const { jsPDF, autoTable } = await load();
  const doc = new jsPDF({ unit: "mm", format: "a4", compress: true });
  doc.setProperties({ title: pdfText(`Entwicklungsbericht ${r.athlete}`), creator: "Force-Velocity-Lab" });
  const w = new Writer(doc, autoTable, `${r.athlete}  ·  Entwicklungsbericht`);
  const all = r.exercises.flatMap((e) => e.history.map((h) => h.date)).sort();
  doc.setFillColor(COL.ink);
  doc.rect(0, 0, PAGE.w, 26, "F");
  w.font(7.5, "bold", "#B9C3D6");
  w.text("ENTWICKLUNGSBERICHT", PAGE.m, 9);
  w.font(15, "bold", COL.white);
  w.text("Profiltests im Vergleich", PAGE.m, 17);
  w.font(9, "normal", "#DCE3EE");
  w.text(`${fmtDate(all[0])} – ${fmtDate(all[all.length - 1])}`, PAGE.w - PAGE.m, 17, { align: "right" });
  w.y = 36;
  w.font(20, "bold", COL.ink);
  w.text(r.athlete, PAGE.m, w.y);
  w.font(8.5, "normal", COL.muted);
  w.text(
    [
      r.bw ? `Körpergewicht zuletzt ${f(r.bw)} kg` : "Körpergewicht nicht erfasst",
      `${new Set(all).size} Testtermine`,
      `erstellt am ${today()}${ctx.author ? ` von ${ctx.author}` : ""}`,
    ].join("  ·  "),
    PAGE.m,
    w.y + 6,
  );
  w.y += 13;
  developmentSummary(w, r);
  const single = r.exercises.filter((e) => e.history.length === 1);
  w.section("Letzter Test je Übung");
  w.y = w.table({
    head: ["Übung", "letzter Test", "Tests", "1RM [kg]", "90 %", "gemessen", "1RM/KG", "V0 [m/s]", "Pmax [W]", "F0 [N/kg]"],
    body: r.exercises.map((ex) => {
      const h = ex.history[ex.history.length - 1];
      return [
        ex.exercise,
        fmtDate(ex.date),
        String(ex.history.length),
        f(h.e1rm),
        h.lo != null ? `${f(h.lo, 0)}–${f(h.hi, 0)}` : "–",
        h.top?.single ? f(h.top.load) : "–",
        h.e1rm && h.bw ? f(h.e1rm / h.bw, 2) : "–",
        f(h.v0, 2),
        f(h.pmax, 0),
        h.f0 != null && h.bw ? f(h.f0 / h.bw, 1) : "–",
      ];
    }),
    cols: { 0: { fontStyle: "bold", cellWidth: 34 }, 3: { fontStyle: "bold", halign: "right" }, ...Object.fromEntries([2, 4, 5, 6, 7, 8, 9].map((i) => [i, { halign: "right" }])) },
    fontSize: 7.8,
  });
  w.y += 4;
  if (single.length) {
    w.font(7.5, "normal", COL.muted);
    w.y = w.para(`Nur ein Profiltest bisher (noch kein Verlauf): ${single.map((e) => e.exercise).join(", ")}.`, PAGE.m, w.y, CONTENT_W, 3.6) + 2;
  }
  w.section("So ist der Bericht zu lesen");
  w.font(7.6, "normal", COL.ink);
  for (const t of [
    "Alle Tests werden mit den aktuellen Einstellungen neu berechnet (Geschwindigkeit bei 1RM, Wegfilter, ausgeschlossene Sätze, Art der Profilgeraden). Unterschiede zwischen den Tests sind damit echte Veränderungen der Messwerte und keine Folge geänderter Einstellungen.",
    "Eine Veränderung gilt als deutlich (*), wenn sie größer ist als die gemeinsame Messunsicherheit beider Tests (90 %). Kleinere Veränderungen können auch Tagesform oder Messrauschen sein.",
    "V0 ist die Geschwindigkeit der Profilgeraden bei Last 0, L0 die Last bei Geschwindigkeit 0. Steigt V0 stärker als L0, verschiebt sich das Profil in Richtung Schnelligkeit; steigt L0 stärker, in Richtung Maximalkraft.",
    "Die Geschwindigkeit bei gleicher Last zeigt Fortschritt auch dann, wenn nicht bis zum Maximum getestet wurde.",
  ])
    w.y = w.para(t, PAGE.m, w.y, CONTENT_W, 3.5) + 1.6;
  for (const ex of r.exercises) if (ex.history.length > 1) developmentPage(w, ex);
  footers(doc, `Force-Velocity-Lab  ·  ${r.athlete}  ·  Entwicklungsbericht`);
  return doc;
}

export const developmentPdfName = (r: AthleteReport) => `Entwicklung_${safe(r.athlete)}_${r.date}.pdf`;
