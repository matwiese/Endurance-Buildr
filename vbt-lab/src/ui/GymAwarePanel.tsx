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
export function GymAwarePanel() {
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
            Zugangsdaten sind hinterlegt ({status.base}). Der automatische Import wird im nächsten Schritt freigeschaltet, sobald
            die Felder der API mit echten Daten geprüft sind.
          </p>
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
        </>
      )}
    </section>
  );
}
