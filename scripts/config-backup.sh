#!/usr/bin/env bash
set -euo pipefail
ID="${GITHUB_RUN_ID}-${GITHUB_RUN_ATTEMPT}-${GITHUB_SHA}"
ROOT="$(mktemp -d)"
trap 'rm -rf "$ROOT"' EXIT
mkdir -p "$ROOT/payload"
git ls-files -z -- ops .github/workflows | python3 -c 'import sys, os; from pathlib import PurePosixPath; paths=sys.stdin.buffer.read().split(bytes([0])); sys.stdout.buffer.write(bytes([0]).join(p for p in paths if p and os.path.isfile(p) and not os.path.islink(p) and (p.startswith(b".github/workflows/") or PurePosixPath(p.decode()).suffix in (".sh",".yml",".yaml",".json")))+bytes([0]))' > "$ROOT/files"
tar --null --verbatim-files-from --no-recursion -T "$ROOT/files" -czf "$ROOT/payload/config.tar.gz"
(cd "$ROOT/payload" && sha256sum config.tar.gz > SHA256SUMS && sha256sum -c SHA256SUMS)
DEST="${BACKUP_ROOT:-gdrive:stellcodex-genois/backups/config}/archive_${ID}"
rclone copy "$ROOT/payload/" "$DEST/" --immutable
mkdir "$ROOT/verify"
rclone copy "$DEST/" "$ROOT/verify/" --include config.tar.gz --include SHA256SUMS
cmp "$ROOT/payload/SHA256SUMS" "$ROOT/verify/SHA256SUMS"
(cd "$ROOT/verify" && sha256sum -c SHA256SUMS && tar -tzf config.tar.gz >/dev/null)
printf '%s\n' "$ID" > "$ROOT/COMPLETE"
rclone copyto "$ROOT/COMPLETE" "$DEST/COMPLETE" --immutable

