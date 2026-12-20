# SPDX-License-Identifier: AGPL-3.0-only
# StellCodex 2026-12-21: standalone OpenSW STEP/GLB export adapter.
from pathlib import Path
from array import array
import json
import struct


def part():
    from sldprt.load import load_model
    from sldprt.step import write_step

    report = write_step(load_model(Path('input.SLDPRT')), Path('output.step'), name='Part')
    if not report.faces:
        raise ValueError('No geometry')
    return report.skipped_bodies


def assembly():
    from sldprt.assembly import read_assembly

    model = read_assembly('input.SLDASM')
    nodes, meshes, accessors, views = [], [], [], []
    data = bytearray()
    missing = 0

    def store(values, vector=False):
        index = len(accessors)
        views.append(dict(buffer=0, byteOffset=len(data), byteLength=len(values)*4))
        data.extend(values.tobytes())
        entry = dict(bufferView=index, componentType=5126 if vector else 5125,
                     count=len(values)//(3 if vector else 1), type='VEC3' if vector else 'SCALAR')
        if vector:
            entry.update(min=[min(values[i::3]) for i in range(3)],
                         max=[max(values[i::3]) for i in range(3)])
        accessors.append(entry)
        return index

    for component in model.composants:
        if component.cache or component.supprime:
            continue
        points = {}
        indices = array('I')
        for face in component.faces:
            for triangle in face:
                for point in triangle:
                    indices.append(points.setdefault(point, len(points)))
        if not indices:
            missing += 1
            continue
        positions = array('f')
        for point in points:
            positions.extend(component.placer(point))
        if len(data) + 4*(len(positions)+len(indices)) > 96*1024**2:
            raise ValueError('Model too large')
        primitive = dict(attributes=dict(POSITION=store(positions, True)), indices=store(indices))
        nodes.append(dict(name=component.nom, mesh=len(meshes)))
        meshes.append(dict(primitives=[primitive]))
    if not nodes:
        raise ValueError('No display mesh')
    doc = dict(asset=dict(version='2.0'), scene=0, scenes=[dict(nodes=list(range(len(nodes))))],
               nodes=nodes, meshes=meshes, accessors=accessors, bufferViews=views,
               buffers=[dict(byteLength=len(data))])
    text = json.dumps(doc, allow_nan=False).encode()
    text += b' ' * (-len(text) % 4)
    with open('output.glb','wb') as out:
        out.write(struct.pack('<4sIII4s', b'glTF',2,28+len(text)+len(data),len(text),b'JSON'))
        out.write(text)
        out.write(struct.pack('<I4s',len(data),b'BIN\0'))
        out.write(data)
    return missing


def drawing():
    """StellCodex 2026-12-21: export each stored drawing sheet as SVG."""
    from sldprt.drawing import read_drawing, to_svg

    doc = read_drawing('input.SLDDRW')
    if not doc.feuilles:
        raise ValueError('No sheets')
    with open('output.json', 'wb') as out:
        out.write(b'[')
        for i, sheet in enumerate(doc.feuilles):
            if i:
                out.write(b',')
            item = dict(name=sheet.nom, active=sheet.active, svg=to_svg(sheet))
            out.write(json.dumps(item, ensure_ascii=False).encode())
            if out.tell() > 64 * 1024**2:
                raise ValueError('Drawing too large')
        out.write(b']')
    return int(bool(doc.non_lus))
