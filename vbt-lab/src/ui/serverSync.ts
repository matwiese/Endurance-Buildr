/**
 * Abgleich mit der zentralen Datenbank auf dem Firmenserver.
 *
 * Der Browser hält eine Kopie des gemeinsamen Stands. Bei jeder Änderung wird der Unterschied
 * zum zuletzt gespeicherten Stand als kleine Operationen geschickt (einzelner Satz, einzelner
 * Eintrag). So überschreiben sich gleichzeitige Änderungen mehrerer Coaches nicht gegenseitig.
 */
import type { SetRecord } from "../engine";

/** Gemeinsame Einstellungen, die eintragsweise geändert werden (wie in server/db.mjs). */
export const SHARED_MAPS = ["excluded", "overrides", "athleteMvt"] as const;
/** Gemeinsame Einstellungen, die als Ganzes ersetzt werden. */
export const SHARED_VALUES = ["romPct", "roundStep", "protocol", "groups", "lastSync", "activityFilter", "fitModel"] as const;

type MapKey = (typeof SHARED_MAPS)[number];
type ValueKey = (typeof SHARED_VALUES)[number];

export type Shared = { sets: SetRecord[] } & { [K in MapKey]: Record<string, unknown> } & { [K in ValueKey]: unknown };

export type Op =
  | { op: "upsertSets"; sets: SetRecord[] }
  | { op: "deleteSets"; ids: string[] }
  | { op: "setKey"; key: string; value: unknown }
  | { op: "setSub"; key: string; sub: string; value: unknown };

export function extractShared<T extends Shared>(s: T): Shared {
  const out = { sets: s.sets } as Shared;
  for (const k of SHARED_MAPS) out[k] = s[k] ?? {};
  for (const k of SHARED_VALUES) out[k] = s[k];
  return out;
}

const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);

/**
 * Operationen, die den Stand `prev` in `next` überführen.
 * Sätze werden über ihre Identität verglichen (unveränderte Sätze bleiben dasselbe Objekt);
 * bei gleicher ID, aber neuem Objekt wird zur Sicherheit inhaltlich verglichen.
 */
export function diffShared(prev: Shared, next: Shared): Op[] {
  const ops: Op[] = [];
  const before = new Map(prev.sets.map((s) => [s.id, s]));
  const upserts: SetRecord[] = [];
  const seen = new Set<string>();
  for (const s of next.sets) {
    seen.add(s.id);
    const old = before.get(s.id);
    if (old !== s && !(old && same(old, s))) upserts.push(s);
  }
  const deletes = prev.sets.filter((s) => !seen.has(s.id)).map((s) => s.id);
  if (deletes.length) ops.push({ op: "deleteSets", ids: deletes });
  if (upserts.length) ops.push({ op: "upsertSets", sets: upserts });

  for (const key of SHARED_MAPS) {
    const a = prev[key] ?? {};
    const b = next[key] ?? {};
    if (a === b) continue;
    for (const sub of new Set([...Object.keys(a), ...Object.keys(b)])) {
      const has = Object.prototype.hasOwnProperty.call(b, sub);
      if (!has && Object.prototype.hasOwnProperty.call(a, sub)) ops.push({ op: "setSub", key, sub, value: null });
      else if (has && !same(a[sub], b[sub])) ops.push({ op: "setSub", key, sub, value: b[sub] });
    }
  }
  for (const key of SHARED_VALUES) if (!same(prev[key], next[key])) ops.push({ op: "setKey", key, value: next[key] ?? null });
  return ops;
}

export interface ServerSnapshot {
  version: number;
  sets: SetRecord[];
  settings: Record<string, unknown>;
}

async function json<T>(res: Response): Promise<T> {
  if (!res.ok) {
    let msg = `Fehler ${res.status}`;
    try {
      msg = (await res.json()).error ?? msg;
    } catch {
      /* kein JSON */
    }
    throw new Error(msg);
  }
  return res.json() as Promise<T>;
}

export const api = {
  /** null, wenn kein Server mit Datenbank erreichbar ist (z. B. Einzeldatei oder Server ohne Datenbank) */
  async probe(): Promise<{ snapshot: ServerSnapshot; user: string | null } | null> {
    try {
      const res = await fetch("./api/data", { cache: "no-store" });
      if (!res.ok || !(res.headers.get("content-type") ?? "").includes("json")) return null;
      const snapshot = (await res.json()) as ServerSnapshot;
      if (typeof snapshot?.version !== "number" || !Array.isArray(snapshot.sets)) return null;
      let user: string | null = null;
      try {
        user = (await (await fetch("./api/me", { cache: "no-store" })).json()).user ?? null;
      } catch {
        /* egal */
      }
      return { snapshot, user };
    } catch {
      return null;
    }
  },
  async data(): Promise<ServerSnapshot> {
    return json(await fetch("./api/data", { cache: "no-store" }));
  },
  async version(): Promise<number> {
    return (await json<{ version: number }>(await fetch("./api/version", { cache: "no-store" }))).version;
  },
  async ops(ops: Op[]): Promise<{ prevVersion: number; version: number }> {
    return json(
      await fetch("./api/ops", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ops }),
      }),
    );
  },
};
