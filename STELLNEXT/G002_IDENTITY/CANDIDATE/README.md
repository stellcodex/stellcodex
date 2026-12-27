# G-002 — candidate dependency regression

This directory is an isolated lab migration, not the live STELLCODEX
dependency manifest. Historical ACCEPTANCE, HARDENING and RESIDUAL evidence
and source files remain immutable. No production application, V10, JWT
key, vault, AWS instance or user data is accessed.

The candidate requirements pin the previous 26-package graph, with
PyJWT 2.15.1 and pypdf 7.4.2 selected from the independent OSV/PyPI probe.
An exact installed graph is collected and scanned again; a zero advisory
match is a dated observation, not a guarantee. Packages are installed only
in a disposable virtual environment; the requirements are exact version
pins, not a wheel-hash supply-chain attestation.

## Reproduce

Run on the explicitly approved standard disposable test runner only:

```bash
python3 -m venv /tmp/g002-candidate-venv
/tmp/g002-candidate-venv/bin/python -m pip install --only-binary=:all: --no-cache-dir -r STELLNEXT/G002_IDENTITY/CANDIDATE/requirements-pinned.txt
/tmp/g002-candidate-venv/bin/python -B STELLNEXT/G002_IDENTITY/CANDIDATE/run_candidate.py --output /tmp/g002-candidate-evidence
```

The runner verifies the historical hardening harness SHA-256, copies only
the lab under a temporary directory, and reproduces the original PDF
fixture generation with per-test checkpoints. Then it applies an exact,
one-occurrence fixture API migration:

- old PDF fixture writer: `PdfWriter.add_js(...)`;
- new documented API: `PdfWriter.add_open_action(JavaScript(...))`.

The active PDF remains a synthetic JavaScript-bearing PDF. Its rejection
is required by the same parser assertion; a benign PDF must still pass.
Only the fixture authoring API and redacted diagnostic checkpoints differ;
parser policies, security assertions and test order are unchanged.
All 53 hardening test names/groups, 40 baseline tests and 13 kernel isolation
tests must match the historical manifests. Failures are not treated as PASS
and no tests are skipped. Outputs include actual installed dependency graph,
OSV/PyPI results, all test records and source hashes. Error diagnostics are
bounded class and source location only, with no credential/error payload.

A local smoke run may be made with the existing environment and
`--local-smoke`. It cannot be treated as the target-version candidate result.
No workflow from the temporary test branch is brought into main.

Reference: [pypdf PdfWriter add_open_action](https://pypdf.readthedocs.io/en/stable/modules/PdfWriter.html),
[OSV](https://osv.dev/).

## Recorded verification (2026-12-27)

[Actual runtime](https://github.com/stellcodex/stellcodex/actions/runs/52133428973),
job 161205395991, ran from source commit
`59bfcf2416deae2cd1c181d1983d1ab80f8a62c8`.
The historical harness reproduced the pypdf deprecation failure after
22 passing checks. The migrated harness passed 53/53, baseline 40/40,
kernel 13/13, with matching test manifests; the exact installed graph
of 26 packages had 26 published versions and zero OSV matches at scan time.
The [redacted evidence](CANDIDATE_EVIDENCE.json) preserves the actual job
log records and prior evidence hashes; [LOCK.json](LOCK.json) is
byte-identical (SHA-256 verified) to the runtime lock. The runtime SBOM
digest is recorded, but the ephemeral SBOM itself was not archived.
The temporary workflow was removed in commit
`ec7c906d3df142c361882a442256f66e285c4476` and never merged.
The core gate verifies evidence integrity; it does not repeat the external
scan. Technical PASS is not formal owner acceptance, production readiness,
or permission to deploy.
