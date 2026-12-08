import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { get as idbGet, set as idbSet } from "idb-keyval";
import {
  byGerman,
  exerciseSettings,
  classifySessions,
  processSets,
  sessionKey,
  setFingerprint,
  type SessionInfo,
  type TestProtocol,
  DEFAULT_PROTOCOL,
  type ExerciseOverride,
  type ProcessedSet,
  type SetRecord,
} from "../engine";

const KEY = "fv-lab-v1";

export interface Slot {
  athlete: string;
  exercise: string;
  date?: string;
}

/** Gruppe von Athlet:innen (GymAware-IDs) */
export interface AthleteGroup {
  id: string;
  name: string;
  members: string[];
  /** Namen der Mitglieder, damit auch CSV-Sätze (ohne GymAware-ID) zugeordnet werden */
  names?: string[];
}

export interface PersistedState {
  sets: SetRecord[];
  excluded: Record<string, boolean>;
  overrides: Record<string, ExerciseOverride>;
  romPct: number;
  roundStep: number;
  compare: Slot[] | null;
  /** GymAware-Abgleich: Ende des zuletzt abgeglichenen Zeitraums (Unix-Sekunden) */
  lastSync: number | null;
  /** GymAware-Abgleich: nur Einheiten, deren Name diesen Text enthält */
  activityFilter: string;
  /** GymAware-Abgleich: alle Personen oder nur eine Auswahl */
  syncScope: "all" | "select";
  /** GymAware-IDs der ausgewählten Personen */
  syncAthletes: string[];
  /** Eigene Gruppen */
  groups: AthleteGroup[];
  /** Ansicht: nur diese eigene Gruppe zeigen (null = alle) */
  viewGroup: string | null;
  /** Ansicht: nur Profiltests zeigen, Training ausblenden */
  testsOnly: boolean;
  /** Ablauf des Stufentests (für den Protokoll-Check) */
  protocol: TestProtocol;
}

const INITIAL: PersistedState = {
  sets: [],
  excluded: {},
  overrides: {},
  romPct: 85,
  roundStep: 0.5,
  compare: null,
  lastSync: null,
  activityFilter: "",
  syncScope: "all",
  syncAthletes: [],
  groups: [],
  viewGroup: null,
  testsOnly: true,
  protocol: DEFAULT_PROTOCOL,
};

declare global {
  interface Window {
    storage?: {
      get(key: string, shared?: boolean): Promise<{ value: string } | null>;
      set(key: string, value: string, shared?: boolean): Promise<unknown>;
    };
  }
}

/** Speicher: IndexedDB im Browser; Fallback localStorage; in einem Claude-Artifact window.storage. */
const storage = {
  async load(): Promise<PersistedState | null> {
    try {
      if (window.storage) {
        const r = await window.storage.get(KEY, false);
        return r?.value ? JSON.parse(r.value) : null;
      }
      const v = await idbGet<PersistedState>(KEY);
      if (v) return v;
    } catch {
      /* weiter mit localStorage */
    }
    try {
      const raw = localStorage.getItem(KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  },
  async save(s: PersistedState) {
    if (window.storage) return void (await window.storage.set(KEY, JSON.stringify(s), false));
    try {
      await idbSet(KEY, s);
    } catch {
      localStorage.setItem(KEY, JSON.stringify(s));
    }
  },
};

export function useAppState() {
  const [state, setState] = useState<PersistedState>(INITIAL);
  const [ready, setReady] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => {
    let alive = true;
    storage.load().then((s) => {
      if (alive && s) setState({ ...INITIAL, ...s });
      if (alive) setReady(true);
    });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (!ready) return;
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      storage.save(state).then(
        () => setSaveError(null),
        (e) => setSaveError(`Speichern fehlgeschlagen: ${e}`),
      );
    }, 400);
    return () => clearTimeout(timer.current);
  }, [state, ready]);

  const update = useCallback((patch: Partial<PersistedState> | ((s: PersistedState) => Partial<PersistedState>)) => {
    setState((s) => ({ ...s, ...(typeof patch === "function" ? patch(s) : patch) }));
  }, []);

  const settingsFor = useCallback((exercise: string) => exerciseSettings(exercise, state.overrides), [state.overrides]);

  /** Alle Sätze bewertet (der typische Weg wird immer aus allen Sätzen bestimmt) */
  const processedAll: ProcessedSet[] = useMemo(
    () => processSets(state.sets, state.romPct, (ex) => exerciseSettings(ex, state.overrides).metric),
    [state.sets, state.romPct, state.overrides],
  );
  const sessions = useMemo(() => classifySessions(state.sets), [state.sets]);
  const sessionInfo = useCallback(
    (athlete: string, exercise: string, date: string): SessionInfo | undefined => sessions.get(sessionKey({ athlete, exercise, date })),
    [sessions],
  );
  const group = state.groups.find((g) => g.id === state.viewGroup) ?? null;
  /** Sichtbare Sätze: nach Gruppe und "nur Profiltests" gefiltert */
  const processed: ProcessedSet[] = useMemo(() => {
    const ids = group ? new Set(group.members) : null;
    const names = group ? new Set(group.names ?? []) : null;
    return processedAll.filter(
      (s) =>
        (!group || (s.athleteId ? ids!.has(s.athleteId) : names!.has(s.athlete))) &&
        (!state.testsOnly || sessions.get(sessionKey(s))?.kind === "test"),
    );
  }, [processedAll, group, sessions, state.testsOnly]);
  const athletes = useMemo(() => [...new Set(processed.map((s) => s.athlete))].sort(byGerman), [processed]);
  // Übungen aus allen Daten (für die Einstellungen, unabhängig vom Ansichtsfilter)
  const exercises = useMemo(() => [...new Set(processedAll.map((s) => s.exercise))].sort(byGerman), [processedAll]);

  const toggleExcluded = useCallback(
    (id: string) =>
      update((s) => {
        const ex = { ...s.excluded };
        if (ex[id]) delete ex[id];
        else ex[id] = true;
        return { excluded: ex };
      }),
    [update],
  );

  /**
   * Neue Sätze übernehmen. Ersetzt werden vorhandene Sätze mit gleicher ID oder mit gleichem
   * Fingerabdruck (Person, Übung, Datum, Uhrzeit, Last) – so entstehen keine Doppelten,
   * wenn derselbe Satz einmal per CSV und einmal über die API kommt.
   */
  const mergeSets = useCallback(
    (incoming: SetRecord[]) => {
      const ids = new Set(incoming.map((s) => s.id));
      const prints = new Set(incoming.map(setFingerprint));
      const isDup = (x: SetRecord) => ids.has(x.id) || prints.has(setFingerprint(x));
      const replaced = state.sets.filter(isDup).length;
      update((s) => ({ sets: [...s.sets.filter((x) => !isDup(x)), ...incoming] }));
      return { added: Math.max(0, incoming.length - replaced), replaced };
    },
    [state.sets, update],
  );

  const hiddenCount = processedAll.length - processed.length;

  return {
    ready,
    processedAll,
    sessionInfo,
    hiddenCount,
    saveError,
    state,
    update,
    processed,
    athletes,
    exercises,
    settingsFor,
    toggleExcluded,
    mergeSets,
  };
}

export type AppState = ReturnType<typeof useAppState>;

/** Gültige Auswahl (Person, Übung, Datum) aus einem Wunsch ableiten. */
export function resolveSlot(processed: ProcessedSet[], athletes: string[], want: Partial<Slot>): Required<Slot> | null {
  if (!athletes.length) return null;
  const athlete = want.athlete && athletes.includes(want.athlete) ? want.athlete : athletes[0];
  const mine = processed.filter((s) => s.athlete === athlete);
  const exs = [...new Set(mine.map((s) => s.exercise))].sort(byGerman);
  const exercise = want.exercise && exs.includes(want.exercise) ? want.exercise : exs[0];
  const dates = [...new Set(mine.filter((s) => s.exercise === exercise).map((s) => s.date))].sort().reverse();
  const date = want.date && dates.includes(want.date) ? want.date : dates[0];
  return { athlete, exercise, date };
}

export const setsFor = (processed: ProcessedSet[], athlete: string, exercise: string, date: string) =>
  processed.filter((s) => s.athlete === athlete && s.exercise === exercise && s.date === date);

export const datesFor = (processed: ProcessedSet[], athlete: string, exercise: string) =>
  [...new Set(processed.filter((s) => s.athlete === athlete && s.exercise === exercise).map((s) => s.date))]
    .sort()
    .reverse();

export const exercisesFor = (processed: ProcessedSet[], athlete: string) =>
  [...new Set(processed.filter((s) => s.athlete === athlete).map((s) => s.exercise))].sort(byGerman);
