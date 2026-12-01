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
  function apply() {
    const m = /embed=(cmj|sj)/.exec(location.hash); if (!m) return;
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
