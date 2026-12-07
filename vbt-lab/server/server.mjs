#!/usr/bin/env node
/**
 * Force-Velocity-Lab – kleiner Server ohne Abhängigkeiten (Node ≥ 18).
 *
 *  - liefert die gebaute Webapp aus (dist/)
 *  - hält den GymAware-API-Token serverseitig; der Browser sieht ihn nie
 *  - optional: Passwortschutz für die ganze App (APP_PASSWORD)
 *
 * Konfiguration über Umgebungsvariablen oder server/config.local.json:
 *   GYMAWARE_ACCOUNT_ID   Account-ID aus GymAware Cloud → Settings → Tokens
 *   GYMAWARE_TOKEN        API-Token aus derselben Seite
 *   GYMAWARE_BASE         Standard: https://cloud.gymaware.com/api
 *   GYMAWARE_AUTH         "basic" (Standard: Account-ID als Benutzer, Token als Passwort) oder "bearer"
 *   APP_USER / APP_PASSWORD  Zugangsschutz für die App (empfohlen, sobald der Server im Netz erreichbar ist)
 *   HOST / PORT           Standard 127.0.0.1:8787
 *
 * Hinweis: Die genauen Endpunkte, Parameter und Felder der GymAware-API sind noch nicht
 * mit echten Zugangsdaten geprüft. Der Endpunkt /api/gymaware/probe dient genau dazu.
 */
import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { existsSync, readFileSync } from "node:fs";
import { dirname, extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const DIST = join(here, "..", "dist");

const fileCfg = (() => {
  const p = join(here, "config.local.json");
  if (!existsSync(p)) return {};
  try {
    return JSON.parse(readFileSync(p, "utf8"));
  } catch (e) {
    console.error("server/config.local.json ist kein gültiges JSON:", e.message);
    return {};
  }
})();
const cfg = (envKey, fileKey, dflt) => process.env[envKey] ?? fileCfg[fileKey] ?? dflt;

const GA = {
  accountId: cfg("GYMAWARE_ACCOUNT_ID", "accountId"),
  token: cfg("GYMAWARE_TOKEN", "token"),
  base: String(cfg("GYMAWARE_BASE", "base", "https://cloud.gymaware.com/api")).replace(/\/$/, ""),
  auth: cfg("GYMAWARE_AUTH", "auth", "basic"),
};
const APP_USER = cfg("APP_USER", "appUser", "coach");
const APP_PASSWORD = cfg("APP_PASSWORD", "appPassword");
const HOST = cfg("HOST", "host", "127.0.0.1");
const PORT = Number(cfg("PORT", "port", 8787));

const gaConfigured = () => !!(GA.token && (GA.auth === "bearer" || GA.accountId));

function gaHeaders() {
  const h = { Accept: "application/json" };
  if (GA.auth === "bearer") h.Authorization = `Bearer ${GA.token}`;
  else h.Authorization = "Basic " + Buffer.from(`${GA.accountId}:${GA.token}`).toString("base64");
  return h;
}

/** GymAware liefert newline-getrenntes JSON; zur Sicherheit auch normales JSON akzeptieren. */
function parseJsonStream(text) {
  const t = text.trim();
  if (!t) return [];
  try {
    const v = JSON.parse(t);
    return Array.isArray(v) ? v : [v];
  } catch {
    return t
      .split(/\r?\n/)
      .filter(Boolean)
      .map((l) => JSON.parse(l));
  }
}

async function gaGet(path, params = {}) {
  const url = new URL(GA.base + path);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, String(v));
  const res = await fetch(url, { headers: gaHeaders(), signal: AbortSignal.timeout(30000) });
  const text = await res.text();
  return { res, text };
}

/** Felder, die Personen identifizieren können – werden in Testberichten nie angezeigt. */
const PERSONAL_RE = /name|athlete|born|birth|photo|email|jersey|position|note|comment|phone|address|squad|team|sport/i;
const isPersonal = (key) => PERSONAL_RE.test(key) && !/exercise|unit|type|activity/i.test(key);

/** Beispiel-Datensatz ohne personenbezogene Felder (nur zum Abgleich der Feldformate). */
function scrub(row) {
  if (!row || typeof row !== "object") return row;
  const out = {};
  for (const [k, v] of Object.entries(row)) {
    if (isPersonal(k)) out[k] = "«ausgeblendet»";
    else if (Array.isArray(v)) out[k] = { listeMitEintraegen: v.length, ersterEintrag: scrub(v[0]) };
    else if (v && typeof v === "object") out[k] = scrub(v);
    else out[k] = v;
  }
  return out;
}

async function attempt(path, params) {
  // In der Anzeige werden personenbezogene Parameter (z. B. athleteReference) maskiert
  const shown = Object.fromEntries(Object.entries(params).map(([k, v]) => [k, isPersonal(k) ? "«ID»" : v]));
  const endpoint = path + (Object.keys(shown).length ? "?" + new URLSearchParams(shown) : "");
  try {
    const { res, text } = await gaGet(path, params);
    if (!res.ok) {
      // Fehlertext von GymAware (gekürzt) hilft beim Finden der richtigen Parameter
      return { endpoint, ok: false, status: res.status, error: text.replace(/\s+/g, " ").trim().slice(0, 300) || res.statusText };
    }
    const rows = parseJsonStream(text);
    const fields = [...new Set(rows.slice(0, 50).flatMap((r) => Object.keys(r ?? {})))];
    return { endpoint, ok: true, status: res.status, count: rows.length, fields, sample: scrub(rows[0]), rows };
  } catch (e) {
    return { endpoint, ok: false, status: 0, error: e.message };
  }
}

/**
 * Testet die Endpunkte mit mehreren Parameter-Varianten (die genaue Schreibweise der
 * GymAware-API ist noch unbekannt) und meldet Anzahl, Feldnamen, einen Beispiel-Datensatz
 * ohne Personendaten und die Fehlermeldungen von GymAware.
 */
async function probe() {
  const now = Math.floor(Date.now() / 1000);
  const day = 24 * 3600;
  const iso = (t) => new Date(t * 1000).toISOString().slice(0, 10);
  const probes = [];
  const push = (r) => {
    const { rows, ...rest } = r;
    probes.push(rest);
    return r;
  };

  const ath = push(await attempt("/athletes", {}));
  for (const path of ["/squads", "/squad"]) {
    const g = push(await attempt(path, {}));
    if (g.ok) break;
  }
  const someAthlete = ath.rows?.find((a) => !a.deleted) ?? ath.rows?.[0];
  const athRef = someAthlete?.athleteReference ?? someAthlete?.reference;

  const variants = [
    { start: now - 14 * day, end: now },
    { start: (now - 14 * day) * 1000, end: now * 1000 },
    { start: iso(now - 14 * day), end: iso(now) },
    { startDate: iso(now - 14 * day), endDate: iso(now) },
    { from: now - 14 * day, to: now },
    { modifiedSince: now - 14 * day },
    {},
    ...(athRef ? [{ athleteReference: athRef }, { athleteReference: athRef, start: now - 365 * day, end: now }] : []),
  ];

  let summaries = null;
  for (const v of variants) {
    const r = push(await attempt("/summaries", v));
    if (r.ok) {
      summaries = r;
      if (r.count > 0) break;
    }
  }

  // Reps: zuerst mit denselben Parametern, dann mit einer Satz-Referenz aus /summaries
  const set = summaries?.rows?.[0];
  const setKeys = set ? Object.keys(set).filter((k) => /set.*(ref|id)|^reference$|^id$/i.test(k)) : [];
  const repVariants = [
    { start: now - 14 * day, end: now },
    ...setKeys.flatMap((k) => [{ [k]: set[k] }, { setReference: set[k] }, { setId: set[k] }]),
    ...variants.slice(1, 3),
  ];
  const seen = new Set();
  for (const v of repVariants) {
    const key = JSON.stringify(v);
    if (seen.has(key)) continue;
    seen.add(key);
    const r = push(await attempt("/reps", v));
    if (r.ok && r.count > 0) break;
  }
  return probes;
}

/** Athlet:innen aus GymAware, mit einheitlicher ID (athleteReference, sonst reference). */
async function loadAthletes() {
  const r = await gaGet("/athletes");
  if (!r.res.ok) throw new Error(`GymAware /athletes: Fehler ${r.res.status}`);
  return parseJsonStream(r.text).map((a) => ({
    id: String(a.athleteReference || a.reference),
    reference: a.reference,
    athleteReference: a.athleteReference,
    firstName: a.firstName,
    lastName: a.lastName,
    deleted: a.deleted,
  }));
}

/** Ordnet jede bekannte Kennung (reference oder athleteReference) der einheitlichen ID zu. */
function aliasMap(athletes) {
  const m = new Map();
  for (const a of athletes) {
    m.set(String(a.id), a.id);
    if (a.reference != null) m.set(String(a.reference), a.id);
    if (a.athleteReference) m.set(String(a.athleteReference), a.id);
  }
  return m;
}

/**
 * Gruppen (Squads) aus GymAware. Der genaue Endpunkt und die Feldnamen sind noch nicht mit
 * echten Daten geprüft; daher werden mehrere Varianten versucht und tolerant gelesen.
 */
async function loadGroups(athletes) {
  const alias = aliasMap(athletes);
  const tried = [];
  for (const path of ["/squads", "/squad", "/groups"]) {
    let r;
    try {
      r = await gaGet(path);
    } catch (e) {
      tried.push(`${path}: ${e.message}`);
      continue;
    }
    if (!r.res.ok) {
      tried.push(`${path}: Fehler ${r.res.status}`);
      continue;
    }
    const rows = parseJsonStream(r.text);
    const groups = rows
      .filter((g) => g && typeof g === "object" && !g.deleted)
      .map((g) => {
        const name = g.name ?? g.squadName ?? g.displayName ?? g.title ?? `Gruppe ${g.reference ?? g.id ?? ""}`;
        const arr =
          ["athletes", "athleteReferences", "members", "athleteIds", "athleteRefs"].map((k) => g[k]).find(Array.isArray) ??
          Object.values(g).find(Array.isArray) ??
          [];
        const members = [
          ...new Set(
            arr
              .map((m) => (m && typeof m === "object" ? (m.athleteReference ?? m.reference ?? m.id) : m))
              .filter((x) => x != null)
              .map((x) => alias.get(String(x)))
              .filter(Boolean),
          ),
        ];
        return { id: String(g.reference ?? g.squadReference ?? g.id ?? name), name: String(name).trim(), members };
      });
    const fields = [...new Set(rows.slice(0, 20).flatMap((g) => Object.keys(g ?? {})))];
    return { endpoint: path, groups, fields, tried };
  }
  return { endpoint: null, groups: [], fields: [], tried };
}

/**
 * Holt alle Sätze mit Wiederholungen im Zeitraum [from, to] (Unix-Sekunden).
 * GymAware lehnt zu lange Zeiträume ab; daher Fenster von 14 Tagen, bei Fehler 400 halbiert.
 */
async function syncRange(from, to, onlyAthletes = null) {
  const athletes = await loadAthletes();
  const alias = aliasMap(athletes);
  const wanted = onlyAthletes?.length ? new Set(onlyAthletes.map((x) => alias.get(String(x)) ?? String(x))) : null;
  let notSelected = 0;

  const byRef = new Map();
  const windows = [];
  const errors = [];
  const MIN = 24 * 3600;
  const queue = [];
  for (let t = from; t < to; t += 14 * 24 * 3600) queue.push([t, Math.min(to, t + 14 * 24 * 3600)]);
  while (queue.length) {
    const [a, b] = queue.shift();
    const { res, text } = await gaGet("/reps", { start: a, end: b });
    if (res.status === 400 && b - a > MIN) {
      const mid = Math.floor((a + b) / 2);
      queue.unshift([a, mid], [mid, b]);
      continue;
    }
    if (!res.ok) {
      errors.push(`${new Date(a * 1000).toISOString().slice(0, 10)}–${new Date(b * 1000).toISOString().slice(0, 10)}: Fehler ${res.status} ${text.slice(0, 200)}`);
      continue;
    }
    const rows = parseJsonStream(text);
    windows.push({ start: a, end: b, count: rows.length });
    for (const r of rows) {
      if (!r || r.reference == null) continue;
      if (wanted && !wanted.has(alias.get(String(r.athleteReference)) ?? String(r.athleteReference))) {
        notSelected++;
        continue;
      }
      byRef.set(String(r.reference), r);
    }
  }
  // Nur die Personen zurückgeben, die im Ergebnis vorkommen bzw. ausgewählt sind
  const used = new Set([...byRef.values()].map((r) => alias.get(String(r.athleteReference)) ?? String(r.athleteReference)));
  return { athletes: athletes.filter((a) => used.has(a.id)), records: [...byRef.values()], windows, errors, notSelected };
}

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".json": "application/json",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
};

const SECURITY_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "X-Frame-Options": "DENY",
};

async function readJson(req, limit = 1_000_000) {
  let size = 0;
  const chunks = [];
  for await (const c of req) {
    size += c.length;
    if (size > limit) throw new Error("Anfrage zu groß");
    chunks.push(c);
  }
  return chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : {};
}

function send(res, code, body, type = "application/json; charset=utf-8") {
  res.writeHead(code, { "Content-Type": type, "Cache-Control": "no-store", ...SECURITY_HEADERS });
  res.end(typeof body === "string" || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}

function authorized(req) {
  if (!APP_PASSWORD) return true;
  const h = req.headers.authorization ?? "";
  if (!h.startsWith("Basic ")) return false;
  const [u, ...p] = Buffer.from(h.slice(6), "base64").toString().split(":");
  return u === APP_USER && p.join(":") === APP_PASSWORD;
}

async function serveStatic(req, res) {
  const urlPath = decodeURIComponent(new URL(req.url, "http://x").pathname);
  let file = normalize(join(DIST, urlPath));
  if (!file.startsWith(DIST)) return send(res, 403, "Verboten", "text/plain");
  try {
    if ((await stat(file)).isDirectory()) file = join(file, "index.html");
  } catch {
    file = join(DIST, "index.html");
  }
  try {
    const body = await readFile(file);
    res.writeHead(200, {
      "Content-Type": MIME[extname(file)] ?? "application/octet-stream",
      "Cache-Control": file.includes(`${join("dist", "assets")}`) ? "public, max-age=31536000, immutable" : "no-cache",
      ...SECURITY_HEADERS,
    });
    res.end(body);
  } catch {
    send(res, 404, "Die Webapp ist noch nicht gebaut. Bitte zuerst `npm run build` ausführen.", "text/plain; charset=utf-8");
  }
}

const server = createServer(async (req, res) => {
  if (!authorized(req)) {
    res.writeHead(401, { "WWW-Authenticate": 'Basic realm="Force-Velocity-Lab", charset="UTF-8"', ...SECURITY_HEADERS });
    return res.end("Anmeldung erforderlich");
  }
  const { pathname } = new URL(req.url, "http://x");
  try {
    if (pathname === "/api/gymaware/status") return send(res, 200, { configured: gaConfigured(), base: GA.base });
    if (pathname === "/api/gymaware/probe") {
      if (!gaConfigured()) return send(res, 400, { probes: [], error: "Keine Zugangsdaten hinterlegt." });
      return send(res, 200, { probes: await probe() });
    }
    if (pathname.startsWith("/api/gymaware/") && pathname !== "/api/gymaware/status" && !gaConfigured())
      return send(res, 400, { error: "Keine Zugangsdaten hinterlegt." });
    if (pathname === "/api/gymaware/athletes") {
      const list = (await loadAthletes())
        .filter((a) => !a.deleted)
        .map((a) => ({ id: a.id, firstName: a.firstName ?? "", lastName: a.lastName ?? "" }));
      return send(res, 200, { athletes: list });
    }
    if (pathname === "/api/gymaware/groups") return send(res, 200, await loadGroups(await loadAthletes()));
    if (pathname === "/api/gymaware/sync") {
      // POST {from, to, athletes?: string[]} – GET mit ?from=&to= bleibt für einfache Aufrufe erlaubt
      const body = req.method === "POST" ? await readJson(req) : Object.fromEntries(new URL(req.url, "http://x").searchParams);
      const to = Math.floor(Number(body.to) || Date.now() / 1000);
      const from = Math.floor(Number(body.from) || to - 90 * 24 * 3600);
      if (!(from < to) || to - from > 5 * 366 * 24 * 3600) return send(res, 400, { error: "Ungültiger Zeitraum (höchstens 5 Jahre)." });
      const only = Array.isArray(body.athletes) ? body.athletes.map(String) : null;
      return send(res, 200, await syncRange(from, to, only));
    }
    if (pathname.startsWith("/api/")) return send(res, 404, { error: "Unbekannter Endpunkt" });
    if (req.method !== "GET" && req.method !== "HEAD") return send(res, 405, "Methode nicht erlaubt", "text/plain");
    return serveStatic(req, res);
  } catch (e) {
    console.error(e);
    return send(res, 500, { error: "Interner Fehler" });
  }
});

server.on("error", (e) => {
  if (e.code === "EADDRINUSE") {
    console.error(`\nPort ${PORT} ist schon belegt – die App läuft vermutlich bereits in einem anderen Fenster.`);
    console.error(`Öffne einfach http://${HOST}:${PORT} im Browser.`);
    console.error(`Oder: anderes Fenster schließen, oder einen anderen Port wählen (Windows: "set PORT=8788", Mac: "PORT=8788 npm start").\n`);
  } else {
    console.error("Server konnte nicht starten:", e.message);
  }
  process.exit(1);
});

server.listen(PORT, HOST, () => {
  console.log(`Force-Velocity-Lab läuft auf http://${HOST}:${PORT}`);
  console.log(`GymAware-Zugang: ${gaConfigured() ? "hinterlegt" : "nicht hinterlegt"} (${GA.base})`);
  if (!APP_PASSWORD && HOST !== "127.0.0.1" && HOST !== "localhost")
    console.warn("WARNUNG: Server ist im Netz erreichbar, aber APP_PASSWORD ist nicht gesetzt.");
});
