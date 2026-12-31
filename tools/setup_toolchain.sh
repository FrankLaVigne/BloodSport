#!/usr/bin/env bash
# Installs the pinned Blood compiler and (if needed) a user-local clang/wasm-ld. No sudo, nothing
# system-wide: Blood goes to ~/.blood/<version>, LLVM debs are unpacked to ~/.local/llvm-18.
# Remove either folder to uninstall. Safe to re-run.
#
#   tools/setup_toolchain.sh          # Linux (x86_64 or arm64) or macOS (arm64)
#
# Blood needs clang >= 16 to compile its C backend and wasm-ld for WebAssembly builds.
set -euo pipefail
V=0.0.28
UA="Mozilla/5.0 (compatible; generic-client)"
BASE=https://github.com/anomalyco/blood/releases/download/v$V

case "$(uname -s)-$(uname -m)" in
  Linux-x86_64) ASSET=blood-$V-linux-x86_64.tar.gz ;;
  Linux-aarch64|Linux-arm64) ASSET=blood-$V-linux-arm64.tar.gz ;;
  Darwin-arm64) ASSET=blood-$V-macos-arm64.tar.gz ;;
  *) echo "no Blood $V release for $(uname -s)-$(uname -m)"; exit 1 ;;
esac

if [ -x "$HOME/.blood/$V/blood" ]; then
  echo "blood $V already installed: $("$HOME/.blood/$V/blood" --version)"
else
  mkdir -p "$HOME/.blood/dl" && cd "$HOME/.blood/dl"
  curl -fsSL -A "$UA" -o "$ASSET" "$BASE/$ASSET"
  curl -fsSL -A "$UA" -o SHA256SUMS.txt "$BASE/SHA256SUMS.txt"
  if command -v sha256sum >/dev/null; then grep " $ASSET\$" SHA256SUMS.txt | sha256sum -c -
  else grep " $ASSET\$" SHA256SUMS.txt | shasum -a 256 -c -; fi
  rm -rf "$HOME/.blood/$V" && mkdir -p "$HOME/.blood/$V"
  tar -xzf "$ASSET" -C "$HOME/.blood/$V"
  echo "installed: $("$HOME/.blood/$V/blood" --version)"
fi

if [ -x "$HOME/.local/llvm-18/wrap/clang" ] && [ -x "$HOME/.local/llvm-18/wrap/wasm-ld" ]; then
  echo "user-local LLVM already present: $("$HOME/.local/llvm-18/wrap/clang" --version | head -1)"
  exit 0
fi
clang_ok() { command -v "$1" >/dev/null && [ "$("$1" -dumpversion | cut -d. -f1)" -ge 16 ]; }
if clang_ok clang && command -v wasm-ld >/dev/null; then
  echo "system clang $(clang -dumpversion) and wasm-ld found: nothing else to install"
  exit 0
fi
if [ "$(uname -s)" = Darwin ]; then
  echo "macOS: install LLVM with wasm-ld (for example 'brew install llvm lld'), then set BLOOD_CC and BLOOD_WASM_LD"
  exit 1
fi
command -v apt-get >/dev/null || { echo "need clang>=16 and wasm-ld; no apt-get here, install them and set BLOOD_CC/BLOOD_WASM_LD"; exit 1; }

D="$HOME/.local/llvm-18"
MA="$(dpkg-architecture -qDEB_HOST_MULTIARCH 2>/dev/null || echo "$(uname -m)-linux-gnu")"
mkdir -p "$HOME/.local/llvm-18-debs" && cd "$HOME/.local/llvm-18-debs"
apt-get download clang-18 lld-18 libclang-cpp18 libllvm18 libclang-common-18-dev llvm-18-linker-tools \
  libclang1-18 liblld-18 libclang-rt-18-dev libz3-4
rm -rf "$D" && mkdir -p "$D/wrap"
for f in *.deb; do dpkg -x "$f" "$D"; done
for tool in clang wasm-ld ld.lld; do
  cat > "$D/wrap/$tool" <<EOF
#!/bin/sh
export LD_LIBRARY_PATH=$D/usr/lib/$MA:$D/usr/lib/llvm-18/lib\${LD_LIBRARY_PATH:+:\$LD_LIBRARY_PATH}
exec $D/usr/lib/llvm-18/bin/$tool "\$@"
EOF
  chmod +x "$D/wrap/$tool"
done
"$D/wrap/clang" --version | head -1
"$D/wrap/wasm-ld" --version
echo "done. 'source env.sh' before building."
