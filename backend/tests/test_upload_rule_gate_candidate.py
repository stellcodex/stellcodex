"""Isolated behavioral tests of extracted upload entry points (not ASGI integration)."""
import ast
import asyncio
import io
from pathlib import Path
from types import SimpleNamespace
import unittest
from unittest.mock import Mock

class HTTPException(Exception):
    def __init__(self, status_code, detail):
        self.status_code, self.detail = status_code, detail

class RuleConfigMissingError(Exception):
    pass

class UploadRuleGate(unittest.TestCase):
    def setUp(self):
        path = Path(__file__).resolve().parents[1]/'app/api/v1/routes/files.py'
        tree = ast.parse(path.read_text())
        names = {'_load_rule_context', 'initiate_upload', 'direct_upload'}
        funcs = [n for n in tree.body if isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef)) and n.name in names]
        for f in funcs:
            f.decorator_list = []
            f.returns = None
            for arg in f.args.args + f.args.kwonlyargs:
                arg.annotation = None
            f.args.defaults = [ast.Constant(value=None) for _ in f.args.defaults]
        self.loader = Mock(side_effect=RuleConfigMissingError('missing rules'))
        self.tenant = Mock(side_effect=AssertionError('tenant mutation before rule check'))
        self.db = Mock()
        self.env = globals() | dict(load_hybrid_v1_config=self.loader, ensure_owner_tenant_id=self.tenant, _feature_on=Mock(), _check_upload_rate=Mock(), _validate_upload=Mock(), infer_mime_from_bytes=Mock(return_value='application/octet-stream'))
        exec(compile(ast.fix_missing_locations(ast.Module(body=funcs,type_ignores=[])),str(path),'exec'),self.env)
        self.principal = SimpleNamespace(owner_sub='test-user',user_id='test-user')

    def test_initiate_missing_rules_is_503_before_mutation(self):
        d=SimpleNamespace(filename='sample.step',size_bytes=8,content_type='application/octet-stream')
        with self.assertRaises(HTTPException) as e:
            self.env['initiate_upload'](d,self.db,self.principal)
        self.assertEqual(e.exception.status_code,503)
        self.loader.assert_called_once_with(self.db,project_id='default')
        self.tenant.assert_not_called()
        self.assertEqual(self.db.mock_calls,[])

    def test_direct_missing_rules_is_503_before_mutation(self):
        u=SimpleNamespace(filename='sample.step',file=io.BytesIO(b'STEPtest'),content_type='application/octet-stream')
        with self.assertRaises(HTTPException) as e:
            asyncio.run(self.env['direct_upload'](u,'test-project',None,self.db,self.principal))
        self.assertEqual(e.exception.status_code,503)
        self.loader.assert_called_once_with(self.db, project_id='test-project')
        self.tenant.assert_not_called()
        self.assertEqual(self.db.mock_calls,[])

if __name__ == '__main__': unittest.main()
