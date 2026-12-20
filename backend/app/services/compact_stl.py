"""Bounded binary STL conversion for installations without object storage."""
import io
import json
import struct

import numpy as np
from PIL import Image, ImageDraw

MAX_BYTES = 1024 * 1024
MAX_STEP = 8 * MAX_BYTES
MAX_MESH = 84 + 50 * 80000
BUCKET = "postgres-cad-v1"


def convert(data: bytes, *, original_step: bytes | None = None, step_preview: bool = False):
    limit = MAX_MESH if step_preview or original_step is not None else MAX_BYTES
    if original_step is not None and (len(original_step) > MAX_STEP or
            not original_step.lstrip().startswith(b"ISO-10303-21;") or
            b"END-ISO-10303-21;" not in original_step[-4096:]):
        raise ValueError("Invalid STEP envelope")
    if not 134 <= len(data) <= limit:
        raise ValueError("Invalid STL size")
    count = struct.unpack_from("<I", data, 80)[0]
    if len(data) != 84 + count * 50:
        raise ValueError("Expected a binary STL")
    faces = np.ndarray((count, 3, 3), dtype="<f4", buffer=data, offset=96,
                       strides=(50, 12, 4)).astype(float)
    if not np.isfinite(faces).all() or np.abs(faces).max() > 1e7:
        raise ValueError("Invalid coordinates")
    normals = np.cross(faces[:, 1] - faces[:, 0], faces[:, 2] - faces[:, 0])
    lengths = np.linalg.norm(normals, axis=1)
    valid = lengths > 1e-15
    if not valid.any():
        raise ValueError("Empty geometry")
    faces = faces[valid]
    normals = normals[valid] / lengths[valid, None]
    vertices = faces.reshape(-1, 3).astype("<f4")
    binary = vertices.tobytes() + normals.repeat(3, axis=0).astype("<f4").tobytes()
    doc = {
        "asset": {"version": "2.0"}, "scene": 0, "scenes": [{"nodes": [0]}],
        "nodes": [{"mesh": 0, "name": "STL"}],
        "meshes": [{"primitives": [{"attributes": {"POSITION": 0, "NORMAL": 1}, "material": 0}]}],
        "materials": [{"doubleSided": True, "pbrMetallicRoughness": {
            "baseColorFactor": [0.22, 0.47, 0.78, 1], "metallicFactor": 0.1}}],
        "buffers": [{"byteLength": len(binary)}],
        "bufferViews": [{"buffer": 0, "byteOffset": i * vertices.nbytes,
                         "byteLength": vertices.nbytes} for i in range(2)],
        "accessors": [{"bufferView": i, "componentType": 5126, "type": "VEC3",
                       "count": len(vertices)} for i in range(2)],
    }
    doc["accessors"][0].update(min=vertices.min(0).tolist(), max=vertices.max(0).tolist())
    header = json.dumps(doc).encode()
    header += b" " * (-len(header) % 4)
    glb = (struct.pack("<4sIII4s", b"glTF", 2, 28 + len(header) + len(binary),
                       len(header), b"JSON") + header +
           struct.pack("<I4s", len(binary), b"BIN\0") + binary)
    outputs = {"original": original_step if original_step is not None else data, "model.glb": glb,
               "assembly.json": json.dumps({"name": "STL", "triangles": len(faces)}).encode()}
    for i, axis in enumerate(((1, -1, 1), (-1, 1, 1), (0, 0, 1))):
        view = np.array(axis) / np.linalg.norm(axis)
        right = np.cross([0, 1, 0], view)
        right /= np.linalg.norm(right)
        xy = faces @ np.stack((right, np.cross(right, view)), axis=1)
        xy -= xy.min((0, 1))
        extent = xy.max((0, 1))
        xy = (xy - extent / 2) * (290 / max(extent.max(), 1e-9)) + 160
        image = Image.new("RGB", (320, 320), "white")
        draw = ImageDraw.Draw(image)
        # Neutral, directional lighting for the non-WebGL fallback. Orient each
        # normal toward the camera, including meshes with inconsistent winding.
        light = view * .6 + np.cross(right, view) * .68 - right * .42
        facing = np.where(normals @ view < 0, -1., 1.)
        shades = (108 + 112 * np.maximum(0, facing * (normals @ light))).astype(int)
        for j in np.argsort(faces.mean(1) @ view):
            grey = int(shades[j])
            draw.polygon(xy[j].ravel().tolist(), (grey-8, grey, grey+10))
        for ext, fmt in ([("jpg", "JPEG"), ("png", "PNG")] if not i else [("jpg", "JPEG")]):
            stream = io.BytesIO()
            image.save(stream, fmt)
            outputs[f"{i}.{ext}"] = stream.getvalue()
    return outputs


def mesh_preview(data: bytes, ext: str):
    """Create a bounded display mesh for text STL and polygonal OBJ."""
    if len(data) > 8 * MAX_BYTES:
        raise ValueError("Too large for text conversion")
    if ext == "stl" and len(data) >= 84 and len(data) == 84 + 50 * struct.unpack_from("<I", data, 80)[0]:
        return data
    points, faces = [], []
    for line in io.BytesIO(data):
        if len(line) > 65536:
            raise ValueError("Line too long")
        fields = line.partition(b"#")[0].split()
        if not fields:
            continue
        token = fields[0].lower()
        if (ext == "stl" and token == b"vertex") or (ext == "obj" and token == b"v"):
            if len(points) >= 240000 or len(fields) < 4:
                raise ValueError("Invalid vertex count")
            points.append(tuple(float(n) for n in fields[1:4]))
            if ext == "stl" and len(points) % 3 == 0:
                faces.append(points[-3:])
        elif ext == "obj" and token == b"f":
            indices = [int(t.split(b"/")[0]) for t in fields[1:]]
            if not all(i and -len(points) <= i <= len(points) for i in indices):
                raise ValueError("Invalid index")
            face = [points[i-1 if i>0 else i] for i in indices]
            for i in range(1, len(face)-1):
                faces.append([face[0],face[i],face[i+1]])
        if len(faces)>80000:
            raise ValueError("Too many triangles")
    return bytes(80) + struct.pack("<I",len(faces)) + b"".join(
        struct.pack("<12x9f2x",*a,*b,*c) for a,b,c in faces)
