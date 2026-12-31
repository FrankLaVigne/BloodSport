#!/usr/bin/env bash
# Serve web/ with no-cache headers so edits are always fresh.
#   tools/serve.sh            -> localhost only (WSL2 forwards it to Windows: http://localhost:8137/)
#   tools/serve.sh 8137 lan   -> also listen on WSL's network address, for tools/lan_forward.ps1
set -euo pipefail
port="${1:-8137}"
host=127.0.0.1
[ "${2:-}" = "lan" ] && host=0.0.0.0
exec python3 "$(dirname "$0")/devserver.py" "$port" "$host"
