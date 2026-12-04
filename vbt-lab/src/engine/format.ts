import { isNum } from "./stats";

/** Zahl in österreichischer Schreibweise, "–" wenn nicht vorhanden. */
export const fmt = (x: number | null | undefined, digits = 1) =>
  isNum(x)
    ? x.toLocaleString("de-AT", { minimumFractionDigits: digits, maximumFractionDigits: digits })
    : "–";

/** JJJJ-MM-TT -> TT.MM.JJJJ */
export const fmtDate = (iso: string) => {
  const [y, m, d] = iso.split("-");
  return `${d}.${m}.${y}`;
};

export const byGerman = (a: string, b: string) => a.localeCompare(b, "de");
