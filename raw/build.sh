#!/usr/bin/env bash
# Builds public/vendor/libraw.{js,wasm} from LibRaw with Emscripten.
# usage: raw/build.sh [libraw-tag]   (needs emcc on PATH, e.g. `source emsdk_env.sh`)
set -euo pipefail
TAG=${1:-0.21.4}
HERE=$(cd "$(dirname "$0")" && pwd)
OUT=$HERE/../public/vendor
WORK=${WORK:-$(mktemp -d)}
[ -d "$WORK/LibRaw" ] || git clone -q --depth 1 --branch "$TAG" https://github.com/LibRaw/LibRaw.git "$WORK/LibRaw"
cd "$WORK/LibRaw"
# LIBRAW_OWN_SWAB: musl swab() breaks on the in-place byte swaps LibRaw does
# (big-endian NEF/TIFF data came out black); glibc happens to cope.
SRCS=$(ls src/decoders/*.cpp src/demosaic/*.cpp src/integration/*.cpp src/metadata/*.cpp \
          src/postprocessing/*.cpp src/preprocessing/*.cpp src/tables/*.cpp src/utils/*.cpp \
          src/write/*.cpp src/x3f/*.cpp src/libraw_datastream.cpp 2>/dev/null | grep -v "_ph\.cpp$")
mkdir -p obj
OBJS=()
for f in $SRCS; do
  o=obj/$(echo "$f" | tr / _).o
  [ -f "$o" ] || em++ -O3 -fwasm-exceptions -I. -DLIBRAW_NOTHREADS -DLIBRAW_OWN_SWAB -DNO_JPEG -DNO_LCMS -DUSE_X3FTOOLS=0 -w -c "$f" -o "$o" &
  OBJS+=("$o")
  while [ "$(jobs -r | wc -l)" -ge "$(nproc)" ]; do wait -n; done
done
wait
em++ -O3 -fwasm-exceptions -I. -DLIBRAW_NOTHREADS "$HERE/libraw_glue.cpp" "${OBJS[@]}" -o "$OUT/libraw.js" \
  -sMODULARIZE=1 -sEXPORT_NAME=LibRawModule -sENVIRONMENT=worker \
  -sALLOW_MEMORY_GROWTH=1 -sMAXIMUM_MEMORY=4GB -sINITIAL_MEMORY=64MB \
  -sEXPORTED_FUNCTIONS=_malloc,_free -sEXPORTED_RUNTIME_METHODS=HEAPU8,UTF8ToString \
  -sFILESYSTEM=0 -sASSERTIONS=0
cp LICENSE.LGPL "$OUT/libraw.LICENSE.LGPL"
cp LICENSE.CDDL "$OUT/libraw.LICENSE.CDDL"
echo "LibRaw $TAG ($(git rev-parse --short HEAD))" > "$OUT/libraw.VERSION"
ls -la "$OUT"/libraw.*
