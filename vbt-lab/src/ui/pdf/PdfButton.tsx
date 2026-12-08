import { useState } from "react";
import { athleteReport, athletesOn, reportContext } from "../reportData";
import type { AppState } from "../store";

/** Knopf, der den Profiltest-Bericht als PDF erzeugt und herunterlädt (PDF-Bibliothek wird erst beim Klick geladen) */
export function PdfButton({ app, date, athlete, label, className = "btn print-hide" }: { app: AppState; date: string; athlete?: string; label?: string; className?: string }) {
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    try {
      const pdf = await import("./testReportPdf");
      const ctx = reportContext(app);
      if (athlete) {
        const r = athleteReport(app, athlete, date);
        (await pdf.athletePdf(r, ctx)).save(pdf.athletePdfName(r));
      } else {
        const reports = athletesOn(app, date).map((a) => athleteReport(app, a, date));
        (await pdf.teamPdf(date, reports, ctx)).save(pdf.teamPdfName(date));
      }
    } catch (e) {
      console.error(e);
      alert(`PDF konnte nicht erstellt werden: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(false);
    }
  };
  return (
    <button className={className} onClick={run} disabled={busy || !date}>
      {busy ? "PDF wird erstellt …" : (label ?? (athlete ? "PDF-Bericht" : "PDF-Bericht für alle"))}
    </button>
  );
}
