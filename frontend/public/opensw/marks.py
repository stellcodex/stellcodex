# SPDX-License-Identifier: AGPL-3.0-only
# StellCodex, 2026-12-21: read stored centre marks, never infer marks on all holes.
import math
import re
from struct import unpack_from


def marks(data, sheets):
    token = b"moDisplayCmarkNode_c"
    first = data.find(token)
    if first < 0:
        return 0, 1
    start = first + len(token)
    nodes = [start]
    # MFC emits the class name once, then class references after the node header.
    prefix = b"\x06\0\x03\0\x01\0"
    ref = None
    for match in re.finditer(prefix, data, flags=0):
        pos = match.end() + 2
        if pos <= start or pos + 54 > len(data):
            continue
        tag = data[pos-2:pos]
        if not tag[1] & 128 or data[pos+42:pos+54] != b'\0'*4 + b'\xff'*4 + b'\0'*4:
            continue
        if ref is None:
            ref = tag
        if tag == ref:
            nodes.append(pos)
    count = 0
    for pos in nodes:
        if pos+54 > len(data):
            continue
        x,y,z,r = unpack_from('<4d',data,pos+2)
        if not (0 < r < 10 and all(math.isfinite(t) for t in (x,y,z))):
            continue
        # Match the annotation's model and sheet pick points to one projection.
        # Identical hole patterns may be placed on several different sheets.
        match = data.rfind(b'\xff\xfe\xff',max(0,pos-2200),pos)
        hits = []
        while match >= max(0,pos-2200):
            end = match+4+2*data[match+3]
            if end+76 < pos and data[end+16:end+20] == b'\xff\xfe\xff\0':
                *point,px,py,_ = unpack_from('<6d',data,end+28)
                for sheet in sheets:
                    for view in sheet.vues:
                        if not view.rotation or not view.echelle:
                            continue
                        pick = (px*1000,py*1000)
                        if not math.dist(view.projeter(point),pick)<0.02:
                            continue
                        center = tuple(1000*(a+b*view.echelle) for a,b in zip(view.position,(x,y)))
                        radius = abs(view.echelle)*1000*r
                        if not abs(math.dist(center,pick)-radius)<0.03:
                            continue
                        if any(len(a.points)>=6 and all(abs(math.dist(center,p)-radius)<0.03
                                for p in a.points) for a in view.aretes):
                            hits.append((sheet,*center,radius))
                if hits:
                    break
            match=data.rfind(b'\xff\xfe\xff',max(0,pos-2200),match)
        if len(hits)==1:
            sheet,cx,cy,radius=hits[0]
            sheet.centers.append((cx,cy,radius))
            count+=1
    return count,len(nodes)-count


def paths(sheet):
    for x,y,r in sheet.centers:
        arm=r+min(2.5,r*.35)
        gap=min(.9,r*.12)
        mid=min(2.5,r*.42)
        yield (f'<g class="center-mark" transform="translate({x:.5f} {sheet.hauteur-y:.5f})" '
               'stroke="#151515" stroke-width="0.22" fill="none">')
        for angle in (0,90):
            yield (f'<path transform="rotate({angle})" d="M{-arm} 0H{-mid-gap} '
                   f'M{-mid} 0H{mid} M{mid+gap} 0H{arm}"/>')
        yield '</g>'
