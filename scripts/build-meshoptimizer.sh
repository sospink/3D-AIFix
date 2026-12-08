#!/bin/sh
# Build the MIT-licensed upstream CLI for the active Worker interpreter.
set -eu
root=$(cd "$(dirname "$0")/.." && pwd)
build=$(mktemp -d)
trap 'rm -rf "$build"' EXIT
curl -fsSL --retry 2 https://codeload.github.com/zeux/meshoptimizer/tar.gz/refs/tags/v0.25 -o "$build/source.tar.gz"
test "$(cmake -E sha256sum "$build/source.tar.gz" | cut -d ' ' -f 1)" = '68b2fef4e4eaad98e00c657c1e7f8982a7176e61dd7efdeaec67a025b8519be9'
tar -xzf "$build/source.tar.gz" -C "$build"
cmake -S "$build/meshoptimizer-0.25" -B "$build/out" -DMESHOPT_BUILD_GLTFPACK=ON -DCMAKE_BUILD_TYPE=Release
cmake --build "$build/out" --target gltfpack -j 4
bin=$(dirname "${WORKER_PYTHON:-$root/services/worker/.venv/bin/python}")
install -m 755 "$build/out/gltfpack" "$bin/gltfpack"
install -m 644 "$build/meshoptimizer-0.25/LICENSE.md" "$bin/gltfpack-LICENSE.md"
