#!/bin/zsh
# Build the web demo (wasm32) into an output folder: quiet_md.js, the optimized
# wasm, the parts fetched when first needed (quiet_katex.js, quiet_mermaid.js and their
# wasm), assets-late.bin, fonts/ and index.html. Libraries go into <out>/libraries/ separately
# (web/bundle.py).
# usage: [FAST=1] web/build.sh <out dir>
# Needs: rustup target wasm32-unknown-unknown, wasm-bindgen-cli matching
# Cargo.lock's wasm-bindgen (WASM_BINDGEN=<path> to override), wasm-opt (binaryen).
set -e
here=${0:A:h}; repo=${here:h}
out=${1:?usage: web/build.sh <out dir>}
mkdir -p "$out"; out=${out:A}
ver=$(grep -A1 '^name = "wasm-bindgen"$' "$repo/Cargo.lock" | sed -n 's/version = "\(.*\)"/\1/p')
wb=${WASM_BINDGEN:-$HOME/.local/wasm-bindgen-$ver/bin/wasm-bindgen}
[ -x "$wb" ] || { echo "need wasm-bindgen $ver: cargo install wasm-bindgen-cli --version $ver --root ~/.local/wasm-bindgen-$ver" >&2; exit 1; }
cd "$repo"
# FAST=1: the everyday release profile and no wasm-opt, for quick rebuilds.
profile=${FAST:+release}; profile=${profile:-web}
# Cache only generated editor files. Never reuse the frontend or service worker.
cache=${EDITOR_CACHE_DIR:-}
if [[ $profile == web && -n $cache && $EDITOR_CACHE_HIT == true && -s "$cache/SHA256SUMS" ]] &&
   (cd "$cache" && sha256sum --check --quiet SHA256SUMS); then
  echo "Reusing optimized Rust editor (JS + WASM + assets)"
  cp "$cache"/{quiet_md.js,quiet_md_bg.wasm,assets-late.bin,guides.bin,l10n-*.bin} "$out/"
else
  cargo build --profile $profile --target wasm32-unknown-unknown --bin quiet_md
  "$wb" --target web --no-typescript --out-dir "$out" "${CARGO_TARGET_DIR:-target}/wasm32-unknown-unknown/$profile/quiet_md.wasm"
  if [ -z "$FAST" ] && command -v wasm-opt > /dev/null; then
    wasm-opt -Oz --enable-bulk-memory --enable-simd --enable-nontrapping-float-to-int --enable-sign-ext --enable-mutable-globals --enable-reference-types \
      "$out/quiet_md_bg.wasm" -o "$out/quiet_md_bg.wasm.opt" && mv "$out/quiet_md_bg.wasm.opt" "$out/quiet_md_bg.wasm"
  fi
  # What the first screen doesn't draw (build.rs LATE), fetched after it.
  cp "${CARGO_TARGET_DIR:-target}/wasm32-unknown-unknown/$profile/assets-late.bin" "$out/"
  # The guides' words, all a first visit waits for (their pictures are in assets-late.bin).
  cp "${CARGO_TARGET_DIR:-target}/wasm32-unknown-unknown/$profile/guides.bin" "$out/"
  # The interface's other languages, one file each, fetched for the language in use (src/l10n.rs).
  cp "${CARGO_TARGET_DIR:-target}/wasm32-unknown-unknown/$profile/"l10n-*.bin "$out/"
  if [[ $profile == web && -n $cache ]]; then
    mkdir -p "$cache"
    cp "$out"/{quiet_md.js,quiet_md_bg.wasm,assets-late.bin,guides.bin,l10n-*.bin} "$cache/"
    (cd "$cache" && sha256sum quiet_md.js quiet_md_bg.wasm *.bin > SHA256SUMS)
  fi
fi
# The parts fetched when first needed (crates/web-parts, src/web_parts.rs): quiet_<part>.js and its wasm.
for part in katex mermaid; do
  # Reuse only exact CI cache hits with both generated files present.
  hit_var=${(U)part}_CACHE_HIT
  if [[ $profile == web && ${(P)hit_var} == true && -s "$out/quiet_${part}.js" && -s "$out/quiet_${part}_bg.wasm" ]]; then
    echo "Reusing optimized $part (JS + WASM)"
    continue
  fi
  echo "Building $part"
  cargo build --profile $profile --target wasm32-unknown-unknown -p quiet_web_parts --lib --features $part
  "$wb" --target web --no-typescript --out-name quiet_$part --out-dir "$out" "${CARGO_TARGET_DIR:-target}/wasm32-unknown-unknown/$profile/quiet_web_parts.wasm"
  if [ -z "$FAST" ] && command -v wasm-opt > /dev/null; then
    wasm-opt -Oz --enable-bulk-memory --enable-simd --enable-nontrapping-float-to-int --enable-sign-ext --enable-mutable-globals --enable-reference-types \
      "$out/quiet_${part}_bg.wasm" -o "$out/quiet_${part}_bg.wasm.opt" && mv "$out/quiet_${part}_bg.wasm.opt" "$out/quiet_${part}_bg.wasm"
  fi
done
mkdir -p "$out/fonts" "$out/libraries"
cp "$here"/fonts/* "$out/fonts/"
cp "$here/index.html" "$out/"
ls -la "$out/quiet_md_bg.wasm"
