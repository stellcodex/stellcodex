import io
import json
import shutil
import struct
import unittest
from pathlib import Path

from PIL import Image
from app.workers.blender_render import render_glb, validate_glb


def glb(doc):
    encoded = json.dumps(doc).encode()
    encoded += b" " * (-len(encoded) % 4)
    return struct.pack("<4sIIII", b"glTF", 2, 20 + len(encoded), len(encoded), 0x4E4F534A) + encoded


class RenderValidationTest(unittest.TestCase):
    def test_invalid_inputs_fail_closed(self):
        inputs = [b"", b"not glb", glb({"meshes": []}),
                  glb({"meshes": [{}], "buffers": [{"uri": "file:///etc/passwd"}]}),
                  glb({"meshes": [{}], "images": [{"uri": "https://example.invalid/file"}]}),
                  glb({"meshes": [{}], "accessors": [{"count": 12_000_001}]}),
                  glb({"meshes": [{}], "extensionsUsed": ["KHR_draco_mesh_compression"]})]
        for data in inputs:
            with self.subTest(data=data[:40]), self.assertRaises(ValueError):
                validate_glb(data)

    def test_unknown_preset(self):
        with self.assertRaises(ValueError):
            render_glb(b"", "../../unsafe")

    @unittest.skipUnless(shutil.which("blender"), "Blender executable required")
    def test_real_repo_demo_model(self):
        demo = Path(__file__).resolve().parents[2] / "frontend/public/demo-cad/plate-36f2ad9b.glb"
        if not demo.is_file():
            self.skipTest("Repository demo unavailable")
        result = render_glb(demo.read_bytes(), "studio_soft", format="JPEG")
        with Image.open(io.BytesIO(result)) as image:
            self.assertEqual(image.size, (1200, 900))
            self.assertEqual(image.format, "JPEG")
            self.assertGreater(max(hi-lo for lo, hi in image.convert("RGB").getextrema()), 30)
            self.assertGreater(len(result), 10000)


if __name__ == "__main__":
    unittest.main()
