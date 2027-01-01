"""Offline regression for the worker's real Blender download/checksum RUN block."""
import hashlib
import io
import os
import re
from pathlib import Path
import subprocess
import tarfile
import tempfile
import unittest

DOCKERFILE = Path(__file__).resolve().parents[1] / "Dockerfile.worker"
ARCHIVE = "blender-4.5.6-linux-x64.tar.xz"


class BlenderDownloadContract(unittest.TestCase):
    def execute(self, scenario, dockerfile=DOCKERFILE):
        with tempfile.TemporaryDirectory(prefix="blender-download-") as directory:
            root = Path(directory)
            for name in ("tmp", "opt", "bin", "fixtures"):
                (root / name).mkdir()
            fixture = root / "fixtures" / ARCHIVE
            content = b"#!/bin/sh\nprintf 'Blender fixture\\n'\n"
            with tarfile.open(fixture, "w:xz") as archive:
                entry = tarfile.TarInfo("blender-test/blender")
                entry.size = len(content)
                entry.mode = 0o755
                archive.addfile(entry, io.BytesIO(content))
            digest = hashlib.sha256(fixture.read_bytes()).hexdigest()
            if scenario == "corrupt":
                fixture.write_bytes(fixture.read_bytes() + b"tampered")
            manifest = root / "fixtures" / "manifest"
            name = "unrelated.tar.xz" if scenario == "missing" else ARCHIVE
            manifest.write_text(f"{digest}  {name}\n", encoding="utf-8")
            # Only this fake curl is allowed. The 'URL' values are synthetic labels.
            curl = root / "bin" / "curl"
            curl.write_text("""#!/usr/bin/env python3
import os, pathlib, shutil, sys
args = sys.argv[1:]
source = args[1]
dest = pathlib.Path(args[3])
if args[0] not in ('-L', '-fL') or args[2] != '-o' or source not in ('archive', 'manifest'):
    sys.exit(90)
if os.environ['SCENARIO'] == source + '-http-error':
    if 'f' in args[0]:
        sys.exit(22)
    dest.write_text('HTTP error')
    sys.exit(0)
fixture = pathlib.Path(os.environ['FIXTURES'])
shutil.copyfile(fixture / (os.environ['ARCHIVE'] if source == 'archive' else 'manifest'), dest)
""", encoding="utf-8")
            curl.chmod(0o755)
            source = dockerfile.read_text(encoding="utf-8")
            block = source.split("RUN mkdir -p /opt/blender/4.5.6", 1)[1].split("\n\n", 1)[0]
            command = "mkdir -p /opt/blender/4.5.6" + block
            # Map only container absolute paths into the temporary fixture.
            paths = {
                "/usr/local/bin/blender": root / "bin" / "blender",
                "/opt/blender": root / "opt" / "blender",
                "/tmp": root / "tmp",
            }
            command = re.sub(
                r"/usr/local/bin/blender|/opt/blender|(?<![\w/])/tmp(?=/|\s|$)",
                lambda match: str(paths[match.group(0)]), command,
            )
            env = {
                **os.environ,
                "PATH": str(root / "bin") + os.pathsep + os.environ["PATH"],
                "BLENDER_URL": "archive",
                "BLENDER_SHA256_URL": "manifest",
                "FIXTURES": str(root / "fixtures"),
                "ARCHIVE": ARCHIVE,
                "SCENARIO": scenario,
            }
            result = subprocess.run(["/bin/sh", "-c", command], cwd=root,
                                    env=env, capture_output=True, text=True)
            installed = (root / "bin" / "blender").exists()
            cleaned = not any((root / "tmp").iterdir())
            return result, installed, cleaned

    def test_verified_archive_installs_and_cleans_up(self):
        result, installed, cleaned = self.execute("valid")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn(f"{ARCHIVE}: OK", result.stdout)
        self.assertIn("Blender fixture", result.stdout)
        self.assertTrue(installed)
        self.assertTrue(cleaned)

    def test_invalid_checksum_and_http_errors_fail_before_install(self):
        for scenario in ("corrupt", "missing", "archive-http-error", "manifest-http-error"):
            with self.subTest(scenario=scenario):
                result, installed, _ = self.execute(scenario)
                self.assertNotEqual(result.returncode, 0)
                self.assertFalse(installed)
                self.assertNotIn("Blender fixture", result.stdout)
                if scenario.endswith("http-error"):
                    self.assertEqual(result.returncode, 22)
                elif scenario == "corrupt":
                    self.assertIn(f"{ARCHIVE}: FAILED", result.stdout)
                else:
                    self.assertIn("no properly formatted checksum lines", result.stderr)


if __name__ == "__main__":
    unittest.main()
