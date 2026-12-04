import type { ReactNode } from "react";
import { C } from "./theme";

export function Kpi({ label, value, unit, sub, bad }: { label: string; value: string; unit?: string; sub?: ReactNode; bad?: boolean }) {
  return (
    <div className={`kpi${bad ? " bad" : ""}`}>
      <div className="kpi-label">{label}</div>
      <div className="kpi-value">
        {value}
        {value !== "–" && unit && <span className="kpi-unit">{unit}</span>}
      </div>
      <div className="kpi-sub">{sub}</div>
    </div>
  );
}

type Shape = "dot" | "hollow" | "square" | "diamond" | "line" | "dash" | "band";

export function Key({ shape, color = C.muted, children }: { shape: Shape; color?: string; children: ReactNode }) {
  const icon = {
    dot: <circle cx="7" cy="7" r="5" fill={color} />,
    hollow: <circle cx="7" cy="7" r="4.5" fill={C.paper} stroke={C.ghost} strokeWidth="1.5" />,
    square: <rect x="2.5" y="2.5" width="9" height="9" fill={color} />,
    diamond: <path d="M7 1 L13 7 L7 13 L1 7 Z" fill={color} />,
    line: <line x1="0" y1="7" x2="14" y2="7" stroke={color} strokeWidth="2.5" />,
    dash: <line x1="0" y1="7" x2="14" y2="7" stroke={color} strokeWidth="2" strokeDasharray="3 3" />,
    band: <rect x="0" y="3" width="14" height="8" fill={color} opacity="0.18" />,
  }[shape];
  return (
    <span className="key">
      <svg width="14" height="14" aria-hidden="true">
        {icon}
      </svg>
      {children}
    </span>
  );
}

export function Seg<T extends string>({
  label,
  value,
  options,
  onChange,
  hideLabel,
}: {
  label: string;
  value: T;
  options: [T, string][];
  onChange: (v: T) => void;
  hideLabel?: boolean;
}) {
  return (
    <div className="field">
      {!hideLabel && <span>{label}</span>}
      <div className="seg" role="group" aria-label={label}>
        {options.map(([v, l]) => (
          <button key={v} aria-pressed={value === v} onClick={() => onChange(v)}>
            {l}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Zahleneingabe, die leere Eingabe als null meldet */
export function NumInput({
  value,
  onChange,
  step = 0.01,
  min,
  max,
  placeholder,
  ariaLabel,
}: {
  value: number | null;
  onChange: (v: number | null) => void;
  step?: number;
  min?: number;
  max?: number;
  placeholder?: string;
  ariaLabel?: string;
}) {
  return (
    <input
      type="number"
      step={step}
      min={min}
      max={max}
      placeholder={placeholder}
      aria-label={ariaLabel}
      value={value ?? ""}
      onChange={(e) => {
        const raw = e.target.value.trim();
        if (raw === "") return onChange(null);
        const v = parseFloat(raw.replace(",", "."));
        if (Number.isFinite(v)) onChange(v);
      }}
    />
  );
}

/** CSV-Datei im Browser herunterladen (mit BOM, Semikolon, damit Excel sie in DE/AT korrekt öffnet). */
export function downloadCsv(filename: string, header: string[], rows: (string | number | null)[][]) {
  const esc = (v: string | number | null) => {
    if (v == null) return "";
    const s = typeof v === "number" ? v.toLocaleString("de-AT", { useGrouping: false, maximumFractionDigits: 3 }) : v;
    return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const text = "﻿" + [header, ...rows].map((r) => r.map(esc).join(";")).join("\r\n");
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
