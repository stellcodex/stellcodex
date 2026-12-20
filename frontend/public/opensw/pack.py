# SPDX-License-Identifier: AGPL-3.0-only
"""Repack extracted sources with Python 3: python pack.py.
Serve this directory at /opensw/ and the npm pyodide@0.29.5 distribution
at /readers/python/. Start a classic Worker('/opensw/worker.js'), send
{extension:'SLDPRT', 'SLDASM' or 'SLDDRW', bytes:ArrayBuffer}. The response bytes
are STEP, GLB or JSON (sheet names and SVG) respectively. Use one fresh worker per input, then terminate.
"""
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED
with ZipFile('source.zip','w',ZIP_DEFLATED) as z:
    for folder in ['sldprt','olefile']:
        for f in sorted(Path(folder).rglob('*')):
            if f.is_file() and '__pycache__' not in f.parts:
                z.write(f)
    for f in ['LICENSE','NOTICE','MPL.txt','rights.html','worker.js','convert.py','pack.py','tests84.py','pyproject.toml','README.md']:
        z.write(f)
