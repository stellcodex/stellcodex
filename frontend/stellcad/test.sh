#!/bin/sh
set -eu
cd "$(dirname "$0")"
../node_modules/.bin/tsc -p .
out=$(mktemp ./test-XXXXXX.cjs)
trap 'unlink "$out"' EXIT
../node_modules/.bin/esbuild core.test.ts --bundle --platform=node --packages=external --outfile="$out"
node --test "$out"
engine=$(mktemp ./engine-XXXXXX.mjs)
trap 'unlink "$out"; unlink "$engine"' EXIT
../node_modules/.bin/esbuild engine.test.ts --bundle --platform=node --format=esm --packages=external --outfile="$engine"
node --test "$engine"
node --test memory.test.cjs
