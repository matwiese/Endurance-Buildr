#!/usr/bin/env python3
"""Baut Isometrie_Kraftanalyse.html (eine Datei) aus
   src/Isometrie_Kraftanalyse.src.html  (App)
   src/beispiel_kinvent.csv             (Beispieldaten, ersetzt /*SAMPLE*/)
   jump/CMJ_SJ_Analyzer.html            (CMJ Analyzer aus JumpAnalysis, gzip+base64, ersetzt /*CMJGZ*/)
Aufruf im Repository-Ordner:  python3 tools/build.py"""
import base64, gzip, pathlib, datetime
root = pathlib.Path(__file__).resolve().parent.parent
app = (root / 'src/Isometrie_Kraftanalyse.src.html').read_text(encoding='utf-8')
csv = (root / 'src/beispiel_kinvent.csv').read_text(encoding='utf-8-sig')
jump = (root / 'jump/CMJ_SJ_Analyzer.html').read_bytes()
gz = base64.b64encode(gzip.compress(jump, 9, mtime=0)).decode('ascii')
assert app.count('/*SAMPLE*/') == 1 and app.count('/*CMJGZ*/') == 1
assert '</script' not in csv.lower()
build = datetime.datetime.now().strftime('%Y-%m-%d %H:%M')
out = app.replace('/*SAMPLE*/', csv).replace('/*CMJGZ*/', gz).replace('/*BUILD*/', build)
(root / 'Isometrie_Kraftanalyse.html').write_text(out, encoding='utf-8')
print(f'Isometrie_Kraftanalyse.html: {len(out.encode())/1e6:.2f} MB (Analyzer gzip {len(gz)/1e6:.2f} MB)')
