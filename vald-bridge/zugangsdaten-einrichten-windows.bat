@echo off
rem Legt die Datei .env mit den VALD-Zugangsdaten an (Client-ID, Client-Secret, Region).
cd /d "%~dp0"
node vald-bridge.mjs --setup
pause
