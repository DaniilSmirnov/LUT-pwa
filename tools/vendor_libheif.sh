#!/usr/bin/env bash
# Copies libheif (WebAssembly build from the libheif-js package, pinned in
# package.json) into public/vendor for workers/heif-worker.ts.
# usage: npm install && tools/vendor_libheif.sh
set -euo pipefail
HERE=$(cd "$(dirname "$0")/.." && pwd)
SRC=$HERE/node_modules/libheif-js/libheif-wasm
OUT=$HERE/public/vendor
cp "$SRC/libheif.js" "$SRC/libheif.wasm" "$OUT/"
cp "$SRC/LICENSE" "$OUT/libheif.LICENSE"
node -p "'libheif-js ' + require('$HERE/node_modules/libheif-js/package.json').version + ' (libheif + libde265, LGPL-3.0)'" > "$OUT/libheif.VERSION"
