"""Convert a bounded STEP stream in a disposable process."""
import gzip
import sys
from pathlib import Path
from OCP.STEPControl import STEPControl_Reader
from OCP.BRepMesh import BRepMesh_IncrementalMesh
from OCP.StlAPI import StlAPI_Writer
from OCP.IFSelect import IFSelect_RetDone

source = gzip.GzipFile(fileobj=sys.stdin.buffer) if sys.argv[1]=="gzip" else sys.stdin.buffer
data = source.read(134217729)
if len(data)>134217728 or not data.lstrip().startswith(b"ISO-10303-21;"):
    raise ValueError("Invalid STEP")
path = Path(sys.argv[2])
path.write_bytes(data)
reader = STEPControl_Reader()
if reader.ReadFile(str(path))!=IFSelect_RetDone or not reader.TransferRoots():
    raise ValueError("No STEP roots")
shape = reader.OneShape()
mesh = BRepMesh_IncrementalMesh(shape,0.22,False,0.48,True)
writer = StlAPI_Writer()
writer.ASCIIMode = False
if not writer.Write(shape,sys.argv[3]):
    raise ValueError("No geometry")
