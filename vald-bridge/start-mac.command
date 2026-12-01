#!/bin/bash
cd "$(dirname "$0")"
echo "VALD-Bridge wird gestartet ..."
(sleep 1.5; open http://127.0.0.1:8787) &
node vald-bridge.mjs
