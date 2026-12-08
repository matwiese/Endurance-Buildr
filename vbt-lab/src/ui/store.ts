import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { get as idbGet, set as idbSet } from "idb-keyval";
import { api, diffShared, extractShared, SHARED_MAPS, SHARED_VALUES, type Shared } from "./serverSync";
import {
  byGerman,
  exerciseSettings,
  classifySessions,
  processSets,
  sessionKey,
  setFingerprint,
  athleteKey,
  type SessionInfo,
  type TestProtocol,
  DEFAULT_PROTOCOL,
  type ExerciseOverride,
  type FitModel,
  type AdjustMethod,
  type BlockWeek,
  type LiftType,
  type RepMaxModel,
  type Volume,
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
  /** Individuelle Geschwindigkeit bei 1RM, Schlüssel "Person|Übung" */
  athleteMvt: Record<string, number>;
  romPct: number;
  roundStep: number;
  compare: Slot[] | null;
  /** GymAware-Abgleich: Ende des zuletzt abgeglichenen Zeitraums (Unix-Sekunden) */
  lastSync: number | null;
  /** GymAware-Abgleich: nur Einheiten, deren Name diesen Text enthält */
  activityFilter: string;
  /** Auswertung der Last-Geschwindigkeits-Geraden: normal oder robust */
  fitModel: FitModel;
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
  /** Rep Builder: Eingaben (pro Browser) */
  builder: BuilderState;
}

export interface BuilderState {
  exercise: string | null;
  scope: "athlete" | "all";
  athlete: string | null;
  model: RepMaxModel;
  roundStep: number;
  target: "rir" | "rpe" | "perc" | "velocity";
  reps: number;
  rir: number;
  perc: number;
  velocity: number;
  vlLimit: number;
  method: AdjustMethod;
  volume: Volume;
  type: LiftType;
  scheme: string;
  weeks: BlockWeek[];
}

export const DEFAULT_BUILDER: BuilderState = {
  exercise: null,
  scope: "all",
  athlete: null,
  model: "epley",
  roundStep: 2.5,
  target: "rir",
  reps: 5,
  rir: 2,
  perc: 75,
  velocity: 0.7,
  vlLimit: 20,
  method: "rir",
  volume: "normal",
  type: "grinding",
  scheme: "linear",
  weeks: [-3, -2, -1, 0].map((step) => ({ reps: 5, sets: 3, step })),
};

const INITIAL: PersistedState = {
  sets: [],
  excluded: {},
  overrides: {},
  athleteMvt: {},
  romPct: 85,
  roundStep: 0.5,
  compare: null,
  lastSync: null,
  activityFilter: "",
  fitModel: "ols",
  syncScope: "all",
  syncAthletes: [],
  groups: [],
  viewGroup: null,
  testsOnly: true,
  protocol: DEFAULT_PROTOCOL,
  builder: DEFAULT_BUILDER,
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

/** Im Server-Betrieb bleiben nur Ansichtseinstellungen im Browser. */
const VIEW_KEY = "fv-lab-view-v1";
const VIEW_KEYS = ["compare", "viewGroup", "testsOnly", "syncScope", "syncAthletes", "builder"] as const;
const POLL_MS = 15000;

function loadView(): Partial<PersistedState> {
  try {
    return JSON.parse(localStorage.getItem(VIEW_KEY) ?? "{}");
  } catch {
    return {};
  }
}
function saveView(s: PersistedState) {
  try {
    localStorage.setItem(VIEW_KEY, JSON.stringify(Object.fromEntries(VIEW_KEYS.map((k) => [k, s[k]]))));
  } catch {
    /* egal */
  }
}

/** Gemeinsamen Stand vom Server in einen App-Zustand übernehmen. */
function fromServer(snapshot: { sets: SetRecord[]; settings: Record<string, unknown> }): Partial<PersistedState> {
  const out: Record<string, unknown> = { sets: snapshot.sets };
  for (const k of [...SHARED_MAPS, ...SHARED_VALUES]) {
    if (Object.prototype.hasOwnProperty.call(snapshot.settings, k)) out[k] = snapshot.settings[k];
    else out[k] = INITIAL[k];
  }
  return out as Partial<PersistedState>;
}

export type Mode = "loading" | "local" | "server";
export type SyncStatus = "ok" | "saving" | "error";

/** Daten aus der Zeit vor dem Server, die noch in diesem Browser liegen */
export interface LegacyData {
  sets: SetRecord[];
  excluded: Record<string, boolean>;
  overrides: Record<string, ExerciseOverride>;
  athleteMvt: Record<string, number>;
}

export function useAppState() {
  const [state, setState] = useState<PersistedState>(INITIAL);
  const [ready, setReady] = useState(false);
  const [mode, setMode] = useState<Mode>("loading");
  const [user, setUser] = useState<string | null>(null);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>("ok");
  const [legacy, setLegacy] = useState<LegacyData | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  // Server-Abgleich: zuletzt gespeicherter gemeinsamer Stand und dessen Version
  const stateRef = useRef(state);
  stateRef.current = state;
  const syncedRef = useRef<Shared | null>(null);
  const versionRef = useRef(0);
  const busyRef = useRef(false);
  const staleRef = useRef(false);

  useEffect(() => {
    let alive = true;
    (async () => {
      const [server, local] = await Promise.all([api.probe(), storage.load()]);
      if (!alive) return;
      if (server) {
        const next = { ...INITIAL, ...loadView(), ...fromServer(server.snapshot) } as PersistedState;
        syncedRef.current = extractShared(next);
        versionRef.current = server.snapshot.version;
        setUser(server.user);
        setMode("server");
        setState(next);
        if (local?.sets?.length)
          setLegacy({
            sets: local.sets,
            excluded: local.excluded ?? {},
            overrides: local.overrides ?? {},
            athleteMvt: local.athleteMvt ?? {},
          });
      } else {
        setMode("local");
        if (local) setState({ ...INITIAL, ...local });
      }
      setReady(true);
    })();
    return () => {
      alive = false;
    };
  }, []);

  /** Gemeinsamen Stand neu vom Server laden – nur, wenn hier nichts Ungespeichertes liegt. */
  const refresh = useCallback(async () => {
    if (mode !== "server" || busyRef.current || !syncedRef.current) return;
    if (diffShared(syncedRef.current, extractShared(stateRef.current)).length) {
      staleRef.current = true;
      return;
    }
    busyRef.current = true;
    try {
      const snap = await api.data();
      // Während des Ladens geändert? Dann zuerst speichern, später erneut laden
      if (diffShared(syncedRef.current, extractShared(stateRef.current)).length) {
        staleRef.current = true;
        return;
      }
      const patch = fromServer(snap);
      const next = { ...stateRef.current, ...patch };
      syncedRef.current = extractShared(next);
      versionRef.current = snap.version;
      staleRef.current = false;
      setState((s) => ({ ...s, ...patch }));
      setSyncStatus("ok");
      setSaveError(null);
    } catch (e) {
      setSyncStatus("error");
      setSaveError(`Verbindung zum Server unterbrochen: ${(e as Error).message}`);
    } finally {
      busyRef.current = false;
    }
  }, [mode]);

  /** Änderungen als Operationen an den Server schicken. */
  const push = useCallback(async () => {
    if (busyRef.current || !syncedRef.current) return;
    const target = extractShared(stateRef.current);
    const ops = diffShared(syncedRef.current, target);
    if (!ops.length) {
      if (staleRef.current) void refresh();
      return;
    }
    busyRef.current = true;
    setSyncStatus("saving");
    try {
      const r = await api.ops(ops);
      syncedRef.current = target;
      // Hat inzwischen jemand anderer gespeichert? Dann nachladen.
      if (r.prevVersion !== versionRef.current) staleRef.current = true;
      versionRef.current = r.version;
      setSyncStatus("ok");
      setSaveError(null);
    } catch (e) {
      setSyncStatus("error");
      setSaveError(`Speichern auf dem Server fehlgeschlagen – wird wiederholt: ${(e as Error).message}`);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => void push(), 5000);
      return;
    } finally {
      busyRef.current = false;
    }
    // Was während des Sendens geändert wurde, gleich nachschicken
    if (diffShared(syncedRef.current, extractShared(stateRef.current)).length) void push();
    else if (staleRef.current) void refresh();
  }, [refresh]);

  // Speichern (lokal oder auf dem Server), leicht verzögert
  useEffect(() => {
    if (!ready) return;
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      if (mode === "server") {
        saveView(state);
        void push();
      } else {
        storage.save(state).then(
          () => setSaveError(null),
          (e) => setSaveError(`Speichern fehlgeschlagen: ${e}`),
        );
      }
    }, 400);
    return () => clearTimeout(timer.current);
  }, [state, ready, mode, push]);

  // Server-Betrieb: regelmäßig und beim Zurückkehren zum Fenster auf Änderungen anderer prüfen
  useEffect(() => {
    if (mode !== "server") return;
    const check = async () => {
      if (document.hidden) return;
      try {
        const v = await api.version();
        if (v !== versionRef.current || staleRef.current) await refresh();
        else if (syncStatus === "error") setSyncStatus("ok");
      } catch {
        setSyncStatus("error");
      }
    };
    const id = setInterval(check, POLL_MS);
    const onFocus = () => void check();
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);
    return () => {
      clearInterval(id);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onFocus);
    };
  }, [mode, refresh, syncStatus]);

  const update = useCallback((patch: Partial<PersistedState> | ((s: PersistedState) => Partial<PersistedState>)) => {
    setState((s) => ({ ...s, ...(typeof patch === "function" ? patch(s) : patch) }));
  }, []);

  /** Einstellungen einer Übung; mit Person inklusive individueller Geschwindigkeit bei 1RM */
  const settingsFor = useCallback(
    (exercise: string, athlete?: string) => exerciseSettings(exercise, state.overrides, athlete, state.athleteMvt),
    [state.overrides, state.athleteMvt],
  );

  /** Individuelle Geschwindigkeit bei 1RM setzen (null = Eintrag entfernen) */
  const setAthleteMvt = useCallback(
    (athlete: string, exercise: string, value: number | null) =>
      update((s) => {
        const m = { ...s.athleteMvt };
        const k = athleteKey(athlete, exercise);
        if (value === null || !Number.isFinite(value)) delete m[k];
        else m[k] = value;
        return { athleteMvt: m };
      }),
    [update],
  );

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
  /** Nur nach Gruppe gefiltert (Training bleibt sichtbar), z. B. für Berichte */
  const processedGroup: ProcessedSet[] = useMemo(() => {
    if (!group) return processedAll;
    const ids = new Set(group.members);
    const names = new Set(group.names ?? []);
    return processedAll.filter((s) => (s.athleteId ? ids.has(s.athleteId) : names.has(s.athlete)));
  }, [processedAll, group]);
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

  /** Daten aus diesem Browser auf den Server übernehmen (Einträge auf dem Server haben Vorrang) */
  const importLegacy = useCallback(() => {
    if (!legacy) return { added: 0, replaced: 0 };
    const ids = new Set(state.sets.map((x) => x.id));
    const prints = new Set(state.sets.map(setFingerprint));
    const fresh = legacy.sets.filter((x) => !ids.has(x.id) && !prints.has(setFingerprint(x)));
    const r = mergeSets(fresh);
    update((s) => ({
      excluded: { ...legacy.excluded, ...s.excluded },
      overrides: { ...legacy.overrides, ...s.overrides },
      athleteMvt: { ...legacy.athleteMvt, ...s.athleteMvt },
    }));
    void storage.save({ ...INITIAL, sets: [] });
    setLegacy(null);
    return r;
  }, [legacy, mergeSets, update, state.sets]);
  const discardLegacy = useCallback(() => {
    void storage.save({ ...INITIAL, sets: [] });
    setLegacy(null);
  }, []);

  return {
    ready,
    mode,
    user,
    syncStatus,
    legacy,
    importLegacy,
    discardLegacy,
    setAthleteMvt,
    processedAll,
    processedGroup,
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
