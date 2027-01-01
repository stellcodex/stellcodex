from pathlib import Path
import json,sys,hashlib
from OCP.STEPControl import STEPControl_Reader
from OCP.TopExp import TopExp_Explorer
from OCP.TopAbs import TopAbs_SOLID
from OCP.Bnd import Bnd_Box
from OCP.BRepBndLib import BRepBndLib
from OCP.BRepGProp import BRepGProp
from OCP.GProp import GProp_GProps
from OCP.IFSelect import IFSelect_RetDone
for n in (1000,5000,10000):
 p=Path(sys.argv[1])/f'StellWeb{n}.step'
 r=STEPControl_Reader()
 assert r.ReadFile(str(p))==IFSelect_RetDone and r.TransferRoots()
 e=TopExp_Explorer(r.OneShape(),TopAbs_SOLID)
 data=[]
 while e.More():
  s=e.Current();b=Bnd_Box();BRepBndLib.Add_s(s,b,False)
  x,y,z,u,v,w=[round(a,4) for pt in (b.CornerMin(),b.CornerMax()) for a in (pt.X(),pt.Y(),pt.Z())]
  g=GProp_GProps();BRepGProp.VolumeProperties_s(s,g)
  assert abs(g.Mass()-(u-x)*(v-y)*(w-z))<0.001
  data.append([int(x),int(y),int(z),int(u-x),int(v-y),int(w-z)])
  e.Next()
 assert len(data)==n and len(set(map(tuple,data)))==n
 dims=[max(a[i]+a[i+3] for a in data)-min(a[i] for a in data) for i in range(3)]
 assert dims==[598,438,30*(n//1000)-5]
 out=dict(parts=data,dims=dims,sha256=hashlib.sha256(p.read_bytes()).hexdigest())
 (Path(sys.argv[2])/f'{n}.json').write_text(json.dumps(out,separators=(',',':')))
 print(n,dims,flush=True)
