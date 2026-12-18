"""Behavioral regression for the real worker functions extracted without app imports."""
import ast
import json
import os
from pathlib import Path
import struct
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import Mock

from app.core.viewer_assets import CAD_CONVERSION_MESSAGE, has_glb_geometry
from tests.test_cad_viewer_assets import mesh_glb

SOURCE=Path(__file__).resolve().parents[1]/'app/workers/tasks.py'
def glb():
    return mesh_glb()

def funcs():
    tree=ast.parse(SOURCE.read_text())
    ns=globals() | dict(UploadFile=object,_tool_exists=Mock(return_value=True),settings=SimpleNamespace(conversion_timeout_seconds=5),
        _ext=lambda f: Path(f).suffix[1:],STEP_EXTS={"step","stp"},
        _estimate_step_part_count=Mock(return_value=1),_geometry_meta=Mock(return_value={"part_count":1}),
        _assembly_meta=Mock(return_value={}),_upload_file=Mock(),_upload_bytes=Mock(),
        _generate_preview_jpgs=Mock(return_value=["a","b","c"]),_generate_thumbnail_png=Mock(return_value="thumb"))
    chosen=[n for n in tree.body if (isinstance(n,ast.FunctionDef) and n.name in {"_valid_converted_glb","_convert_with_assimp","_convert_with_occt","_pipeline_3d"}) or (isinstance(n,ast.ClassDef) and n.name == "CadConversionFailed")]
    exec(compile(ast.Module(body=chosen,type_ignores=[]),str(SOURCE),'exec'),ns)
    return ns

class GuardTests(unittest.TestCase):
    def setUp(self):
        self.ns=funcs()
        self.tmp=tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.path=Path(self.tmp.name)/"input.step"
        self.path.write_bytes(b"STEP original")
        self.output=self.path.parent/"model.glb"
        self.f=SimpleNamespace(original_filename="input.step",file_id="TEST",bucket="test",object_key="source.step")
    def run_pipeline(self): return self.ns["_pipeline_3d"](self.f,self.path,"brep",object())
    def test_both_converters_fail_no_ready_or_output(self):
        def failed(*args,**kwargs): raise RuntimeError("tool failed")
        self.ns["_run"]=failed
        with self.assertRaisesRegex(self.ns["CadConversionFailed"],"no viewable model was produced"):
            self.run_pipeline()
        self.ns["_upload_file"].assert_not_called()
        self.ns["_upload_bytes"].assert_not_called()
    def test_invalid_occt_output_attempts_assimp_then_uses_real_glb(self):
        calls=[]
        def convert(cmd,timeout):
            calls.append(cmd[0])
            self.output.write_bytes(b"not a glb" if cmd[0]=="occt-convert" else glb())
        self.ns["_run"]=convert
        result=self.run_pipeline()
        self.assertEqual(calls,["occt-convert","assimp"])
        self.assertEqual(result["gltf_key"],"converted/TEST/model.glb")
        self.ns["_upload_file"].assert_called_once()
    def test_stale_glb_cannot_be_used_after_command_without_output(self):
        self.output.write_bytes(glb())
        self.ns["_run"]=Mock()
        with self.assertRaisesRegex(self.ns["CadConversionFailed"],"no viewable model was produced"):
            self.run_pipeline()
        self.assertFalse(self.output.exists())
    def test_valid_occt_output_does_not_attempt_assimp(self):
        calls=[]
        def convert(cmd,timeout):
            calls.append(cmd[0]);self.output.write_bytes(glb())
        self.ns["_run"]=convert
        result=self.run_pipeline()
        self.assertEqual(calls,["occt-convert"])
        self.assertEqual(result["gltf_key"],"converted/TEST/model.glb")
    def test_visual_only_source_glb_unchanged(self):
        self.f.original_filename="input.glb"
        self.f.object_key="source.glb"
        self.ns["_run"]=Mock()
        result=self.ns["_pipeline_3d"](self.f,self.path,"visual_only",object())
        self.assertEqual(result["gltf_key"],"source.glb")
        self.ns["_run"].assert_not_called()
if __name__=="__main__": unittest.main()
