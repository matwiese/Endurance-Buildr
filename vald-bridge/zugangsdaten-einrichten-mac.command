#!/bin/bash
# Legt die Datei .env mit den VALD-Zugangsdaten an (Client-ID, Client-Secret, Region).
cd "$(dirname "$0")"
node vald-bridge.mjs --setup
read -n 1 -s -r -p "Taste druecken zum Schliessen"
