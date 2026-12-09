/**
 * Starthilfe für Force-Velocity-Lab (wird von „Start-Velocity.bat“ bzw. „Start-Velocity.command“ aufgerufen).
 *
 *  1. installiert beim ersten Start die Pakete (npm install)
 *  2. baut die App neu, wenn sich der Quellcode geändert hat (z. B. nach einem Update per ZIP)
 *  3. läuft die App schon, wird nur der Browser geöffnet
 *  4. sonst wird der Server gestartet und danach der Browser geöffnet
 *
 * Port: Umgebungsvariable PORT (in der Startdatei gesetzt), sonst config.local.json, sonst 8788.
 */
import { spawn, spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { connect } from "node:net";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(fileURLToPath(import.meta.url));
process.chdir(root);
const win = process.platform === "win32";

const [major, minor] = process.versions.node.split(".").map(Number);
if (major < 22 || (major === 22 && minor < 13)) {
  console.warn(`Hinweis: Node.js ${process.versions.node} ist zu alt für die Datenbank (ab 22.13 nötig). Bitte die aktuelle LTS-Version von nodejs.org installieren.\n`);
}

function npm(args) {
  console.log(`> npm ${args.join(" ")}`);
  const r = spawnSync(win ? "npm.cmd" : "npm", args, { stdio: "inherit", shell: win });
  if (r.status !== 0) {
    console.error(`\n„npm ${args.join(" ")}“ ist fehlgeschlagen (siehe oben).`);
    process.exit(1);
  }
}

/** jüngste Änderungszeit in einem Ordner (rekursiv) */
function newest(path) {
  if (!existsSync(path)) return 0;
  const st = statSync(path);
  if (!st.isDirectory()) return st.mtimeMs;
  let t = 0;
  for (const name of readdirSync(path)) t = Math.max(t, newest(join(path, name)));
  return t;
}

// 1. Pakete
const lock = join("node_modules", ".package-lock.json");
if (!existsSync(lock) || newest("package.json") > newest(lock)) {
  console.log("Pakete werden installiert (nur beim ersten Start oder nach einem Update) …");
  npm(["install", "--no-audit", "--no-fund"]);
}

// 2. Build
const built = newest(join("dist", "index.html"));
const source = Math.max(newest("src"), newest("public"), newest("index.html"), newest("package.json"), newest("vite.config.ts"));
if (!built || source > built) {
  console.log("App wird gebaut (nach einem Update einmalig, dauert ein paar Sekunden) …");
  npm(["run", "build"]);
}

// Adresse bestimmen
let fileCfg = {};
const cfgPath = process.env.FVLAB_CONFIG || join("server", "config.local.json");
try {
  if (existsSync(cfgPath)) fileCfg = JSON.parse(readFileSync(cfgPath, "utf8"));
} catch {
  /* Fehler meldet der Server selbst */
}
const port = Number(process.env.PORT ?? fileCfg.port ?? 8788);
process.env.PORT = String(port);
const https = !!(process.env.TLS_CERT ?? fileCfg.tlsCert) && !!(process.env.TLS_KEY ?? fileCfg.tlsKey);
const url = `${https ? "https" : "http"}://localhost:${port}`;

const isUp = () =>
  new Promise((ok) => {
    const s = connect(port, "127.0.0.1");
    s.once("connect", () => (s.destroy(), ok(true)));
    s.once("error", () => ok(false));
  });

function openBrowser() {
  const [cmd, args] = win ? ["cmd", ["/c", "start", "", url]] : process.platform === "darwin" ? ["open", [url]] : ["xdg-open", [url]];
  try {
    const c = spawn(cmd, args, { detached: true, stdio: "ignore" });
    c.on("error", () => console.log(`Browser konnte nicht geöffnet werden – bitte ${url} selbst öffnen.`));
    c.unref();
  } catch {
    /* kein Browser: Adresse steht im Fenster */
  }
}

// 3. läuft schon?
if (await isUp()) {
  console.log(`Port ${port} ist schon belegt – vermutlich läuft Force-Velocity-Lab bereits. Öffne ${url} …`);
  console.log("(Läuft dort ein anderes Programm, in der Startdatei eine andere Zahl bei PORT eintragen.)");
  openBrowser();
  process.exit(0);
}

// 4. Server starten, dann Browser öffnen
await import("./server/server.mjs");
for (let i = 0; i < 50 && !(await isUp()); i++) await new Promise((r) => setTimeout(r, 200));
openBrowser();
console.log(`\nIm Browser: ${url}\nDieses Fenster offen lassen – Schließen beendet Force-Velocity-Lab.\n`);
