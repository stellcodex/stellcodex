"""Offline maintenance context guard regression. Does not contact live systems."""
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import threading
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

ROOT = Path(__file__).resolve().parents[2]
RECORDS = (
    "SYSTEM_STATE.json", "START_HERE_STELLCODEX_V10.md", "OPERATOR_RULES.md",
    "RECOVERY_BASELINE.md", "docs/v10/00_V10_MASTER_CONSTITUTION.md",
    "docs/v10/16_V10_CONTEXT_CONTINUATION_PROTOCOL.md",
)
PHASE = "CONTINUATION_AND_MAINTENANCE"


class ContextGuardTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(prefix="scx-context-")
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        self.responses = {
            "/api/v1/health": (200, b'{"status":"ok"}'),
            "/api/v1/stell/health": (200, b'{"status":"ok","service":"stell"}'),
        }
        responses = self.responses

        class Handler(BaseHTTPRequestHandler):
            def do_GET(self):
                status, body = responses.get(self.path, (404, b""))
                self.send_response(status)
                self.end_headers()
                self.wfile.write(body)

            def log_message(self, *args):
                pass

        self.server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()
        self.addCleanup(self.close_server)

        for rel in RECORDS:
            target = self.root / rel
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(ROOT / rel, target)
        source = (ROOT / "ops/preflight_context_guard.sh").read_text()
        # Change only the deployment path and the two fixed loopback port literals
        # in a TEMPORARY COPY. The candidate script gains no test/bypass flag.
        assert source.count('REPO_ROOT="/root/workspace"') == 1
        assert source.count("http://127.0.0.1:8000/") == 2
        source = source.replace('REPO_ROOT="/root/workspace"', f'REPO_ROOT="{self.root}"')
        source = source.replace("http://127.0.0.1:8000/", f"http://127.0.0.1:{self.server.server_port}/")
        self.script = self.root / "test-guard.sh"
        self.script.write_text(source)

    def close_server(self):
        self.server.shutdown()
        self.server.server_close()
        self.thread.join(timeout=2)

    def change_state(self, **values):
        p = self.root / "SYSTEM_STATE.json"
        data = json.loads(p.read_text())
        data.update(values)
        p.write_text(json.dumps(data))

    def run_guard(self, expected):
        result = subprocess.run(["bash", str(self.script)], text=True,
                                capture_output=True, timeout=15,
                                env={**os.environ, "NO_PROXY": "127.0.0.1", "no_proxy": "127.0.0.1"})
        self.assertEqual(result.returncode, 0 if expected else 1, result.stdout + result.stderr)
        self.assertIn("CONTEXT_OK=1" if expected else "CONTEXT_FAIL=1", result.stdout)
        self.assertNotIn("CONTEXT_FAIL=1" if expected else "CONTEXT_OK=1", result.stdout)
        return result

    def test_valid_maintenance_context(self):
        result = self.run_guard(True)
        self.assertIn("independent dependency readiness", result.stdout)

    def test_legacy_phase_rejected(self):
        self.change_state(current_phase="SELF_LEARNING_ACTIVE")
        self.run_guard(False)

    def test_unclosed_v10_rejected(self):
        self.change_state(v10_phase_status="ACTIVE")
        self.run_guard(False)

    def test_lock_false_rejected(self):
        self.change_state(completed_phases_locked=False)
        self.run_guard(False)

    def test_lock_string_rejected(self):
        self.change_state(completed_phases_locked="true")
        self.run_guard(False)

    def test_missing_forbidden_flag_rejected(self):
        self.change_state(forbidden_reopen=["UI_REBUILD", "CORE_REWRITE"])
        self.run_guard(False)

    def test_string_forbidden_rejected(self):
        self.change_state(forbidden_reopen="UI_REBUILD CORE_REWRITE FRONTEND_RESET")
        self.run_guard(False)

    def test_authority_drift_rejected(self):
        self.change_state(authorities={"github": "CODE", "drive": "ARCHIVE", "server": "CODE"})
        self.run_guard(False)

    def test_wrong_version_rejected(self):
        self.change_state(system_version="V11")
        self.run_guard(False)

    def test_missing_record_rejected(self):
        (self.root / RECORDS[1]).unlink()
        self.run_guard(False)

    def test_empty_canonical_document_rejected(self):
        (self.root / RECORDS[-1]).write_text("")
        self.run_guard(False)

    def test_stale_operator_document_rejected(self):
        p = self.root / "OPERATOR_RULES.md"
        p.write_text(p.read_text().replace(
            "current_phase: CONTINUATION_AND_MAINTENANCE",
            "current_phase: SELF_LEARNING_ACTIVE"))
        self.run_guard(False)

    def test_conflicting_recovery_marker_rejected(self):
        p = self.root / "RECOVERY_BASELINE.md"
        p.write_text(p.read_text() + "\ncurrent_phase: SELF_LEARNING_ACTIVE\n")
        self.run_guard(False)

    def test_malformed_state_rejected(self):
        (self.root / RECORDS[0]).write_text("{")
        self.run_guard(False)

    def test_multiple_state_documents_rejected(self):
        p = self.root / RECORDS[0]
        p.write_text(p.read_text() + p.read_text())
        self.run_guard(False)

    def test_failed_backend_status(self):
        self.responses["/api/v1/health"] = (503, b'{"status":"ok"}')
        self.run_guard(False)

    def test_redirect_rejected_even_if_ok_body(self):
        self.responses["/api/v1/stell/health"] = (302, b'{"status":"ok"}')
        self.run_guard(False)

    def test_bad_health_state(self):
        self.responses["/api/v1/health"] = (200, b'{"status":"fail"}')
        self.run_guard(False)

    def test_malformed_health_redacted(self):
        self.responses["/api/v1/health"] = (200, b'synthetic-sensitive-test-string')
        result = self.run_guard(False)
        self.assertNotIn("synthetic-sensitive-test-string", result.stdout + result.stderr)

    def test_multiple_health_documents_rejected(self):
        self.responses["/api/v1/stell/health"] = (200, b'{"status":"ok"} {"status":"ok"}')
        self.run_guard(False)

    def test_document_phase_alignment(self):
        for name in ("OPERATOR_RULES.md", "START_HERE_STELLCODEX_V10.md", "RECOVERY_BASELINE.md"):
            value = (ROOT / name).read_text()
            self.assertIn(PHASE, value)
            self.assertNotIn("SELF_LEARNING_ACTIVE", value)
        # Canonical frozen documents are consumed, not modified.
        self.assertIn(PHASE, (ROOT / RECORDS[-1]).read_text())


if __name__ == "__main__":
    unittest.main()
