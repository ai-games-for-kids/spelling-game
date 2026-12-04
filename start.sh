#!/usr/bin/env bash
set -e
cd "$(dirname "$0")"

if command -v node >/dev/null 2>&1; then
  exec node server.js
else
  exec python3 server.py
fi
