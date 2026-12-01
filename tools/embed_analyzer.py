#!/usr/bin/env python3
"""Übernimmt eine neue Version des CMJ Analyzers aus dem Repository JumpAnalysis.
Aufruf:  python3 tools/embed_analyzer.py ../jumpanalysis/app/CMJ_Analyzer_offline_DJ.html
Schreibt jump/CMJ_SJ_Analyzer.html (Original + kleiner Einbettungs-Block vor </body>).
Danach:  python3 tools/build.py"""
import sys, pathlib
root = pathlib.Path(__file__).resolve().parent.parent
src = pathlib.Path(sys.argv[1]).read_text(encoding='utf-8')
PATCH = r'''<script>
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
i = src.rindex('</body>')
(root / 'jump/CMJ_SJ_Analyzer.html').write_text(src[:i] + PATCH + '\n</body>' + src[i + 7:], encoding='utf-8')
print('jump/CMJ_SJ_Analyzer.html aktualisiert')
