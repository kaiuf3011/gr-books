#!/bin/sh
# Rebuilds the calculation engine (IronCalc 0.8.3 with the changes in ironcalc-web.patch) into ../src/engine-wasm.
# Needs: Rust with the wasm32-unknown-unknown target, and wasm-bindgen-cli 0.2.126.
# IRONCALC is a checkout of IronCalc at tag v0.8.3 with ironcalc-web.patch applied (git apply ironcalc-web.patch).
set -e
HERE="$(cd "$(dirname "$0")" && pwd)"
IRONCALC="${IRONCALC:-$HERE/../../wasm-build/ironcalc}"
OUT="$HERE/../src/engine-wasm"
cd "$IRONCALC"
cargo build --release --target wasm32-unknown-unknown -p wasm
rm -rf "$OUT"
wasm-bindgen target/wasm32-unknown-unknown/release/wasm.wasm --out-dir "$OUT" --target web
echo "Engine built into $OUT"
