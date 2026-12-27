"""Isolated fixtures; no model calls, no live endpoint, no runtime approval."""
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[2]
FILES = (
    "SYSTEM_STATE.json", "START_HERE_STELLCODEX_V10.md",
    "OPERATOR_RULES.md", "RECOVERY_BASELINE.md",
    "ops/preflight_context_guard.sh",
    "docs/v10/00_V10_MASTER_CONSTITUTION.md",
    "docs/v10/16_V10_CONTEXT_CONTINUATION_PROTOCOL.md",
)

class GuardTests(unittest.TestCase):
    def setUp(self):
        ctx = tempfile.TemporaryDirectory()
        self.addCleanup(ctx.cleanup)
        self.temp = Path(ctx.name)
        self.root = self.temp / "release with spaces" / "checkout"
        for name in FILES:
            out = self.root / name
            out.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(ROOT / name, out)
        self.statefile = self.root / FILES[0]
        self.state = json.loads(self.statefile.read_text())
        self.guard = self.root / FILES[4]
        self.bin = self.temp / "bin"
        self.bin.mkdir()
        mock = self.bin / "curl"
        mock.write_text("""#!/bin/bash
[[ "$#" == 7 && "$1" == "--noproxy" && "$2" == "*" && "$3" == "--fail" &&
   "$4" == "--silent" && "$5" == "--max-time" && "$6" == 5 ]] || exit 98
case "${*: -1}" in
 http://127.0.0.1:8000/api/v1/health) [[ "$MOCK_BACKEND" != "HTTP_ERROR" ]] || exit 22; printf '%s' "$MOCK_BACKEND" ;;
 http://127.0.0.1:8000/api/v1/stell/health) [[ "$MOCK_AI" != "HTTP_ERROR" ]] || exit 22; printf '%s' "$MOCK_AI" ;;
 *) exit 99 ;;
esac
""")
        mock.chmod(0o700)
    def write(self):
        self.statefile.write_text(json.dumps(self.state))
    def run_guard(self, good=False, script=None, **overrides):
        env = {**os.environ, "PATH": f"{self.bin}:{os.environ['PATH']}",
               "MOCK_BACKEND": '{"status":"ok"}', "MOCK_AI": '{"status":"ok"}', **overrides}
        r = subprocess.run(["bash", str(script or self.guard)], cwd=self.temp,
                           env=env, capture_output=True, text=True)
        self.assertEqual(r.returncode, 0 if good else 1, r.stdout+r.stderr)
        self.assertIn("CONTEXT_OK=1" if good else "CONTEXT_FAIL=1", r.stdout)
        if not good:
            self.assertNotIn("CONTEXT_OK=1", r.stdout)
    def test_healthy_release(self): self.run_guard(True)
    def test_symlink(self):
        link = self.temp / "guard"; link.symlink_to(self.guard); self.run_guard(True,link)
    def test_old_phase(self):
        self.state['current_phase']='SELF_LEARNING_ACTIVE'; self.write(); self.run_guard()
    def test_reopen(self):
        self.state['v10_status']='ACTIVE'; self.write(); self.run_guard()
    def test_unlock(self):
        self.state['completed_phases_locked']=False; self.write(); self.run_guard()
    def test_forbidden_missing(self):
        self.state['forbidden_reopen'].remove('UI_REBUILD'); self.write(); self.run_guard()
    def test_forbidden_wrong_type(self):
        self.state['forbidden_reopen']='UI_REBUILD'; self.write(); self.run_guard()
    def test_authority(self):
        self.state['authorities']['server']='CODE'; self.write(); self.run_guard()
    def test_other_authorities(self):
        for key in ("github", "drive"):
            with self.subTest(key=key):
                original = self.state["authorities"][key]
                self.state["authorities"][key] = "RUNTIME_ONLY"
                self.write()
                self.run_guard()
                self.state["authorities"][key] = original
    def test_wrong_version(self):
        self.state["system_version"] = "V9"; self.write(); self.run_guard()
    def test_missing_required_tool_fails_before_health(self):
        # Only the fixture's curl and explicit local tools are visible.
        # Omit jq; a marker distinguishes a failure before health from one after.
        marker = self.temp / "network-attempt"
        for tool in ("bash", "realpath", "dirname", "grep"):
            executable = shutil.which(tool)
            self.assertIsNotNone(executable)
            (self.bin / tool).symlink_to(executable)
        mock = self.bin / "curl"
        mock.write_text('#!/bin/bash\nprintf "called" > "$MARKER"\nexit 99\n')
        self.run_guard(PATH=str(self.bin), MARKER=str(marker))
        self.assertFalse(marker.exists())
    def test_nonobject_health(self):
        for payload in ('[]', 'null', '"ok"', '{"status":true}', '{}'):
            with self.subTest(payload=payload):
                self.run_guard(MOCK_AI=payload)
    def test_missing_state(self):
        self.statefile.unlink(); self.run_guard()
    def test_invalid_json(self):
        self.statefile.write_text('{'); self.run_guard()
    def test_multiple_json(self):
        self.statefile.write_text('{}\n'+json.dumps(self.state)); self.run_guard()
    def test_missing_doc(self):
        (self.root/FILES[1]).unlink(); self.run_guard()
    def test_missing_recovery(self):
        (self.root/FILES[3]).unlink(); self.run_guard()
    def test_missing_canonical(self):
        (self.root/FILES[5]).unlink(); self.run_guard()
    def test_canonical_conflict(self):
        (self.root/FILES[6]).write_text('V10 is active'); self.run_guard()
    def test_doc_phase_conflict(self):
        f=self.root/FILES[1]; f.write_text(f.read_text().replace('current_phase: CONTINUATION_AND_MAINTENANCE','current_phase: SELF_LEARNING_ACTIVE')); self.run_guard()
    def test_backend_unhealthy(self): self.run_guard(MOCK_BACKEND='{"status":"error"}')
    def test_ai_unhealthy(self): self.run_guard(MOCK_AI='{"status":"error"}')
    def test_backend_http_error(self): self.run_guard(MOCK_BACKEND="HTTP_ERROR")
    def test_ai_http_error(self): self.run_guard(MOCK_AI="HTTP_ERROR")
    def test_malformed_health(self): self.run_guard(MOCK_BACKEND='bad')
    def test_multi_document_health(self): self.run_guard(MOCK_AI='{} {"status":"ok"}')
    def test_initial_training_closed(self):
        self.assertFalse(self.state['automatic_training']['enabled'])
        self.assertEqual(self.state['learning_status'],'UNVERIFIED')

if __name__ == '__main__':
    unittest.main(verbosity=2)
