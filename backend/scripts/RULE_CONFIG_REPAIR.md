# P0 rule configuration repair (operator reviewed)

This is staged candidate tooling, not an application startup seed. V10-09 mandates
fail-closed operation: code-default thresholds must never substitute for missing rules.
No production rule values are built into this script or its invocation. The actual
Render DATABASE_URL must first be matched by its **hostname and database name only**
to the authorized Neon target. Do not print the secret-bearing URL.

1. Work against a disposable test PostgreSQL database first (using existing secure
   DATABASE_URL injection); run the local mock tests and real PostgreSQL schema and
   rollback tests. Confirm schema, privileges, dependents and backups, and obtain
   owner approval for the exact reviewed versioned rule document and target.
2. Run a rollback-only migration rehearsal:

   `python backend/scripts/repair_rule_configs.py migrate --expected-host HOST --expected-db DB`

3. After explicit schema approval, rerun that command with `--apply`. It does not
   seed: only creates a missing table, checks exact current column types and
   uniqueness, or renames a *known and empty* legacy table to retained
   `rule_configs_legacy_empty_v1` then creates current schema. Unknown, nonempty,
   dependent or ambiguous legacy schemas fail closed. A pre-existing archive blocks
   a repeated migration that still sees the legacy schema.
4. The approved JSON document must contain exactly these keys:
   `materials`, `draft_min_deg`, `wall_mm_min`, `wall_mm_max`, `runner_mode_default`,
   `hot_runner`, `version`. A non-placeholder version and exact SHA-256 are required.
   Review its values with the owner. The synthetic TEST data in the unit regression
   file is **not** production configuration. Compute hash locally and verify approval.
5. Rehearse the seed without committing; then only with explicit approval add
   `--apply` to the following:

   `python backend/scripts/repair_rule_configs.py seed --expected-host HOST --expected-db DB --document /secure/path/approved-rules.json --approved-sha256 APPROVED_DIGEST`

   The script refuses any differing existing rules (even disabled ones). A matching
   already-seeded singleton is a no-op. It never overwrites, disables or deletes rules.
6. Independently validate the active row and loader and perform authorized real CAD upload,
   Redis, S3 and worker tests. Do not label a schema/seed operation as a successful end-to-end repair.

Rollback: dry runs always roll back; any unsuccessful command closes the uncommitted
connection. Applied schema repair retains the original empty table; restoring it and
removing/reverting newly used tables requires owner approval, isolated restoration rehearsal
and a real backup; do not blindly drop the canonical table after application writes.
There is no automated destructive downgrade.

Tests: `python backend/tests/test_503_rule_repair_candidate.py` exercises synthetic
documents, target guards, fail-closed loader, log redaction, idempotency and legacy
nonempty refusal; it uses mocks for the database. PostgreSQL integration, live Render
identity, actual approved rule config, and full authenticated CAD test remain unverified.
