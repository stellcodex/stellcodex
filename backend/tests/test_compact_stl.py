import json
import struct
import pytest
from app.services.compact_stl import convert
from app.services.scan import EICAR_SIGNATURE, scan_bytes


def triangle(x):
    return bytes(80) + struct.pack("<I12fH", 1, 0,0,1, 0,0,0, x,0,0, 0,1,0, 0)


def test_stl_geometry():
    source = triangle(25)
    objects = convert(source)
    assert objects["original"] == source
    glb = objects["model.glb"]
    assert glb[:4] == b"glTF" and len(glb) == struct.unpack_from("<I", glb, 8)[0]
    size = struct.unpack_from("<I", glb, 12)[0]
    assert json.loads(glb[20:20+size])["accessors"][0]["max"] == [25,1,0]
    assert all(objects[f"{i}.jpg"].startswith(b"\xff\xd8") for i in range(3))
    assert scan_bytes(EICAR_SIGNATURE) == "infected"


@pytest.mark.parametrize("data", [b"", triangle(0), triangle(float("nan")), triangle(2)[:-1]])
def test_reject_invalid_geometry(data):
    with pytest.raises(ValueError):
        convert(data)


def test_step_preserves_source_and_checks_preview():
    step = b"ISO-10303-21;\nHEADER;ENDSEC;DATA;ENDSEC;\nEND-ISO-10303-21;"
    objects = convert(triangle(25), original_step=step)
    assert objects["original"] == step
    assert objects["model.glb"].startswith(b"glTF")
    with pytest.raises(ValueError):
        convert(triangle(25), original_step=b"not STEP")
    with pytest.raises(ValueError):
        convert(b"invalid", original_step=step)
