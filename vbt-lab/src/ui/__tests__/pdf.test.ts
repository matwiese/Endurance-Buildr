import { describe, expect, it } from "vitest";
import { pdfText } from "../pdf/testReportPdf";

describe("pdfText", () => {
  it("ersetzt Zeichen ohne Glyphe in der Standardschrift", () => {
    expect(pdfText("−2,5 kg ≈ 3 ≥ 2 ≤ 4 Δ")).toBe("-2,5 kg ~ 3 >= 2 <= 4 Diff. ");
  });
  it("lässt Umlaute, ß und Halbgeviertstrich stehen", () => {
    expect(pdfText("Körpergewicht – Größe ß")).toBe("Körpergewicht – Größe ß");
  });
});
