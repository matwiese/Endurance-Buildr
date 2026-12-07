/** Eine Wiederholung, wie sie aus GymAware (CSV oder API) kommt. */
export interface Rep {
  rep: number;
  /** Mean Velocity der konzentrischen Phase [m/s] */
  mv: number;
  /** Peak Velocity [m/s], falls vorhanden */
  pv: number | null;
  /** Mean Power [W] */
  mp: number | null;
  /** Peak Power [W] */
  pp: number | null;
  /** Weg (Lift Distance) [cm] */
  rom: number | null;
  /** Mean Propulsive Velocity [m/s], falls vorhanden (GymAware-API) */
  mpv?: number | null;
  /** Mean Force [N], falls vorhanden (GymAware-API) */
  mf?: number | null;
  /** Peak Force [N], falls vorhanden (GymAware-API) */
  pf?: number | null;
}

export type DataSource = "csv" | "api" | "demo";

/** Ein Satz: eine Person, eine Übung, eine Last. */
export interface SetRecord {
  id: string;
  athlete: string;
  exercise: string;
  /** ISO-Datum JJJJ-MM-TT */
  date: string;
  /** Uhrzeit HH:MM, für die Reihenfolge innerhalb eines Tages */
  time: string;
  /** Gesamtlast [kg] */
  load: number;
  /** Körpergewicht [kg] */
  bw: number | null;
  reps: Rep[];
  source: DataSource;
  /** GymAware-ID der Person (nur bei API-Import) */
  athleteId?: string;
  /** Name der Einheit in GymAware (activityName), z. B. "Leistungstest" */
  activity?: string;
}

export interface ScoredRep extends Rep {
  /** Weg ausreichend (ROM-Filter) */
  valid: boolean;
  /** Geschwindigkeit in der für die Übung gewählten Metrik */
  v: number;
}

export interface ProcessedSet extends Omit<SetRecord, "reps"> {
  reps: ScoredRep[];
  /** Median-Weg der Person in dieser Übung [cm] */
  typicalRom: number | null;
  /** Gewertete Wiederholung (schnellste mit ausreichendem Weg) */
  best: ScoredRep;
  /** Schnellste Wiederholung insgesamt */
  fastest: ScoredRep;
  /** Schnellste Wiederholung wegen zu kurzem Weg übergangen */
  fastestDropped: boolean;
}

export type FlagLevel = "warn" | "info";
export interface Flag {
  level: FlagLevel;
  text: string;
}

/** mv = Mean Velocity, pv = Peak Velocity, mpv = Mean Propulsive Velocity */
export type VelocityMetric = "mv" | "pv" | "mpv";
