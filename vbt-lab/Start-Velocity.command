#!/bin/bash
# Mac: Doppelklick startet Force-Velocity-Lab (Port wie in Start-Velocity.bat)
cd "$(dirname "$0")"
export PORT="${PORT:-8788}"
if ! command -v node >/dev/null 2>&1; then
  echo "Node.js ist nicht installiert. Bitte die LTS-Version von https://nodejs.org installieren."
  read -r -p "Enter zum Schließen"
  exit 1
fi
node start.mjs || read -r -p "Enter zum Schließen"
