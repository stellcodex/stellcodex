#!/usr/bin/env bash
set -euo pipefail
SCRIPT="$(cd "$(dirname "$0")" && pwd)/config-backup.sh"
ROOT="$(mktemp -d)"
trap 'rm -rf "$ROOT"' EXIT
mkdir -p "$ROOT/repo/ops" "$ROOT/repo/.github/workflows" "$ROOT/remote/legacy" "$ROOT/bin"
printf 'keep\n' > "$ROOT/remote/legacy/original"
cd "$ROOT/repo"
git init -q
printf 'fixture\n' > ops/example.json
printf 'excluded\n' > ops/private.txt
printf 'workflow\n' > .github/workflows/example.yml
ln -s private.txt ops/linked.json
git add .
git -c user.name=Test -c user.email=test@example.invalid commit -qm fixture
export GITHUB_RUN_ID=123 GITHUB_RUN_ATTEMPT=1 GITHUB_SHA="$(git rev-parse HEAD)" BACKUP_ROOT="$ROOT/remote"
REAL_RCLONE="$(command -v rclone)"
export REAL_RCLONE
cat > "$ROOT/bin/rclone" <<'EOF'
#!/usr/bin/env bash
if [[ "$1" == copyto && "${FAIL_COMPLETE:-0}" == 1 ]]; then exit 17; fi
exec "$REAL_RCLONE" "$@"
EOF
chmod +x "$ROOT/bin/rclone"
export PATH="$ROOT/bin:$PATH"
if FAIL_COMPLETE=1 bash "$SCRIPT"; then echo "Expected interrupted backup failure"; exit 1; fi
test ! -e "$BACKUP_ROOT/archive_123-1-$GITHUB_SHA/COMPLETE"
export GITHUB_RUN_ATTEMPT=2
bash "$SCRIPT"
DEST="$BACKUP_ROOT/archive_123-2-$GITHUB_SHA"
test -f "$DEST/COMPLETE"
(cd "$DEST" && sha256sum -c SHA256SUMS)
mkdir "$ROOT/restore"
tar -xzf "$DEST/config.tar.gz" -C "$ROOT/restore"
cmp ops/example.json "$ROOT/restore/ops/example.json"
cmp .github/workflows/example.yml "$ROOT/restore/.github/workflows/example.yml"
test ! -e "$ROOT/restore/ops/private.txt"
test ! -L "$ROOT/restore/ops/linked.json"
test ! -e "$ROOT/restore/ops/linked.json"
test "$(cat "$BACKUP_ROOT/legacy/original")" = keep
printf 'corrupt' >> "$DEST/config.tar.gz"
if (cd "$DEST" && sha256sum -c SHA256SUMS); then echo "Expected corruption rejection"; exit 1; fi
echo "Offline backup interruption, retry, restore and corruption checks passed"
