@echo off
cd /d "%~dp0"
echo VALD-Bridge wird gestartet ...
start "" http://127.0.0.1:8787
node vald-bridge.mjs
pause
