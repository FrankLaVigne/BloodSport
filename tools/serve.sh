#!/usr/bin/env bash
# Serve web/ on localhost only. WSL2 forwards localhost, so a Windows browser can open
# http://localhost:8137/ ; nothing is exposed to the network. No-cache headers keep edits fresh.
set -euo pipefail
exec python3 "$(dirname "$0")/devserver.py" "${1:-8137}"
