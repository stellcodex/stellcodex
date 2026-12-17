"""Check geometry of the known single-box smoke fixture, not arbitrary GLBs."""
import json
import math
from pathlib import Path
import struct
import sys


def native_box_extents(path):
    path = Path(path)
    if not 28 <= path.stat().st_size <= 2_000_000:
        raise ValueError("unexpected GLB size")
    blob = path.read_bytes()
    if struct.unpack_from("<4sII", blob) != (b"glTF", 2, len(blob)):
        raise ValueError("invalid GLB header")
    jl, jt = struct.unpack_from("<I4s", blob, 12)
    if jt != b"JSON" or not jl or jl % 4 or 28 + jl >= len(blob):
        raise ValueError("invalid JSON chunk")
    model = json.loads(blob[20:20 + jl])
    bl, bt = struct.unpack_from("<I4s", blob, 20 + jl)
    buf = blob[28 + jl:]
    if bt != b"BIN\x00" or bl != len(buf):
        raise ValueError("invalid BIN chunk")
    vertices = []
    for mesh in model["meshes"]:
        for primitive in mesh["primitives"]:
            if primitive.get("mode", 4) != 4:
                raise ValueError("not triangles")
            accessor = model["accessors"][primitive["attributes"]["POSITION"]]
            if accessor["type"] != "VEC3" or accessor["componentType"] != 5126 or "sparse" in accessor:
                raise ValueError("not a dense float position accessor")
            view = model["bufferViews"][accessor["bufferView"]]
            start = view.get("byteOffset", 0) + accessor.get("byteOffset", 0)
            stride, count = view.get("byteStride", 12), accessor["count"]
            if view.get("buffer", 0) != 0 or not 3 <= count <= 10000 or stride < 12:
                raise ValueError("invalid position range")
            if start < 0 or start + (count - 1) * stride + 12 > min(len(buf), view.get("byteOffset", 0) + view["byteLength"]):
                raise ValueError("positions exceed view")
            vertices.extend(struct.unpack_from("<fff", buf, start + i * stride) for i in range(count))
    if len(set(vertices)) < 8 or any(not math.isfinite(x) for point in vertices for x in point):
        raise ValueError("missing or invalid box vertices")
    return sorted(max(axis) - min(axis) for axis in zip(*vertices))


if __name__ == "__main__":
    observed = native_box_extents(sys.argv[1])
    expected = sorted(map(float, sys.argv[2:])) if len(sys.argv) == 5 else [0.03, 0.07, 0.10]
    if not all(math.isclose(a, b, rel_tol=0.01, abs_tol=1e-6) for a, b in zip(observed, expected)):
        raise SystemExit(f"Incorrect physical extents in metres: {observed} != {expected}")
    print("Native GLB vertex extents in metres:", observed)
