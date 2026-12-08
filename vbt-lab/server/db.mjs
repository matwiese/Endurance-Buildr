/**
 * Zentrale Datenbank (SQLite, eine Datei) für den Betrieb mit mehreren Coaches.
 *
 * Gespeichert werden Sätze und gemeinsame Einstellungen. Jede Änderung erhöht eine
 * Versionsnummer; die Browser fragen sie regelmäßig ab und laden bei Änderungen neu.
 * Änderungen kommen als kleine Operationen (einzelner Satz, einzelner Eintrag einer Liste),
 * damit sich gleichzeitige Änderungen mehrerer Coaches nicht gegenseitig überschreiben.
 */
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";

/** Einstellungen, die alle Coaches teilen. Maps können eintragsweise geändert werden. */
export const SHARED_MAPS = ["excluded", "overrides", "athleteMvt"];
export const SHARED_VALUES = ["romPct", "roundStep", "protocol", "groups", "lastSync", "activityFilter", "fitModel"];

export function openDb(path) {
  mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS sets (
      id TEXT PRIMARY KEY,
      data TEXT NOT NULL,
      updated_at INTEGER NOT NULL,
      updated_by TEXT
    );
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at INTEGER NOT NULL,
      updated_by TEXT
    );
    CREATE TABLE IF NOT EXISTS changelog (
      version INTEGER PRIMARY KEY,
      at INTEGER NOT NULL,
      user TEXT,
      summary TEXT NOT NULL
    );
    INSERT OR IGNORE INTO meta (key, value) VALUES ('version', '0'), ('schema', '1');
  `);

  const q = {
    version: db.prepare("SELECT value FROM meta WHERE key = 'version'"),
    setVersion: db.prepare("UPDATE meta SET value = ? WHERE key = 'version'"),
    allSets: db.prepare("SELECT data FROM sets"),
    upsertSet: db.prepare(
      "INSERT INTO sets (id, data, updated_at, updated_by) VALUES (?, ?, ?, ?) " +
        "ON CONFLICT(id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at, updated_by = excluded.updated_by",
    ),
    deleteSet: db.prepare("DELETE FROM sets WHERE id = ?"),
    allSettings: db.prepare("SELECT key, value FROM settings"),
    getSetting: db.prepare("SELECT value FROM settings WHERE key = ?"),
    putSetting: db.prepare(
      "INSERT INTO settings (key, value, updated_at, updated_by) VALUES (?, ?, ?, ?) " +
        "ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by",
    ),
    log: db.prepare("INSERT INTO changelog (version, at, user, summary) VALUES (?, ?, ?, ?)"),
    countSets: db.prepare("SELECT COUNT(*) AS n FROM sets"),
  };

  const version = () => Number(q.version.get().value);

  function snapshot() {
    const settings = {};
    for (const r of q.allSettings.all()) settings[r.key] = JSON.parse(r.value);
    return { version: version(), sets: q.allSets.all().map((r) => JSON.parse(r.data)), settings };
  }

  /** Prüft eine Operation, bevor irgendetwas geschrieben wird. */
  function validate(op) {
    switch (op?.op) {
      case "upsertSets":
        if (!Array.isArray(op.sets)) throw new Error("upsertSets: sets fehlt");
        for (const s of op.sets)
          if (!s || typeof s.id !== "string" || !s.athlete || !s.exercise || !s.date || !Array.isArray(s.reps))
            throw new Error("upsertSets: ungültiger Satz");
        return;
      case "deleteSets":
        if (!Array.isArray(op.ids) || op.ids.some((x) => typeof x !== "string")) throw new Error("deleteSets: ids fehlt");
        return;
      case "setKey":
        if (!SHARED_VALUES.includes(op.key) && !SHARED_MAPS.includes(op.key)) throw new Error(`Unbekannte Einstellung ${op.key}`);
        return;
      case "setSub":
        if (!SHARED_MAPS.includes(op.key) || typeof op.sub !== "string") throw new Error(`Ungültige Änderung an ${op.key}`);
        return;
      default:
        throw new Error(`Unbekannte Operation ${op?.op}`);
    }
  }

  /**
   * Führt mehrere Operationen in einer Transaktion aus.
   * @returns {{prevVersion:number, version:number}}
   */
  function apply(ops, user) {
    if (!Array.isArray(ops) || !ops.length) return { prevVersion: version(), version: version() };
    ops.forEach(validate);
    const now = Date.now();
    const summary = [];
    db.exec("BEGIN IMMEDIATE");
    try {
      const prev = version();
      for (const op of ops) {
        if (op.op === "upsertSets") {
          for (const s of op.sets) q.upsertSet.run(s.id, JSON.stringify(s), now, user ?? null);
          summary.push(`${op.sets.length} Sätze gespeichert`);
        } else if (op.op === "deleteSets") {
          for (const id of op.ids) q.deleteSet.run(id);
          summary.push(`${op.ids.length} Sätze gelöscht`);
        } else if (op.op === "setKey") {
          q.putSetting.run(op.key, JSON.stringify(op.value ?? null), now, user ?? null);
          summary.push(`Einstellung ${op.key}`);
        } else if (op.op === "setSub") {
          const row = q.getSetting.get(op.key);
          const map = row ? (JSON.parse(row.value) ?? {}) : {};
          if (op.value === null || op.value === undefined) delete map[op.sub];
          else map[op.sub] = op.value;
          q.putSetting.run(op.key, JSON.stringify(map), now, user ?? null);
          summary.push(`Einstellung ${op.key}`);
        }
      }
      const next = prev + 1;
      q.setVersion.run(String(next));
      q.log.run(next, now, user ?? null, [...new Set(summary)].join(", "));
      db.exec("COMMIT");
      return { prevVersion: prev, version: next };
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  }

  /** Sicherung im laufenden Betrieb (konsistente Kopie der Datenbankdatei). */
  function backupTo(file) {
    db.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
  }

  return { snapshot, apply, version, backupTo, countSets: () => q.countSets.get().n, close: () => db.close() };
}
