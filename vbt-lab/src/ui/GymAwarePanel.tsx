import { useEffect, useState } from "react";
import { fmtDate, mapGymAwareSets, type GaAthlete, type GaRecord } from "../engine";
import { AthletePicker } from "./AthletePicker";
import type { AppState } from "./store";

interface Status {
  configured: boolean;
  base?: string;
}
interface Probe {
  endpoint: string;
  ok: boolean;
  status: number;
  count?: number;
  fields?: string[];
  /** Beispiel-Datensatz, personenbezogene Felder sind serverseitig ausgeblendet */
  sample?: unknown;
  error?: string;
}

/** Textbericht zum Kopieren in den Chat (enthält keine Personendaten). */
function report(probes: Probe[]) {
  return probes
    .map((p) =>
      [
        `${p.endpoint} -> ${p.ok ? `OK, ${p.count ?? 0} Datensätze` : `Fehler ${p.status}: ${p.error ?? ""}`}`,
        p.fields?.length ? `  Felder: ${p.fields.join(", ")}` : "",
        p.sample ? `  Beispiel: ${JSON.stringify(p.sample)}` : "",
      ]
        .filter(Boolean)
        .join("\n"),
    )
    .join("\n\n");
}

/**
 * GymAware-Cloud-Verbindung (Phase 2).
 * Der API-Token liegt ausschließlich auf dem Server (server/server.mjs), nie im Browser.
 * Dieser Schritt prüft die Verbindung und zeigt, welche Felder die API liefert.
 */
const DAY = 24 * 3600;
const isoDay = (unix: number) => {
  const d = new Date(unix * 1000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

interface SyncResult {
  ok?: string;
  error?: string;
  details?: string[];
  activities?: [string, number][];
}

export function GymAwarePanel({ app }: { app: AppState }) {
  const { state, update, mergeSets } = app;
  const now = Math.floor(Date.now() / 1000);
  const [from, setFrom] = useState(isoDay(state.lastSync ? state.lastSync - DAY : now - 90 * DAY));
  const [to, setTo] = useState(isoDay(now));
  const [syncing, setSyncing] = useState(false);
  const [sync, setSync] = useState<SyncResult | null>(null);

  const runSync = async () => {
    setSyncing(true);
    setSync(null);
    try {
      const f = Math.floor(new Date(`${from}T00:00:00`).getTime() / 1000);
      const t = Math.floor(new Date(`${to}T23:59:59`).getTime() / 1000);
      const only = state.syncScope === "select" ? state.syncAthletes : null;
      const r = await fetch("./api/gymaware/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ from: f, to: t, athletes: only }),
      });
      const body = await r.json();
      if (!r.ok) throw new Error(body.error ?? `Fehler ${r.status}`);
      const records = body.records as GaRecord[];
      const mapped = mapGymAwareSets(records, body.athletes as GaAthlete[], state.activityFilter);
      const { added, replaced } = mapped.sets.length ? mergeSets(mapped.sets) : { added: 0, replaced: 0 };
      update({ lastSync: Math.min(t, now) });

      const acts = new Map<string, number>();
      for (const rec of records) {
        const a = String(rec.activityName ?? "").trim() || "(ohne Namen)";
        acts.set(a, (acts.get(a) ?? 0) + 1);
      }
      const details: string[] = [];
      const sk = mapped.skipped;
      if (body.notSelected) details.push(`${body.notSelected} Sätze anderer Personen nicht übernommen (Auswahl).`);
      if (sk.filtered) details.push(`${sk.filtered} Sätze aus anderen Einheiten (Filter „${state.activityFilter}“).`);
      if (sk.deleted) details.push(`${sk.deleted} in GymAware gelöschte Sätze übersprungen.`);
      if (sk.noLoad) details.push(`${sk.noLoad} Sätze ohne Last oder Zeitpunkt übersprungen.`);
      if (sk.noReps) {
        // Diagnose: welche Felder hat eine Wiederholung?
        const withReps = records.find((x) => Array.isArray(x.reps) && (x.reps as unknown[]).length);
        const keys = withReps ? Object.keys((withReps.reps as GaRecord[])[0] ?? {}).join(", ") : "–";
        details.push(`${sk.noReps} Sätze ohne lesbare Wiederholungen übersprungen. Felder einer Wiederholung: ${keys}`);
      }
      details.push(...((body.errors as string[]) ?? []));
      setSync({
        ok: `${records.length} Sätze aus GymAware geholt (${fmtDate(from)} bis ${fmtDate(to)}): ${mapped.sets.length} übernommen, davon ${added} neu und ${replaced} aktualisiert.`,
        details,
        activities: [...acts].sort((a, b) => b[1] - a[1]),
      });
    } catch (e) {
      setSync({ error: e instanceof Error ? e.message : String(e) });
    } finally {
      setSyncing(false);
    }
  };

  const [status, setStatus] = useState<Status | null | "offline">(null);
  const [probes, setProbes] = useState<Probe[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    fetch("./api/gymaware/status")
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then(setStatus, () => setStatus("offline"));
  }, []);

  const test = async () => {
    setBusy(true);
    setCopied(false);
    try {
      const r = await fetch("./api/gymaware/probe");
      setProbes((await r.json()).probes);
    } catch (e) {
      setProbes([{ endpoint: "-", ok: false, status: 0, error: String(e) }]);
    } finally {
      setBusy(false);
    }
  };

  const copy = async () => {
    if (!probes) return;
    const text = report(probes);
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // Fallback für Browser ohne Clipboard-Zugriff
      const ta = document.createElement("textarea");
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
    }
    setCopied(true);
  };

  return (
    <section className="panel">
      <h2>GymAware Cloud</h2>
      {status === null && <p className="hint">Verbindung wird geprüft …</p>}
      {status === "offline" && (
        <p className="hint">
          Die App läuft ohne Server (z. B. als einzelne HTML-Datei). Die direkte Anbindung an die GymAware Cloud braucht den
          kleinen Server aus dem Projekt (<code>npm start</code>), weil der API-Token nicht im Browser liegen darf. Der CSV-Import
          funktioniert auch ohne Server.
        </p>
      )}
      {status && status !== "offline" && !status.configured && (
        <p className="hint">
          Der Server läuft, aber es sind noch keine Zugangsdaten hinterlegt. Trage Account-ID und API-Token (GymAware Cloud →
          Settings → Tokens) in <code>server/config.local.json</code> oder als Umgebungsvariablen ein und starte den Server neu.
        </p>
      )}
      {status && status !== "offline" && status.configured && (
        <>
          <p>
            Zugangsdaten sind hinterlegt. Hol die Sätze mit allen Wiederholungen direkt aus der GymAware Cloud. Bereits
            vorhandene Sätze (auch aus CSV-Importen) werden aktualisiert, nicht verdoppelt.
          </p>
          <div className="mvt-grid">
            <label className="field">
              <span>Von</span>
              <input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} />
            </label>
            <label className="field">
              <span>Bis</span>
              <input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} />
            </label>
            <label className="field">
              <span>Nur Einheiten, deren Name enthält (optional)</span>
              <input
                type="text"
                value={state.activityFilter}
                placeholder="z. B. Test"
                onChange={(e) => update({ activityFilter: e.target.value })}
              />
            </label>
          </div>
          <AthletePicker app={app} />
          <div className="row-btns" style={{ marginTop: 12 }}>
            <button
              className="btn solid-ink"
              onClick={runSync}
              disabled={syncing || !from || !to || (state.syncScope === "select" && !state.syncAthletes.length)}
            >
              {syncing
                ? "Abgleich läuft …"
                : state.syncScope === "select"
                  ? `Jetzt aus GymAware holen (${state.syncAthletes.length} ${state.syncAthletes.length === 1 ? "Person" : "Personen"})`
                  : "Jetzt aus GymAware holen"}
            </button>
          </div>
          {state.lastSync && (
            <p className="hint below">Zuletzt abgeglichen bis {fmtDate(isoDay(state.lastSync))}.</p>
          )}
          {sync && (
            <div className={sync.error ? "msg err" : "msg ok"} role="status">
              {sync.error ?? sync.ok}
              {sync.details?.map((d, i) => (
                <div key={i} className="note">
                  {d}
                </div>
              ))}
            </div>
          )}
          {sync?.activities && sync.activities.length > 0 && (
            <details className="acts">
              <summary>Einheiten im Zeitraum ({sync.activities.length})</summary>
              <p className="hint">Anklicken, um nur diese Einheit zu übernehmen, dann erneut holen.</p>
              <div className="chips">
                {sync.activities.map(([name, n]) => (
                  <button key={name} className="chip" onClick={() => update({ activityFilter: name === "(ohne Namen)" ? "" : name })}>
                    {name} <span className="muted">{n}</span>
                  </button>
                ))}
              </div>
            </details>
          )}

          <details className="acts">
            <summary>Verbindung prüfen (Diagnose)</summary>
          <div className="row-btns">
            <button className="btn" onClick={test} disabled={busy}>
              {busy ? "Prüfe … (kann bis zu einer Minute dauern)" : "Verbindung testen"}
            </button>
            {probes && (
              <button className="btn" onClick={copy}>
                {copied ? "Kopiert – jetzt im Chat einfügen" : "Ergebnis kopieren"}
              </button>
            )}
          </div>
          {probes && (
            <>
              <table className="tbl compact" style={{ marginTop: 12 }}>
                <thead>
                  <tr>
                    <th>Endpunkt</th>
                    <th>Ergebnis</th>
                    <th>Felder</th>
                  </tr>
                </thead>
                <tbody>
                  {probes.map((p, i) => (
                    <tr key={i}>
                      <td>
                        <code>{p.endpoint}</code>
                      </td>
                      <td className={p.ok ? "okc" : "bad"}>
                        {p.ok ? `OK, ${p.count ?? 0} Datensätze` : `Fehler ${p.status || ""}`}
                        {!p.ok && p.error && <div className="note">{p.error}</div>}
                      </td>
                      <td className="note">{p.fields?.join(", ")}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="hint below">
                Der Bericht enthält Feldnamen, Fehlermeldungen und je einen Beispiel-Datensatz. Namen, Geburtsdaten, Fotos und
                Personen-IDs sind ausgeblendet.
              </p>
            </>
          )}
          </details>
        </>
      )}
    </section>
  );
}
