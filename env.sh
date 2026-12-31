# Source this before building: pins Blood 0.0.28 and picks a clang>=16 / wasm-ld.
# Prefers the user-local LLVM from tools/setup_toolchain.sh (no sudo, no system packages);
# falls back to whatever clang/wasm-ld are already on PATH.
export PATH="$HOME/.blood/0.0.28:$PATH"
if [ -x "$HOME/.local/llvm-18/wrap/clang" ]; then
  export PATH="$HOME/.local/llvm-18/wrap:$PATH"
  export BLOOD_CC="$HOME/.local/llvm-18/wrap/clang"
  export BLOOD_WASM_LD="$HOME/.local/llvm-18/wrap/wasm-ld"
fi
