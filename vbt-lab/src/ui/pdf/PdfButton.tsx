import { useState } from "react";
import { athleteReport, athletesOn, developmentReport, reportContext } from "../reportData";
import type { AppState } from "../store";

/** Knopf, der den Profiltest-Bericht als PDF erzeugt und herunterlädt (PDF-Bibliothek wird erst beim Klick geladen) */
export function PdfButton({
  app,
  date,
  athlete,
  label,
  development,
  className = "btn print-hide",
}: {
  app: AppState;
  date: string;
  athlete?: string;
  label?: string;
  /** Entwicklungsbericht über alle Profiltests der Person statt Bericht zu einem Termin */
  development?: boolean;
  className?: string;
}) {
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    try {
      const pdf = await import("./testReportPdf");
      const ctx = reportContext(app);
      if (athlete && development) {
        const r = developmentReport(app, athlete);
        if (!r) throw new Error("Für diese Person gibt es noch keinen Profiltest.");
        (await pdf.developmentPdf(r, ctx)).save(pdf.developmentPdfName(r));
      } else if (athlete) {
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
    <button className={className} onClick={run} disabled={busy || (!date && !development)}>
      {busy ? "PDF wird erstellt …" : (label ?? (athlete ? "PDF-Bericht" : "PDF-Bericht für alle"))}
    </button>
  );
}
