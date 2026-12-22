#!/bin/sh
set -eu
cd "$(dirname "$0")"
../node_modules/.bin/tsc -p .
out=$(mktemp ./test-XXXXXX.cjs)
trap 'unlink "$out"' EXIT
../node_modules/.bin/esbuild core.test.ts --bundle --platform=node --packages=external --outfile="$out"
node --test "$out"
