#!/bin/bash
cd "$(dirname "$0")"
(sleep 1.5; open http://127.0.0.1:8787) &
node vald-bridge.mjs --mock ./mock
