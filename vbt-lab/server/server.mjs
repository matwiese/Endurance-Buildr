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

/** Testet die bekannten Endpunkte und meldet nur Anzahl und Feldnamen (keine Personendaten). */
async function probe() {
  const now = Math.floor(Date.now() / 1000);
  const from = now - 90 * 24 * 3600;
  const targets = [
    ["/athletes", {}],
    ["/summaries", { start: from, end: now }],
    ["/reps", { start: from, end: now }],
  ];
  const probes = [];
  for (const [path, params] of targets) {
    const endpoint = path + (Object.keys(params).length ? "?" + new URLSearchParams(params) : "");
    try {
      const { res, text } = await gaGet(path, params);
      if (!res.ok) {
        probes.push({ endpoint, ok: false, status: res.status, error: res.statusText });
        continue;
      }
      const rows = parseJsonStream(text);
      const fields = [...new Set(rows.slice(0, 50).flatMap((r) => Object.keys(r ?? {})))];
      probes.push({ endpoint, ok: true, status: res.status, count: rows.length, fields });
    } catch (e) {
      probes.push({ endpoint, ok: false, status: 0, error: e.message });
    }
  }
  return probes;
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
