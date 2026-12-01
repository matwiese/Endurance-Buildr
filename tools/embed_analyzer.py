#!/usr/bin/env python3
"""Übernimmt eine neue Version des CMJ Analyzers aus dem Repository JumpAnalysis.
Aufruf:  python3 tools/embed_analyzer.py ../jumpanalysis/app/CMJ_Analyzer_offline_DJ.html
Schreibt jump/CMJ_SJ_Analyzer.html = Original + drei kleine, geprüfte Ergänzungen:
  1. sortedNames(): optionaler Personenfilter (window.__ebFilter), wirkt auf History Files, File Manager und Analyze
  2. am Ende des Hauptskripts: Personen-Schnittstelle per postMessage (Liste an die Hülle, Auswahl von der Hülle)
  3. vor </body>: #embed=cmj|sj blendet die Reiter der anderen Sprungarten aus
Ohne Einbettung (direkt geöffnet) verhält sich die Datei wie das Original.
Danach:  python3 tools/build.py"""
import sys, pathlib
root = pathlib.Path(__file__).resolve().parent.parent
src = pathlib.Path(sys.argv[1]).read_text(encoding='utf-8')

def once(s, old, new):
    assert s.count(old) == 1, f'Stelle nicht eindeutig gefunden: {old[:60]!r}'
    return s.replace(old, new)

SORTED_OLD = 'const sortedNames = () => [...state.files.keys()].sort('
SORTED_NEW = 'const sortedNames = () => [...state.files.keys()].filter(n => !window.__ebFilter || window.__ebFilter(n)).sort('

PERSONS = r'''
/* ===== Endurance-Buildr: Personenauswahl aus der umgebenden App (postMessage) ===== */
{
  const ebName = n => athleteFromFile(n) || "(ohne Namen)";
  let ebPerson = "";
  const ebSend = () => {
    if (parent === window) return;
    const cnt = {}; for (const n of state.files.keys()) { const p = ebName(n); cnt[p] = (cnt[p] || 0) + 1; }
    parent.postMessage({ eb: "persons", list: Object.entries(cnt).map(([name, n]) => ({ name, n })).sort((a, b) => a.name.localeCompare(b.name)), current: ebPerson }, "*");
  };
  const ebRefresh = refreshTables;
  refreshTables = function () { ebRefresh(); ebSend(); };
  addEventListener("message", e => {
    if (e.source !== parent || !e.data || typeof e.data !== "object") return;
    if (e.data.eb === "hello") { ebSend(); return; }
    if (e.data.eb === "redraw") { const sel = document.querySelector(".tabs [aria-selected=true]"); if (sel) sel.click(); return; }
    if (e.data.eb === "import") {   /* Dateien aus dem zentralen VALD-Import der Hülle, wie im eigenen Reiter VALD-Import übernehmen */
      (async () => {
        let ok = 0; const errs = [];
        for (const f of Array.isArray(e.data.files) ? e.data.files : []) {
          const name = String(f.name || ""), text = String(f.text || "");
          try { CMJ.readCMJ(text, name); } catch (err) { errs.push(err.message); continue; }
          state.files.set(name, text); state.histSel.add(name);
          await Store.put({ name, text, added: Date.now(), source: "VALD-API" }); ok++;
        }
        refreshTables();
        if (ok) $("#go").click();
        parent.postMessage({ eb: "imported", id: e.data.id, ok, errs }, "*");
      })();
      return;
    }
    if (e.data.eb !== "person") return;
    ebPerson = String(e.data.name || "");
    window.__ebFilter = ebPerson ? (n => ebName(n) === ebPerson) : null;
    if (ebPerson) for (const n of state.files.keys()) if (ebName(n) === ebPerson) state.histSel.add(n);
    $("#athlete").value = ebPerson && ebPerson !== "(ohne Namen)" ? ebPerson : ""; state.athleteAuto = null; syncWho();
    refreshTables();
    const any = sortedNames().some(n => state.histSel.has(n));
    if (any) $("#go").click(); else { state.data = null; renderPlots(); }
  });
}
'''
END_OLD = '  refreshTables();\n})();\n})();\n\n</script>'
END_NEW = '  refreshTables();\n})();\n' + PERSONS + '})();\n\n</script>'

TABS = r'''<script>
/* ===== Einbettung in die Isometrie Kraft-Zeit-Analyse (Endurance-Buildr) =====
   Einzige Ergänzung gegenüber JumpAnalysis/app/CMJ_Analyzer_offline_DJ.html (unverändert übernommen).
   Mit #embed=cmj bzw. #embed=sj zeigt der Analyzer nur die Reiter für Countermovement Jump bzw. Squat Jump
   (plus Beurteilung, Parameter, VALD-Import und File Manager). Ohne #embed bleibt alles wie im Original. */
(() => {
  const SHOW = { cmj: ["fd", "ft", "ass", "vid", "par", "api", "mgr"], sj: ["sj", "vidsj", "ass", "par", "api", "mgr"] };
  const FIRST = { cmj: "fd", sj: "sj" };
  let last = "";
  /* Optik der umgebenden App (Farben, Schriften, Reiter); Funktionen bleiben unverändert */
  function theme() {
    if (document.documentElement.classList.contains("eb")) return;
    document.documentElement.classList.add("eb");
    const fl = document.createElement("link"); fl.rel = "stylesheet";
    fl.href = "https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@600;700&family=Inter:wght@400;500;600;700&display=swap";
    document.head.appendChild(fl);
    const st = document.createElement("style");
    st.textContent = `
:root.eb{--bg:#EDEFF2;--panel:#FFFFFF;--panel-2:#F3F5F7;--ink:#12161B;--muted:#4A555F;--line:#D5DAE0;--accent:#D8232A;--accent-ink:#FFFFFF;--sel:#FBE9EA;--plot-grid:#E6E9ED;
  --sans:"Inter","Barlow",system-ui,-apple-system,"Segoe UI",sans-serif;--cond:"Barlow Condensed","Barlow Semi Condensed","Arial Narrow",sans-serif}
@media (prefers-color-scheme:dark){:root.eb:not([data-theme="light"]){--bg:#0E1216;--panel:#161C22;--panel-2:#1C232A;--ink:#E9EDF1;--muted:#9AA6B2;--line:#2A333C;--accent:#FF5A5F;--accent-ink:#0E1216;--sel:#3A1D20;--plot-grid:#26313C}}
:root.eb[data-theme="dark"]{--bg:#0E1216;--panel:#161C22;--panel-2:#1C232A;--ink:#E9EDF1;--muted:#9AA6B2;--line:#2A333C;--accent:#FF5A5F;--accent-ink:#0E1216;--sel:#3A1D20;--plot-grid:#26313C}
.eb body{font-size:15px}
.eb header.top{border-bottom:0;border-left:4px solid var(--accent);margin:0 0 0;padding:10px 18px}
.eb .brand-logo{display:none}
.eb header.top h1{font:700 24px/1 var(--cond);letter-spacing:.005em}
.eb header.top .who{font:700 20px/1 var(--cond);color:var(--ink)}
.eb .tab{font:700 19px/1 var(--cond);letter-spacing:.02em;padding:14px 16px 11px}
.eb .tab[aria-selected=true]{border-bottom-color:var(--accent)}
.eb .btn{border-radius:3px}
.eb .facet,.eb .toolbar,.eb .dt,.eb .ptable-wrap{border-radius:4px}
.eb .facet{padding:12px 10px 4px}
.eb .facet h3,.eb .plot-title{font-family:var(--cond);font-weight:700}
.eb .plot-title{font-size:24px}
.eb .facet h3{font-size:17px}
.eb .kpis b{font:700 26px/1.1 var(--cond)}
.eb h2.sec{font:700 19px/1.2 var(--cond)}
.eb aside{border-right:1px solid var(--line)}
.eb .seg button[aria-pressed=true]{background:var(--ink);color:var(--panel)}
`;
    document.head.appendChild(st);
  }
  function apply() {
    const m = /embed=(cmj|sj)/.exec(location.hash); if (!m) return;
    theme();
    const k = m[1], btns = [...document.querySelectorAll(".tabs [data-tab]")];
    btns.forEach(b => { b.style.display = SHOW[k].includes(b.dataset.tab) ? "" : "none"; });
    const sel = btns.find(b => b.getAttribute("aria-selected") === "true");
    if (k !== last && (!sel || sel.style.display === "none" || last)) { const f = btns.find(b => b.dataset.tab === FIRST[k]); if (f) f.click(); }
    last = k;
  }
  addEventListener("hashchange", apply);
  if (document.readyState === "loading") addEventListener("DOMContentLoaded", apply); else apply();
})();
</script>'''

out = once(src, SORTED_OLD, SORTED_NEW)
out = once(out, END_OLD, END_NEW)
i = out.rindex('</body>')
out = out[:i] + TABS + '\n</body>' + out[i + 7:]
(root / 'jump/CMJ_SJ_Analyzer.html').write_text(out, encoding='utf-8')
print('jump/CMJ_SJ_Analyzer.html aktualisiert')
