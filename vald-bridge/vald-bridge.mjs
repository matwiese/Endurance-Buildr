#!/usr/bin/env node
/* =====================================================================================================
   VALD-Bridge für die Isometrie Kraft-Zeit-Analyse (Endurance-Buildr), übernommen aus Auswertungstools/vald-bridge
   -----------------------------------------------------------------------------------------------------
   Kleiner lokaler Server (Node.js ≥ 18, keine Zusatzpakete). Er
     • hält Client-ID / Client-Secret der VALD-API sicher auf deinem Rechner (nie im Browser),
     • holt und cached das Zugriffstoken (OAuth2 Client Credentials),
     • fragt Tenants, Gruppen, Athleten (Profiles) und ForceDecks-Tests ab,
     • lädt die Roh-Kraftdaten eines Tests, schneidet sie in Einzelsprünge (Trials) und liefert sie
       als CSV im ForceDecks-Stil an die App,
     • liefert auf http://127.0.0.1:8787/ auch direkt die App aus (dann gibt es keine Browser-Sperren).

   Start:   node vald-bridge.mjs                  (Zugangsdaten aus .env oder Umgebungsvariablen)
            node vald-bridge.mjs --mock ./csv     (Testbetrieb ohne VALD-Zugang, mit lokalen ForceDecks-CSVs)

   Quellen (VALD Knowledge Base): „How to integrate with VALD APIs“, „External ForceDecks API“,
   „External Profiles API“, „External Tenants API“.
   ===================================================================================================== */
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execFile } from "node:child_process";
import os from "node:os";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
if (args.includes("--setup")) await setup();   /* Zugangsdaten einrichten: schreibt .env neben das Skript und endet */
async function setup() {
  const { createInterface } = await import("node:readline");
  const rl = createInterface({ input: process.stdin, terminal: false });
  const queue = [], waiting = []; let ended = false;
  rl.on("line", l => { const w = waiting.shift(); if (w) w(l); else queue.push(l); });
  rl.on("close", () => { ended = true; while (waiting.length) waiting.shift()(""); });
  rl.question = q => { process.stdout.write(q); return queue.length ? Promise.resolve(queue.shift()) : ended ? Promise.resolve("") : new Promise(r => waiting.push(r)); };
  console.log("VALD-Zugangsdaten einrichten (aus der E-Mail von support@vald.com). Die Werte bleiben nur auf diesem Rechner.\n");
  const id = (await rl.question("Client-ID:     ")).trim();
  const secret = (await rl.question("Client-Secret: ")).trim();
  const reg = ((await rl.question("Region (euw = Europa, use = USA, aue = Australien) [euw]: ")).trim() || "euw").toLowerCase();
  rl.close();
  if (!id || !secret) { console.log("\nAbgebrochen: Client-ID und Client-Secret werden gebraucht."); process.exit(1); }
  const file = path.join(HERE, ".env");
  fs.writeFileSync(file, `# VALD-Zugangsdaten – nie weitergeben oder in ein Git-Repository hochladen\nVALD_CLIENT_ID=${id}\nVALD_CLIENT_SECRET=${secret}\nVALD_REGION=${reg}\n`, { mode: 0o600 });
  console.log(`\nGespeichert: ${file}\nJetzt die Bridge (neu) starten: start-windows.bat bzw. start-mac.command.`);
  process.exit(0);
}
const MOCK_DIR = args.includes("--mock") ? path.resolve(args[args.indexOf("--mock") + 1] || path.join(HERE, "mock")) : null;

// ---------- Konfiguration (.env neben dem Skript oder Umgebungsvariablen) ----------
// Robust gegen typische Stolpersteine: Datei heißt „.env.txt“/„env“ (Windows blendet Endungen aus), liegt einen Ordner höher,
// ist als UTF-16 gespeichert (Windows-Editor) oder die Werte stehen noch in „.env.beispiel“. Platzhalter zählen nicht.
const PLACEHOLDER = /^(|hier-.*|<.*>|xxx+|\.\.\.)$/i;
function readText(file) {
  const b = fs.readFileSync(file);
  if (b[0] === 0xff && b[1] === 0xfe) return b.slice(2).toString("utf16le");
  if (b[0] === 0xfe && b[1] === 0xff) { const x = Buffer.from(b.slice(2)); x.swap16(); return x.toString("utf16le"); }
  return b.toString("utf8").replace(/^\uFEFF/, "");
}
function parseEnv(file) {
  const out = {};
  for (const line of readText(file).split(/\r?\n/)) {
    if (line.trim().startsWith("#")) continue;
    const m = /^\s*(?:export\s+|set\s+)?([A-Za-z0-9_]+)\s*[=:]\s*(.*?)\s*$/.exec(line); if (!m) continue;
    out[m[1].toUpperCase()] = m[2].replace(/\s+#.*$/, "").trim().replace(/^["']|["']$/g, "").trim();
  }
  return out;
}
const ENV_NAMES = [".env", ".env.txt", "env", "env.txt", "vald.env"];
const ENV_DIRS = [HERE, path.join(HERE, "..")];
let ENV_FILE = null;
let ENV_SEEN = [];
/* Auch Kopien wie „.env - Kopie“, „.env (1)“, „env.env“ oder „xyz.env“ werden gefunden; „.env.beispiel“ zählt nur mit echten Werten.
   Wird beim Start und erneut bei jeder Anfrage ohne Zugangsdaten gelesen: eine nachträglich kopierte .env wirkt ohne Neustart. */
function envCandidates(dir) {
  let list = []; try { list = fs.readdirSync(dir); } catch { return []; }
  const extra = list.filter(n => /^\.?env\b|\.env\b/i.test(n) && !ENV_NAMES.includes(n) && !/beispiel|example|sample/i.test(n)).sort();
  const late = list.filter(n => /beispiel|example|sample/i.test(n) && /env/i.test(n)).sort();
  return [...ENV_NAMES, ...extra, ...late].map(n => path.join(dir, n));
}
function loadEnv() {
  if (CFG_FROM_PROCESS) return;
  ENV_FILE = null; ENV_SEEN = [];
  for (const dir of ENV_DIRS) for (const f of envCandidates(dir)) {
    if (ENV_FILE) break;
    let st; try { st = fs.statSync(f); } catch { continue; }
    if (!st.isFile() || st.size > 64 * 1024) continue;
    let v = {}; try { v = parseEnv(f); } catch { continue; }
    ENV_SEEN.push(path.relative(HERE, f) || path.basename(f));
    const id = v.VALD_CLIENT_ID || v.CLIENT_ID, secret = v.VALD_CLIENT_SECRET || v.CLIENT_SECRET;
    if (id && secret && !PLACEHOLDER.test(id) && !PLACEHOLDER.test(secret)) {
      ENV_FILE = f;
      if (cfgReady) { CFG.clientId = id; CFG.clientSecret = secret; if (v.VALD_REGION) setRegion(v.VALD_REGION); token = { value: null, exp: 0 }; }
      else { process.env.VALD_CLIENT_ID = id; process.env.VALD_CLIENT_SECRET = secret; for (const [k, val] of Object.entries(v)) if (!(k in process.env)) process.env[k] = val; }
    }
  }
  if (ENV_FILE && path.basename(ENV_FILE) !== ".env") console.log(`ℹ Zugangsdaten aus „${path.relative(process.cwd(), ENV_FILE)}“ gelesen (empfohlen ist der Name „.env“ im Ordner der Bridge).`);
}
const CFG_FROM_PROCESS = !!(process.env.VALD_CLIENT_ID && process.env.VALD_CLIENT_SECRET);
let cfgReady = false;
loadEnv();
function credHint() {
  return `Keine Zugangsdaten gefunden. Gesucht: Datei „.env“ im Ordner ${HERE}` +
    (ENV_SEEN.length ? ` (gefunden, aber ohne gültige Client-ID/Secret: ${ENV_SEEN.join(", ")})` : " (keine solche Datei vorhanden)") +
    `. Die .env muss direkt neben vald-bridge.mjs liegen und die Zeilen VALD_CLIENT_ID=… und VALD_CLIENT_SECRET=… enthalten. Einfachste Lösung: „zugangsdaten-einrichten“ im Ordner der Bridge doppelklicken (oder „node vald-bridge.mjs --setup“).`;
}
// App, die unter http://127.0.0.1:8787/ ausgeliefert wird: erste vorhandene Datei
function findApp() {
  /* Vorrang hat die App im Ordner darüber (Paket: Sportmotorische_Auswertung/), damit ein Update nur dort ersetzt werden muss */
  const cand = [path.join(HERE, "..", "Isometrie_Kraftanalyse.html"), path.join(HERE, "Isometrie_Kraftanalyse.html"), path.join(HERE, "..", "Sportmotorische_Auswertung.html"), path.join(HERE, "..", "dist", "Sportmotorische_Auswertung.html"), path.join(HERE, "Sportmotorische_Auswertung.html"),
    path.join(HERE, "kaderauswertung.html"), path.join(HERE, "..", "dist", "kaderauswertung.html"), path.join(HERE, "kaderauswertung_segeln_vald_17.html"),
    path.join(HERE, "..", "basis", "kaderauswertung_segeln_vald_17.html"), path.join(HERE, "CMJ_Analyzer_offline.html")];
  return cand.find(f => fs.existsSync(f)) || cand[0];
}
const CFG = {
  clientId: process.env.VALD_CLIENT_ID || "",
  clientSecret: process.env.VALD_CLIENT_SECRET || "",
  region: (process.env.VALD_REGION || "euw").toLowerCase(),          // euw = Europa (West), use = USA (Ost), aue = Australien (Ost)
  tokenUrl: process.env.VALD_TOKEN_URL || "https://auth.prd.vald.com/oauth/token",
  audience: process.env.VALD_AUDIENCE || "vald-api-external",
  port: +(process.env.BRIDGE_PORT || 8787),
  appFile: process.env.BRIDGE_APP || findApp(),
  preSec: +(process.env.TRIAL_PRE_SEC || 1.5),                        // Sekunden vor Trial-Start (Wiegephase)
  postSec: +(process.env.TRIAL_POST_SEC || 1.0)                       // Sekunden nach Trial-Ende (Landung)
};
const BASE = {};
function setRegion(r) {
  CFG.region = String(r || "euw").trim().toLowerCase();
  BASE.tenants = `https://prd-${CFG.region}-api-externaltenants.valdperformance.com`;
  BASE.profiles = `https://prd-${CFG.region}-api-externalprofile.valdperformance.com`;
  BASE.forcedecks = `https://prd-${CFG.region}-api-extforcedecks.valdperformance.com`;
}
setRegion(CFG.region);
cfgReady = true;

// ---------- Token (gecacht bis kurz vor Ablauf; VALD begrenzt Token-Anfragen) ----------
let token = { value: null, exp: 0 };
async function getToken() {
  if (token.value && Date.now() < token.exp - 60_000) return token.value;
  if (!CFG.clientId || !CFG.clientSecret) loadEnv();
  if (!CFG.clientId || !CFG.clientSecret) throw httpErr(500, credHint());
  const r = await fetch(CFG.tokenUrl, { signal: AbortSignal.timeout(30_000), method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "client_credentials", client_id: CFG.clientId, client_secret: CFG.clientSecret, audience: CFG.audience }) });
  if (!r.ok) {
    const body = await r.text().catch(() => "");
    let detail = ""; try { const j = JSON.parse(body); detail = [j.error, j.error_description || j.message].filter(Boolean).join(": "); } catch { detail = body.slice(0, 200).replace(/\s+/g, " "); }
    throw httpErr(r.status, `Anmeldung bei VALD fehlgeschlagen (${r.status})${detail ? ` – VALD meldet: ${detail.replace(/\.+$/, "")}` : ""}. ${tokenHint(r.status, detail)}`);
  }
  const j = await r.json();
  token = { value: j.access_token, exp: Date.now() + (j.expires_in || 3600) * 1000 };
  return token.value;
}
function tokenHint(status, detail) {
  if (/access_denied|unauthorized_client|not.*(granted|authorized)|audience/i.test(detail)) return "Der Client ist für die API (audience) nicht freigeschaltet – bei support@vald.com nachfragen.";
  if (/invalid_client|credentials/i.test(detail) || status === 401) return "Client-ID oder Client-Secret stimmen nicht (Tippfehler, abgelaufen oder zurückgesetzt).";
  return "Client-ID/Secret, Region und Freischaltung bei VALD prüfen.";
}
function httpErr(status, message) { const e = new Error(message); e.status = status; return e; }

// GET gegen VALD mit Wiederholung bei 429 (Rate Limit)
async function vald(base, pathQ, { allow204 = true } = {}) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const r = await fetch(`${BASE[base]}${pathQ}`, { signal: AbortSignal.timeout(60_000), headers: { Authorization: `Bearer ${await getToken()}`, Accept: "application/json" } });
    if (r.status === 429) { await new Promise(res => setTimeout(res, 1500 * (attempt + 1))); continue; }
    if (r.status === 401) { token = { value: null, exp: 0 }; continue; }
    if (r.status === 204 && allow204) return null;
    if (r.status === 403) throw httpErr(403, `Kein Zugriff auf ${pathQ.split("?")[0]} (403). Für Rohdaten (recording) muss der Zugriff bei support@vald.com freigeschaltet werden.`);
    if (!r.ok) throw httpErr(r.status, `VALD-API antwortet ${r.status} für ${pathQ.split("?")[0]}`);
    return r.json();
  }
  throw httpErr(429, "VALD-API: zu viele Anfragen (429). Bitte kurz warten und erneut versuchen.");
}
const arr = (j, key) => Array.isArray(j) ? j : (j && Array.isArray(j[key]) ? j[key] : []);

// ---------- Datenzugriff: echt oder Testbetrieb ----------
const cache = new Map();
const cached = async (key, ms, fn) => { const c = cache.get(key); if (c && Date.now() - c.t < ms) return c.v; const v = await fn(); cache.set(key, { t: Date.now(), v }); return v; };

const API = MOCK_DIR ? mockApi(MOCK_DIR) : {
  async tenants() { return arr(await vald("tenants", "/tenants"), "tenants").map(t => ({ id: t.id, name: t.name })); },
  async groups(tenantId) { return arr(await vald("tenants", `/groups?tenantId=${enc(tenantId)}`), "groups").map(g => ({ id: g.id, name: g.name, categoryId: g.categoryId })); },
  async profiles(tenantId, groupId) {
    return cached(`p|${tenantId}|${groupId || ""}`, 10 * 60_000, async () =>
      arr(await vald("profiles", `/profiles?tenantId=${enc(tenantId)}${groupId ? `&groupId=${enc(groupId)}` : ""}`), "profiles")
        .map(p => ({ id: p.profileId, name: [p.givenName, p.familyName].filter(Boolean).join(" "), givenName: p.givenName, familyName: p.familyName })));
  },
  // Tests seit „from“ (modifiedFromUtc) seitenweise holen, bis 204 kommt; danach nach Aufnahmedatum filtern
  async tests(tenantId, { from, to, profileId }) {
    const out = new Map(); let mod = from, guard = 0;
    while (guard++ < 200) {
      const j = await vald("forcedecks", `/tests?tenantId=${enc(tenantId)}&modifiedFromUtc=${enc(mod)}${profileId ? `&profileId=${enc(profileId)}` : ""}`);
      const list = arr(j, "tests"); if (!list.length) break;
      let added = 0; for (const t of list) if (!out.has(t.testId)) { out.set(t.testId, t); added++; }
      const last = list[list.length - 1].modifiedDateUtc; if (!added || !last || last === mod) break; mod = last;
    }
    return [...out.values()].filter(t => (!from || t.recordedDateUtc >= from) && (!to || t.recordedDateUtc <= to));
  },
  async trials(tenantId, testId) { return arr(await vald("forcedecks", `/v2019q3/teams/${enc(tenantId)}/tests/${enc(testId)}/trials`), "trials"); },
  async recording(tenantId, testId) { return vald("forcedecks", `/v2019q3/teams/${enc(tenantId)}/tests/${enc(testId)}/recording?includeSampleData=true`, { allow204: false }); }
};
const enc = encodeURIComponent;

// ---------- Testarten (ForceDecks-Kürzel → lesbarer Name wie im CSV-Export) ----------
const TEST_NAMES = { CMJ: "Countermovement_Jump", SJ: "Squat_Jump", SLJ: "Single_Leg_Jump", DJ: "Drop_Jump", SLDJ: "Single_Leg_Drop_Jump",
  ABCMJ: "Abalakov_Countermovement_Jump", HJ: "Hop_Test", SLHJ: "Single_Leg_Hop_Test", LAH: "Land_And_Hold", SLLAH: "Single_Leg_Land_And_Hold",
  IMTP: "Isometric_Mid_Thigh_Pull", SLIMTP: "Single_Leg_Isometric_Mid_Thigh_Pull", ISBSQT: "Isometric_Belt_Squat", ISOSQT: "Isometric_Squat", SLISOSQT: "Single_Leg_Isometric_Squat", ISOT: "Isometric_Test", SLISOT: "Single_Leg_Isometric_Test" };
const testName = code => TEST_NAMES[code] || String(code || "Test").replace(/\W+/g, "_");

// ---------- Rohdaten → CSV je Trial (ForceDecks-Stil, von der App direkt lesbar) ----------
function trialCsvs(test, profile, trials, rec) {
  const H = (rec.recordingDataHeader || []).map(h => String(h).toLowerCase());
  const iT = H.findIndex(h => h === "time"), iL = H.findIndex(h => h === "z left"), iR = H.findIndex(h => h === "z right");
  if (iT < 0 || iL < 0 || iR < 0) throw httpErr(422, `Unerwartetes Aufnahmeformat: ${rec.recordingDataHeader?.join(", ")}`);
  const data = rec.recordingData || []; if (!data.length) throw httpErr(422, "Die Aufnahme enthält keine Messwerte (includeSampleData).");
  const d = new Date(test.recordedDateUtc); const off = (test.recordedDateOffset || 0) * 60_000; const loc = new Date(d.getTime() + off);
  const stamp = loc.toISOString().replace(/T/, "-").replace(/:/g, "_").replace(/-(\d\d)_(\d\d)_(\d\d).*/, "-$1_$2_$3").replace(/^(\d{4})-(\d\d)-(\d\d)/, "$1_$2_$3");
  const who = (profile?.name || "Athlet").replace(/[^\p{L}\p{N}]+/gu, "_");
  const wKg = test.weight > 0 ? test.weight : trials.flatMap(t => t.results || []).find(r => /BODYWEIGHT|Bodyweight in Kilograms/i.test(r.definition?.result || r.definition?.name || ""))?.value;
  const windows = trials.length ? trials.map(t => [t.startTime, t.endTime, t.limb]) : [[data[0][iT], data[data.length - 1][iT], "Both"]];
  return windows.map(([st, en, limb], k) => {
    const a = st - CFG.preSec, b = en + CFG.postSec;
    const rows = data.filter(r => r[iT] >= a && r[iT] <= b);
    const side = limb === "Left" ? "_Left" : limb === "Right" ? "_Right" : "";
    const name = `${who}-${testName(test.testType)}${side}-${stamp}-Trial${k + 1}.csv`;
    const head = [`Name,${profile?.name || ""}`, `Test,${test.testType}`, `Date,${loc.toISOString().slice(0, 19).replace("T", " ")}`, `Weight,${Number.isFinite(wKg) ? (+wKg).toFixed(2) : ""}`,
      `Sample rate (Hz),${rec.samplingFrequency || ""}`, `Source,VALD ForceDecks API · testId ${test.testId}`, `Trial,${k + 1} (${limb || "Both"})`, ``, ``];
    const body = rows.map(r => `${(+r[iT]).toFixed(4)},${(+r[iL]).toFixed(3)},${(+r[iR]).toFixed(3)}`);
    return { name, text: [...head, "Time,Left,Right", ...body].join("\n"), trial: k + 1, limb };
  });
}

// ---------- HTTP-Server ----------
const json = (res, code, obj, origin) => { res.writeHead(code, { "Content-Type": "application/json; charset=utf-8", ...cors(origin) }); res.end(JSON.stringify(obj)); };
function cors(origin) {
  // Nur lokale Aufrufer: die App als Datei (Origin „null“) oder über localhost
  const ok = !origin || origin === "null" || /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
  return ok ? { "Access-Control-Allow-Origin": origin || "*", "Access-Control-Allow-Headers": "Content-Type", "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Private-Network": "true", "Vary": "Origin" } : {};
}
const server = http.createServer(async (req, res) => {
  const origin = req.headers.origin, u = new URL(req.url, `http://${req.headers.host}`), q = Object.fromEntries(u.searchParams);
  if (req.method === "OPTIONS") { res.writeHead(204, cors(origin)); return res.end(); }
  try {
    if (u.pathname === "/" || u.pathname === "/index.html") {
      if (!fs.existsSync(CFG.appFile)) { res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" }); return res.end(`App nicht gefunden: ${CFG.appFile}\nLege die App-Datei (z. B. Sportmotorische_Auswertung.html) neben vald-bridge.mjs oder setze BRIDGE_APP in der .env.`); }
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" }); return fs.createReadStream(CFG.appFile).pipe(res);
    }
    /* ---- PDF-Export in einen Ordner auf dem Rechner (ohne Browser-Sperren) ---- */
    if (u.pathname === "/api/choose-folder") {
      if (!localOrigin(origin)) throw httpErr(403, "Nur von dieser App aus erlaubt.");
      return json(res, 200, { path: await chooseFolder(q.start || "") }, origin);
    }
    if (u.pathname === "/api/save-file" && req.method === "POST") {
      if (!localOrigin(origin)) throw httpErr(403, "Nur von dieser App aus erlaubt.");
      const dir = String(q.dir || ""), name = path.basename(String(q.name || ""));
      if (!dir || !path.isAbsolute(dir)) throw httpErr(400, "Ordner fehlt oder ist kein vollständiger Pfad.");
      if (!/\.(pdf|xlsx|csv|zip)$/i.test(name) || /[\\/:*?"<>|]/.test(name)) throw httpErr(400, "Ungültiger Dateiname.");
      const body = await readBody(req, 80 * 1024 * 1024);
      fs.mkdirSync(dir, { recursive: true });
      const target = path.join(dir, name);
      fs.writeFileSync(target, body);
      return json(res, 200, { ok: true, path: target, size: body.length }, origin);
    }
    if (u.pathname === "/api/status") {
      if (!MOCK_DIR && !(CFG.clientId && CFG.clientSecret)) loadEnv();
      const cred = !!(CFG.clientId && CFG.clientSecret) || !!MOCK_DIR;
      return json(res, 200, { ok: true, files: true, mock: !!MOCK_DIR, region: CFG.region, credentials: cred, credentialsHint: cred ? "" : credHint(), version: 2, app: CFG.appFile }, origin);
    }
    if (u.pathname === "/api/tenants") return json(res, 200, { tenants: await API.tenants() }, origin);
    if (u.pathname === "/api/groups") return json(res, 200, { groups: await API.groups(req2(q, "tenantId")) }, origin);
    if (u.pathname === "/api/profiles") return json(res, 200, { profiles: await API.profiles(req2(q, "tenantId"), q.groupId) }, origin);
    if (u.pathname === "/api/tests") {
      const tenantId = req2(q, "tenantId");
      const from = q.from ? new Date(q.from + "T00:00:00Z").toISOString() : new Date(Date.now() - 90 * 864e5).toISOString();
      const to = q.to ? new Date(q.to + "T23:59:59Z").toISOString() : null;
      const profiles = await API.profiles(tenantId, q.groupId);
      const pById = new Map(profiles.map(p => [p.id, p]));
      let tests = await API.tests(tenantId, { from, to, profileId: q.profileId || null });
      if (q.groupId) tests = tests.filter(t => pById.has(t.profileId));
      /* Testarten im Zeitraum (vor dem Testart-Filter): damit die App bei 0 Treffern zeigen kann, welche Kürzel es gibt */
      const types = {}; for (const t of tests) { const k = String(t.testType || "?").toUpperCase(); types[k] = (types[k] || 0) + 1; }
      const totalInRange = tests.length;
      if (q.testType) { const want = q.testType.toUpperCase().split(",").map(x => x.trim()).filter(Boolean); tests = tests.filter(t => want.includes(String(t.testType).toUpperCase())); }
      const all = q.groupId ? await API.profiles(tenantId) : profiles, pAll = new Map(all.map(p => [p.id, p]));
      tests.sort((a, b) => b.recordedDateUtc.localeCompare(a.recordedDateUtc));
      return json(res, 200, { tests: tests.map(t => ({ testId: t.testId, profileId: t.profileId, athlete: pAll.get(t.profileId)?.name || "(unbekannt)", testType: t.testType,
        recordedDateUtc: t.recordedDateUtc, recordedDateOffset: t.recordedDateOffset, notes: t.notes || "", weight: t.weight })), types, totalInRange }, origin);
    }
    if (u.pathname === "/api/import") {
      const tenantId = req2(q, "tenantId"), testId = req2(q, "testId");
      const tests = await API.tests(tenantId, { from: q.from || "2000-01-01T00:00:00.000Z", profileId: q.profileId || null });
      const test = tests.find(t => t.testId === testId); if (!test) throw httpErr(404, "Test nicht gefunden.");
      const profile = (await API.profiles(tenantId)).find(p => p.id === test.profileId);
      const [trials, rec] = [await API.trials(tenantId, testId), await API.recording(tenantId, testId)];
      return json(res, 200, { files: trialCsvs(test, profile, trials, rec) }, origin);
    }
    json(res, 404, { error: "Unbekannter Endpunkt" }, origin);
  } catch (e) {
    if (e.name === "TimeoutError" || e.cause?.code === "ENOTFOUND" || e.cause?.code === "ECONNREFUSED") { e.status = 504; e.message = "VALD-Server nicht erreichbar (Zeitüberschreitung oder keine Internetverbindung)."; }
    console.error("✗", e.message);
    json(res, e.status || 500, { error: e.message }, origin);
  }
});
/* nur die App selbst (als Datei geöffnet oder über diese Bridge) darf Ordner wählen und Dateien schreiben */
function localOrigin(origin) { return !origin || origin === "null" || /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin); }
function readBody(req, max) {
  return new Promise((ok, no) => { const parts = []; let n = 0;
    req.on("data", c => { n += c.length; if (n > max) { no(httpErr(413, "Datei zu groß.")); req.destroy(); } else parts.push(c); });
    req.on("end", () => ok(Buffer.concat(parts))); req.on("error", no); });
}
/* Ordnerdialog des Betriebssystems öffnen; Ergebnis: Pfad oder null (abgebrochen).
   Windows: PowerShell-Ordnerdialog (im Vordergrund), Mac: AppleScript „choose folder“, Linux: zenity.
   Für Tests: Umgebungsvariable BRIDGE_TEST_FOLDER liefert den Ordner ohne Dialog. */
function chooseFolder(start) {
  if (process.env.BRIDGE_TEST_FOLDER) return Promise.resolve(process.env.BRIDGE_TEST_FOLDER);
  const run = (cmd, argv, env) => new Promise(ok => execFile(cmd, argv, { env: { ...process.env, ...env }, windowsHide: true, maxBuffer: 1 << 20 },
    (err, out) => ok(err ? null : String(out || "").trim() || null)));
  if (process.platform === "win32") {
    const ps = [
      "[Console]::OutputEncoding=[Text.Encoding]::UTF8",
      "Add-Type -AssemblyName System.Windows.Forms",
      "$w=New-Object System.Windows.Forms.Form -Property @{TopMost=$true;ShowInTaskbar=$false;Width=1;Height=1;StartPosition='CenterScreen'}",
      "$d=New-Object System.Windows.Forms.FolderBrowserDialog",
      "$d.Description='Ordner für die PDFs wählen'",
      "$d.ShowNewFolderButton=$true",
      "if($env:START_DIR -and (Test-Path -LiteralPath $env:START_DIR)){ $d.SelectedPath=$env:START_DIR }",
      "if($d.ShowDialog($w) -eq [System.Windows.Forms.DialogResult]::OK){ Write-Output $d.SelectedPath }",
      "$w.Dispose()"].join("; ");
    return run("powershell.exe", ["-NoProfile", "-STA", "-ExecutionPolicy", "Bypass", "-Command", ps], { START_DIR: start });
  }
  if (process.platform === "darwin") {
    const choose = 'choose folder with prompt "Ordner für die PDFs wählen"' + (start ? ' default location (POSIX file (system attribute "START_DIR"))' : "");
    const lines = ['set p to ""', "try", "set p to POSIX path of (" + choose + ")", "end try", "return p"];
    return run("osascript", lines.flatMap(l => ["-e", l]), { START_DIR: start }).then(p => p ? p.replace(/\/$/, "") : null);
  }
  return run("zenity", ["--file-selection", "--directory", "--title=Ordner für die PDFs wählen"].concat(start ? ["--filename=" + start + "/"] : []), {});
}
function req2(q, k) { if (!q[k]) throw httpErr(400, `Parameter „${k}“ fehlt.`); return q[k]; }

// ---------- Testbetrieb: lokale ForceDecks-CSVs als Pseudo-API ----------
function mockApi(dir) {
  const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter(f => /\.csv$/i.test(f)) : [];
  const parseName = f => { const m = /^(.+?)-(.+?)-(\d{4})_(\d\d)_(\d\d)-(\d\d)_(\d\d)_(\d\d)-Trial(\d+)/.exec(f);
    return m ? { athlete: m[1].replace(/_/g, " "), type: m[2], date: `${m[3]}-${m[4]}-${m[5]}T${m[6]}:${m[7]}:${m[8]}.000Z`, trial: +m[9] } : { athlete: "Demo", type: "Countermovement_Jump", date: "2026-01-01T10:00:00.000Z", trial: 1 }; };
  const code = t => /mid.?thigh|imtp/i.test(t) ? "IMTP" : /belt/i.test(t) ? "ISBSQT" : /iso.*squat/i.test(t) ? "ISOSQT" : /isometric|^iso/i.test(t) ? "ISOT" :
    /single_leg_jump/i.test(t) ? "SLJ" : /squat/i.test(t) ? "SJ" : /drop/i.test(t) ? "DJ" : "CMJ";
  const items = files.map((f, i) => ({ f, i, ...parseName(f) }));
  const athletes = [...new Set(items.map(x => x.athlete))];
  const profiles = athletes.map((a, k) => ({ id: `p${k + 1}`, name: a, givenName: a.split(" ")[0], familyName: a.split(" ").slice(1).join(" ") }));
  const pid = a => profiles.find(p => p.name === a).id;
  const tests = items.map(x => ({ testId: `t${x.i + 1}`, tenantId: "demo", profileId: pid(x.athlete), testType: code(x.type), recordedDateUtc: x.date, recordedDateOffset: 0,
    modifiedDateUtc: x.date, notes: `Testbetrieb: ${x.f}`, weight: -1, _file: x.f, _limb: /Left/.test(x.type) ? "Left" : /Right/.test(x.type) ? "Right" : "Both" }));
  console.log(`Testbetrieb: ${files.length} CSV-Dateien aus ${dir}`);
  return {
    async tenants() { return [{ id: "demo", name: "Demo-Tenant (Testbetrieb)" }]; },
    async groups() { return [{ id: "g1", name: "Alle Athlet:innen" }, { id: "g2", name: `Gruppe A (${profiles[0]?.name || "–"})` }]; },
    async profiles(tenantId, groupId) { return groupId === "g2" ? profiles.slice(0, 1) : profiles; },
    async tests(tenantId, { from, to, profileId }) { return tests.filter(t => (!profileId || t.profileId === profileId) && (!from || t.recordedDateUtc >= from) && (!to || t.recordedDateUtc <= to)); },
    async trials(tenantId, testId) { const t = tests.find(x => x.testId === testId); const r = readMock(t); return [{ startTime: r.t0 + CFG.preSec, endTime: r.t1 - CFG.postSec, limb: t._limb,
      results: [{ value: r.weight, definition: { result: "BODYWEIGHT", name: "Bodyweight in Kilograms" } }] }]; },
    async recording(tenantId, testId) { const r = readMock(tests.find(x => x.testId === testId));
      return { samplingFrequency: r.fs, recordingDataHeader: ["Time", "Z Left", "Z Right"], recordingData: r.rows }; }
  };
  function readMock(t) {
    const lines = fs.readFileSync(path.join(dir, t._file), "utf8").split(/\r?\n/);
    const hi = lines.findIndex(l => /\btime\b/i.test(l) && /\bleft\b/i.test(l));
    const split = l => { const out = []; let cur = "", q = false; for (const c of l) { if (c === '"') q = !q; else if (c === "," && !q) { out.push(cur); cur = ""; } else cur += c; } out.push(cur); return out; };
    const num = s => +String(s).trim().replace(",", ".");
    const H = split(lines[hi]).map(s => s.trim().toLowerCase()), iT = H.indexOf("time"), iL = H.indexOf("left"), iR = H.indexOf("right");
    const w = lines.slice(0, hi).map(split).find(c => /^weight$/i.test(c[0]?.trim()));
    const rows = lines.slice(hi + 1).filter(l => l.trim()).map(l => { const c = split(l); return [num(c[iT]), num(c[iL]), num(c[iR])]; }).filter(r => r.every(Number.isFinite));
    return { rows, t0: rows[0][0], t1: rows[rows.length - 1][0], fs: Math.round(1 / (rows[1][0] - rows[0][0])), weight: w ? num(w[1]) : NaN };
  }
}

server.listen(CFG.port, "127.0.0.1", () => {
  console.log(`VALD-Bridge läuft: http://127.0.0.1:${CFG.port}/   (${MOCK_DIR ? "Testbetrieb" : `Region ${CFG.region}`})`);
  console.log(`App: ${CFG.appFile}${fs.existsSync(CFG.appFile) ? "" : "  (nicht gefunden!)"}`);
  console.log("PDF-Export: Ordnerdialog von " + (process.platform === "win32" ? "Windows" : process.platform === "darwin" ? "macOS" : "Linux") + " bereit (Knöpfe „Einzel-PDFs in Ordner“).");
  if (!MOCK_DIR && !(CFG.clientId && CFG.clientSecret)) console.log("⚠ " + credHint());
  else if (!MOCK_DIR) console.log(`Zugangsdaten: ${path.relative(HERE, ENV_FILE || "") || "Umgebungsvariablen"} · Client-ID ${CFG.clientId.slice(0, 4)}…`);
});
