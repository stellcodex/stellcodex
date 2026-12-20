# SPDX-License-Identifier: AGPL-3.0-only
"""Run with python tests84.py path/to/iboosterplatesv2.SLDDRW.
Fixture from https://github.com/ThatguyCplus/Hindsight/tree/HEAD/Brakes/AdaptorCAD
"""
import sys
from pathlib import Path
from xml.etree import ElementTree
from sldprt.drawing import read_drawing, to_svg
from sldprt.marks import marks

doc = read_drawing(Path(sys.argv[1]))
assert [s.nom for s in doc.feuilles] == ['Datuming Strat', 'Hole Locations', 'Dimensions']
assert not doc.non_lus, doc.non_lus
symbols = set()
for sheet in doc.feuilles:
    svg = ElementTree.fromstring(to_svg(sheet))
    assert len(svg.findall('.//*[@class="center-mark"]')) == 6
    assert len(set(sheet.centers)) == 6
    for item in svg.findall('.//*[@data-symbol]'):
        symbols.add(item.attrib['data-symbol'])
assert {'GTOL-POSI','GTOL-FLAT','CL-M','MOD-DIAM','MOD-PM'} <= symbols
assert marks(b'moDisplayCmarkNode_c', doc.feuilles) == (0,1)
