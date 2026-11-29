#!/usr/bin/env bash
# Edax を WebAssembly にビルドし、評価データと一緒に engine/ に置く。
# 必要: git, curl, python3(py7zr), gzip, Emscripten(emcc)
#   使い方: source /path/to/emsdk/emsdk_env.sh && engine/build.sh
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
WORK="${WORK:-$(mktemp -d)}"
EDAX_COMMIT=786421f355219ade872ce7285c1cab1eaf67836a   # abulmo/edax-reversi
EVAL_URL=https://github.com/abulmo/edax-reversi/releases/download/v4.4/eval.7z

git clone -q https://github.com/abulmo/edax-reversi "$WORK/edax"
git -C "$WORK/edax" checkout -q "$EDAX_COMMIT"
# wasm32 では long が32bitなので、64bit版のビルトインに直す（そのままだと探索が無限ループする）
sed -i 's/__builtin_clzl(b)/__builtin_clzll(b)/' "$WORK/edax/src/bit.c"

(cd "$WORK/edax/src" && emcc -std=c17 -O3 -DNDEBUG -D_GNU_SOURCE=1 -include time.h -I. "$HERE/edax_wasm.c" \
  -o "$HERE/edax.js" \
  -sMODULARIZE=1 -sEXPORT_NAME=createEdax -sENVIRONMENT=web,worker,node \
  -sALLOW_MEMORY_GROWTH=1 -sINITIAL_MEMORY=64MB -sSTACK_SIZE=1MB \
  -sEXPORTED_FUNCTIONS=_ew_init,_ew_analyze,_ew_clear,_malloc,_free \
  -sEXPORTED_RUNTIME_METHODS=ccall,FS,HEAP32 -sFORCE_FILESYSTEM=1 --no-entry -lm)

if [ ! -f "$HERE/eval.dat.gz" ]; then
  curl -sSL -o "$WORK/eval.7z" "$EVAL_URL"
  python3 -I -c "import py7zr,sys; py7zr.SevenZipFile(sys.argv[1]).extractall(sys.argv[2])" "$WORK/eval.7z" "$WORK/eval"
  gzip -9 -c "$WORK/eval/data/eval.dat" > "$HERE/eval.dat.gz"
fi
ls -la "$HERE"
