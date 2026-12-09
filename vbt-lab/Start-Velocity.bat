@echo off
chcp 65001 >nul
title Force-Velocity-Lab
cd /d "%~dp0"

rem Port dieses Programms. Jedes Programm braucht eine eigene Zahl,
rem z. B. Jump Analyzer 8787, Force-Velocity-Lab 8788, Sprint 8789.
set PORT=8788

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js ist nicht installiert. Bitte die LTS-Version von https://nodejs.org installieren.
  pause
  exit /b 1
)

node start.mjs
if errorlevel 1 pause
