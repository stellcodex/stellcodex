#include <TopoDS_Shape.hxx>
#include <BRepPrimAPI_MakeBox.hxx>
#include <BRepPrimAPI_MakeCylinder.hxx>
#include <BRepAlgoAPI_Cut.hxx>
#include <BRepGProp.hxx>
#include <GProp_GProps.hxx>
#include <STEPControl_Writer.hxx>
#include <STEPControl_Reader.hxx>
#include <IFSelect_ReturnStatus.hxx>
#include <gp_Ax2.hxx>
#include <gp_Pnt.hxx>
#include <gp_Dir.hxx>
#include <iostream>
#include <iomanip>
#include <string>
int main(int argc, char** argv) {
 if (argc != 3) return 2;
 TopoDS_Shape s;
 if (std::string(argv[1]) == "create") {
  s=BRepAlgoAPI_Cut(BRepPrimAPI_MakeBox(10.,6.,4.).Shape(),BRepPrimAPI_MakeCylinder(gp_Ax2(gp_Pnt(5.,3.,-1.),gp_Dir(0,0,1)),1.,6.).Shape()).Shape();
  STEPControl_Writer w; if(w.Transfer(s,STEPControl_AsIs)!=IFSelect_RetDone || w.Write(argv[2])!=IFSelect_RetDone) return 3;
 } else { STEPControl_Reader r; if(r.ReadFile(argv[2])!=IFSelect_RetDone || r.TransferRoots()<1) return 4; s=r.OneShape(); }
 GProp_GProps p; BRepGProp::VolumeProperties(s,p); std::cout << "G003_VOLUME " << std::setprecision(15) << p.Mass() << '\n';
}
