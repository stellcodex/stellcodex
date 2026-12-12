"""Guard the boundary between uploaded source files and Viewer derivatives."""

import json
import struct
from pathlib import Path

CAD_CONVERSION_FAILED = "cad_conversion_failed"
CAD_CONVERSION_MESSAGE = "The original file was saved, but no viewable model was produced. You can retry processing."
_MAX_GLB_JSON_BYTES = 32 * 1024 * 1024


def is_source_mislabeled(filename: str, object_key: str, gltf_key: str | None) -> bool:
    return bool(gltf_key and gltf_key == object_key and Path(filename or "").suffix.lower() not in {".glb", ".gltf"})


def model_content_type(filename: str, object_key: str, gltf_key: str | None) -> str | None:
    if not gltf_key or is_source_mislabeled(filename, object_key, gltf_key):
        return None
    if gltf_key == object_key and Path(filename).suffix.lower() == ".gltf":
        return "model/gltf+json"
    return "model/gltf-binary"


def has_glb_geometry(path: Path) -> bool:
    """Cheap converter-output gate, not a browser render or full glTF validator."""
    try:
        size = path.stat().st_size
        with path.open("rb") as model:
            magic, version, total, json_size, chunk_type = struct.unpack("<4sIII4s", model.read(20))
            if (magic, version, total, chunk_type) != (b"glTF", 2, size, b"JSON"):
                return False
            if json_size % 4 or not 0 < json_size <= min(size - 28, _MAX_GLB_JSON_BYTES):
                return False
            doc = json.loads(model.read(json_size))
            binary_size, binary_type = struct.unpack("<I4s", model.read(8))
            if binary_type != b"BIN\x00" or binary_size <= 0 or model.tell() + binary_size != size:
                return False
        accessors = doc["accessors"]
        for mesh in doc["meshes"]:
            for primitive in mesh["primitives"]:
                index = primitive.get("attributes", {}).get("POSITION")
                if (
                    type(index) is int
                    and 0 <= index < len(accessors)
                    and accessors[index].get("type") == "VEC3"
                    and type(accessors[index].get("count")) is int
                    and accessors[index]["count"] > 0
                ):
                    return True
    except (OSError, struct.error, ValueError, TypeError, KeyError, AttributeError, IndexError, RecursionError):
        return False
    return False
