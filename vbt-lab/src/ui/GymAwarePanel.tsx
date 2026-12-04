import { useEffect, useState } from "react";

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
  error?: string;
}

/**
 * GymAware-Cloud-Verbindung (Phase 2).
 * Der API-Token liegt ausschließlich auf dem Server (server/server.mjs), nie im Browser.
 * Dieser Schritt prüft die Verbindung und zeigt, welche Felder die API liefert.
 */
export function GymAwarePanel() {
  const [status, setStatus] = useState<Status | null | "offline">(null);
  const [probes, setProbes] = useState<Probe[] | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetch("./api/gymaware/status")
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then(setStatus, () => setStatus("offline"));
  }, []);

  const test = async () => {
    setBusy(true);
    try {
      const r = await fetch("./api/gymaware/probe");
      setProbes((await r.json()).probes);
    } catch (e) {
      setProbes([{ endpoint: "-", ok: false, status: 0, error: String(e) }]);
    } finally {
      setBusy(false);
    }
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
            Zugangsdaten sind hinterlegt ({status.base}). Der automatische Import wird im nächsten Schritt freigeschaltet, sobald
            die Felder der API mit echten Daten geprüft sind.
          </p>
          <button className="btn" onClick={test} disabled={busy}>
            {busy ? "Prüfe …" : "Verbindung testen"}
          </button>
          {probes && (
            <table className="tbl compact" style={{ marginTop: 12 }}>
              <thead>
                <tr>
                  <th>Endpunkt</th>
                  <th>Ergebnis</th>
                  <th>Felder</th>
                </tr>
              </thead>
              <tbody>
                {probes.map((p) => (
                  <tr key={p.endpoint}>
                    <td>
                      <code>{p.endpoint}</code>
                    </td>
                    <td className={p.ok ? "okc" : "bad"}>
                      {p.ok ? `OK, ${p.count ?? 0} Datensätze` : `Fehler ${p.status || ""} ${p.error ?? ""}`}
                    </td>
                    <td className="note">{p.fields?.join(", ")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </>
      )}
    </section>
  );
}
