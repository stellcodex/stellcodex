"""Bounded, headless renderer for self-contained GLB derivatives only."""
import io
import json
import os
import shutil
import struct
import subprocess
import tempfile
from pathlib import Path

from PIL import Image

MAX_GLB_BYTES = 64 * 1024 * 1024
PRESETS = {"preview_low", "studio_soft", "technical_white", "exploded_shadow"}


def validate_glb(data: bytes) -> None:
    if not 20 <= len(data) <= MAX_GLB_BYTES:
        raise ValueError("GLB size outside render limits")
    magic, version, length, json_length, kind = struct.unpack_from("<4sIIII", data)
    if magic != b"glTF" or version != 2 or length != len(data) or kind != 0x4E4F534A:
        raise ValueError("Only self-contained GLB v2 is supported")
    if not 0 < json_length <= min(8 * 1024 * 1024, len(data) - 20):
        raise ValueError("Invalid GLB manifest")
    doc = json.loads(data[20:20 + json_length])
    if not isinstance(doc, dict):
        raise ValueError("Invalid GLB manifest")
    if any("uri" in item for item in doc.get("buffers", []) + doc.get("images", [])):
        raise ValueError("External assets are not supported")
    if any(ext in doc.get("extensionsUsed", []) for ext in {
        "KHR_draco_mesh_compression", "EXT_meshopt_compression", "KHR_texture_basisu"
    }):
        raise ValueError("Compressed GLB is not supported by the render worker")
    if len(doc.get("nodes", [])) > 12000 or len(doc.get("meshes", [])) > 4000:
        raise ValueError("Assembly exceeds render limits")
    accessors = doc.get("accessors", [])
    if sum(int(a.get("count", 0)) for a in accessors) > 12_000_000:
        raise ValueError("Geometry exceeds render limits")
    if not doc.get("meshes"):
        raise ValueError("No model geometry")


def render_glb(data: bytes, preset: str, *, format: str = "WEBP") -> bytes:
    if preset not in PRESETS or format not in {"WEBP", "JPEG"}:
        raise ValueError("Invalid render settings")
    validate_glb(data)
    executable = shutil.which("blender")
    if not executable:
        raise RuntimeError("Blender unavailable")
    script = Path(__file__).with_name("blender_scene.py")
    with tempfile.TemporaryDirectory(prefix="scx-render-") as directory:
        path = Path(directory)
        source, output = path / "model.glb", path / "render.png"
        source.write_bytes(data)
        # No shell, remote assets, model scripts, or provider credentials.
        env = {k: v for k, v in os.environ.items() if k in {
            "PATH", "LD_LIBRARY_PATH", "LANG", "LC_ALL", "TZ"
        }}
        env.update(HOME=directory, TMPDIR=directory, OMP_NUM_THREADS="2")
        try:
            result = subprocess.run(
                [executable, "--background", "--factory-startup", "--disable-autoexec", "--offline-mode",
                 "--threads", "2", "--python-exit-code", "23", "--python", str(script),
                 "--", str(source), str(output), preset],
                cwd=directory, env=env, stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL, timeout=150, check=False,
            )
        except subprocess.TimeoutExpired as exc:
            raise RuntimeError("Render time limit exceeded") from exc
        if result.returncode != 0 or not output.is_file():
            raise RuntimeError("Blender could not render this model")
        with Image.open(output) as image:
            image.load()
            if image.width < 640 or image.height < 480:
                raise RuntimeError("Invalid render dimensions")
            if all(lo == hi for lo, hi in image.convert("RGB").getextrema()):
                raise RuntimeError("Render contains no visible geometry")
            buffer = io.BytesIO()
            image.convert("RGB").save(buffer, format=format, quality=90)
            return buffer.getvalue()
