#!/usr/bin/env bash
# Build everything: tests, native replay binary, WebAssembly module, JS layout. Prints timings.
#   tools/build.sh           full build
#   tools/build.sh --quick   skip tests
set -euo pipefail
cd "$(dirname "$0")/.."
. ./env.sh
mkdir -p build web/build

now() { date +%s.%N; }
since() { python3 -c "print(f'{$(now) - $1:.2f}s')"; }

if [ "${1:-}" != "--quick" ]; then
  t=$(now); blood test; echo "  tests: $(since "$t")"
fi

t=$(now)
blood build bloodsport.cli.main -o build/bloodsport-native
echo "  native build: $(since "$t")"

t=$(now)
blood build bloodsport --target wasm32-unknown --emit cdylib --emit-header build/bloodsport.h -o web/build/bloodsport.wasm
echo "  wasm build: $(since "$t")  ($(stat -c%s web/build/bloodsport.wasm) bytes)"

# Golden replay checksum from the native build: the page recomputes it in WebAssembly and compares.
SEED=42 FRAMES=6000
out=$(build/bloodsport-native "$FRAMES" "$SEED")
echo "$out" | sed 's/^/  /'
c2p=$(echo "$out" | sed -n 's/.*2P   checksum=\([0-9]*\).*/\1/p')
cai=$(echo "$out" | sed -n 's/.*vsAI checksum=\([0-9]*\).*/\1/p')
python3 tools/gen_layout.py build/bloodsport.h game web/build/layout.json "$SEED" "$FRAMES" "$c2p" "$cai"
