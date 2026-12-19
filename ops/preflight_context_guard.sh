#!/usr/bin/env bash
# STELLCODEX V10 — maintenance context guard.
# CONTEXT_OK confirms context and existing HTTP liveness only; never release approval.
set -euo pipefail

REPO_ROOT="/root/workspace"
FAIL=0
echo "============================================"
echo "  STELLCODEX V10 — MAINTENANCE CONTEXT GUARD"
echo "============================================"

for rel in SYSTEM_STATE.json START_HERE_STELLCODEX_V10.md OPERATOR_RULES.md RECOVERY_BASELINE.md \
  docs/v10/00_V10_MASTER_CONSTITUTION.md docs/v10/16_V10_CONTEXT_CONTINUATION_PROTOCOL.md; do
  if [[ -s "$REPO_ROOT/$rel" ]]; then
    echo "[OK] required record: $rel"
  else
    echo "[FAIL] missing or empty record: $rel"
    FAIL=1
  fi
done

# Require consistent machine-readable phase markers in the active operator records.
# Historical archival notes are not inspected or modified.
for rel in START_HERE_STELLCODEX_V10.md OPERATOR_RULES.md RECOVERY_BASELINE.md; do
  if [[ "$(grep -c '^current_phase:' "$REPO_ROOT/$rel" 2>/dev/null || true)" == "1" ]] && \
     [[ "$(grep -c '^v10_phase_status:' "$REPO_ROOT/$rel" 2>/dev/null || true)" == "1" ]] && \
     grep -Fqx 'current_phase: CONTINUATION_AND_MAINTENANCE' "$REPO_ROOT/$rel" && \
     grep -Fqx 'v10_phase_status: CLOSED' "$REPO_ROOT/$rel"; then
    echo "[OK] aligned phase record: $rel"
  else
    echo "[FAIL] inconsistent phase record: $rel"
    FAIL=1
  fi
done

# Require a single JSON document, exact phase/lock and unchanged authority model.
if jq -es '
  length == 1 and (.[0] |
    type == "object" and
    .system_version == "V10" and
    .current_phase == "CONTINUATION_AND_MAINTENANCE" and
    .v10_phase_status == "CLOSED" and
    .completed_phases_locked == true and
    .authorities.github == "CODE" and
    .authorities.drive == "ARCHIVE" and
    .authorities.server == "RUNTIME_ONLY" and
    (.forbidden_reopen | type == "array") and
    (.forbidden_reopen as $flags |
      ["UI_REBUILD", "CORE_REWRITE", "FRONTEND_RESET"] |
      all(. as $required | $flags | index($required) != null))
  )
' "$REPO_ROOT/SYSTEM_STATE.json" >/dev/null 2>&1; then
  echo "[OK] maintenance phase, closed V10, locks and authority"
else
  echo "[FAIL] invalid, missing or inconsistent canonical state"
  FAIL=1
fi

# A non-2xx response, invalid/multiple JSON documents, wrong status, missing tool,
# connection failure or timeout must fail. Never print untrusted response bodies.
check_liveness() {
  local name="$1" url="$2" result body status
  if result=$(curl --fail --silent --show-error --connect-timeout 3 --max-time 5 \
      --write-out $'\n%{http_code}' "$url" 2>/dev/null); then
    status="${result##*$'\n'}"
    body="${result%$'\n'*}"
    if [[ "$status" =~ ^2[0-9][0-9]$ ]] && printf '%s' "$body" | \
        jq -es 'length == 1 and (.[0] | type == "object" and .status == "ok")' >/dev/null 2>&1; then
      echo "[OK] $name liveness"
      return 0
    fi
  fi
  echo "[FAIL] $name liveness"
  return 1
}

# Preserve existing runtime URLs. These routes are not dependency-health probes.
check_liveness "backend" "http://127.0.0.1:8000/api/v1/health" || FAIL=1
check_liveness "STELL compatibility route" "http://127.0.0.1:8000/api/v1/stell/health" || FAIL=1

echo "--------------------------------------------"
if [[ "$FAIL" -eq 0 ]]; then
  echo "CONTEXT_OK=1"
  echo "Context and liveness checks passed; independent dependency readiness and task approval still required."
  exit 0
fi
echo "CONTEXT_FAIL=1"
echo "One or more context checks failed. DO NOT PROCEED."
exit 1
