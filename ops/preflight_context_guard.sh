#!/usr/bin/env bash
# STELLCODEX — V10 closure / maintenance context guard.
# Run on the actual execution target; no provider or training authorization.
set -euo pipefail

FAIL=0
fail() { printf '[FAIL] %s\n' "$1"; FAIL=1; }
finish_failure() { printf 'CONTEXT_FAIL=1\nOne or more checks failed. DO NOT PROCEED.\n'; exit 1; }

for tool in realpath dirname jq curl grep; do
  command -v "$tool" >/dev/null 2>&1 || fail "required tool missing: $tool"
done
[[ "$FAIL" -eq 0 ]] || finish_failure
SCRIPT_PATH=$(realpath -e -- "${BASH_SOURCE[0]}") || finish_failure
REPO_ROOT=$(cd -- "$(dirname -- "$SCRIPT_PATH")/.." && pwd -P) || finish_failure

printf 'STELLCODEX — PREFLIGHT CONTEXT GUARD\n'
[[ -d "$REPO_ROOT" ]] || fail 'repo root missing'
for file in SYSTEM_STATE.json START_HERE_STELLCODEX_V10.md OPERATOR_RULES.md RECOVERY_BASELINE.md docs/v10/00_V10_MASTER_CONSTITUTION.md docs/v10/16_V10_CONTEXT_CONTINUATION_PROTOCOL.md; do
  [[ -f "$REPO_ROOT/$file" && -r "$REPO_ROOT/$file" ]] || fail "required file missing: $file"
done

state="$REPO_ROOT/SYSTEM_STATE.json"
if jq -es '
  length == 1 and (.[0] | type == "object" and
  .system_version == "V10" and
  .current_phase == "CONTINUATION_AND_MAINTENANCE" and
  .v10_status == "CLOSED" and
  .completed_phases_locked == true and
  (.forbidden_reopen | type == "array" and all(.[]; type == "string")) and
  (["UI_REBUILD","CORE_REWRITE","FRONTEND_RESET","PHASE_REOPEN","SERVER_AS_AUTHORITY"] -
    .forbidden_reopen | length == 0) and
  .authorities.github == "CODE" and
  .authorities.drive == "ARCHIVE" and
  .authorities.server == "RUNTIME_ONLY")
' "$state" >/dev/null 2>&1; then
  printf '[OK] maintenance state, closure, locks and authorities\n'
else
  fail 'state invalid or not aligned with V10 closure'
fi
anchor="$REPO_ROOT/docs/v10/16_V10_CONTEXT_CONTINUATION_PROTOCOL.md"
grep -Fq -- 'V10 Phase**: CLOSED.' "$anchor" 2>/dev/null || fail 'canonical closure not confirmed'
grep -Fq -- 'Next Active Phase**: CONTINUATION_AND_MAINTENANCE.' "$anchor" 2>/dev/null || fail 'canonical maintenance phase not confirmed'
for doc in START_HERE_STELLCODEX_V10.md RECOVERY_BASELINE.md; do
  grep -Fxq 'current_phase: CONTINUATION_AND_MAINTENANCE' "$REPO_ROOT/$doc" 2>/dev/null || fail "$doc phase mismatch"
  grep -Fxq 'v10_status: CLOSED' "$REPO_ROOT/$doc" 2>/dev/null || fail "$doc closure mismatch"
done
grep -Fq 'CONTINUATION_AND_MAINTENANCE' "$REPO_ROOT/OPERATOR_RULES.md" 2>/dev/null || fail 'operator rules phase mismatch'

for endpoint in /api/v1/health /api/v1/stell/health; do
  if health=$(curl --noproxy '*' --fail --silent --max-time 5 "http://127.0.0.1:8000$endpoint" 2>/dev/null) &&
      jq -es 'length == 1 and (.[0] | type == "object" and .status == "ok")' <<<"$health" >/dev/null 2>&1; then
    printf '[OK] health %s\n' "$endpoint"
  else
    fail "health $endpoint"
  fi
done
if [[ "$FAIL" -eq 0 ]]; then
  printf 'CONTEXT_OK=1\nContext checks passed; other authorization gates still apply.\n'
else
  finish_failure
fi
