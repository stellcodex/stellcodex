"""Isolated behavioral tests of extracted upload entry points (not ASGI integration)."""
import ast
import asyncio
import copy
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
        names = {'_load_rule_context', 'initiate_upload', 'direct_upload',
                 'complete_upload', 'upload_new_version', '_check_uploaded_object'}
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
        self.row = SimpleNamespace(
            file_id='test-file', owner_sub='test-user', bucket='test-bucket',
            object_key='existing-step', original_filename='sample.step',
            size_bytes=8, content_type='application/octet-stream',
            status='failed', gltf_key='old.glb', thumbnail_key='old.png',
            meta={'project_id': 'test-project', 'rule_version': 'prior-version'},
        )
        self.storage = Mock()
        self.storage.head_object.return_value = {
            'ContentLength': 8, 'ContentType': 'application/octet-stream'
        }
        self.storage.upload_fileobj.side_effect = AssertionError('storage mutation before rule check')
        self.env.update(
            log=Mock(),
            _normalize_file_id=lambda value: value,
            _get_file_by_identifier=Mock(return_value=self.row),
            _assert_file_access=Mock(),
            _derive_kind_mode=Mock(return_value=('3d', 'part')),
            s3_client=Mock(return_value=self.storage),
            _safe_object_key=Mock(side_effect=AssertionError('new storage key before rule check')),
            sync_current_file_version=Mock(side_effect=AssertionError('version mutation before rule check')),
            create_new_file_version=Mock(side_effect=AssertionError('version creation before rule check')),
        )

    def test_initiate_missing_rules_is_503_before_mutation(self):
        d=SimpleNamespace(filename='sample.step',size_bytes=8,content_type='application/octet-stream')
        with self.assertRaises(HTTPException) as e:
            self.env['initiate_upload'](d,self.db,self.principal)
        self.assertEqual(e.exception.status_code,503)
        self.loader.assert_called_once_with(self.db,project_id='default')
        self.tenant.assert_not_called()
        self.assertEqual(self.db.mock_calls,[])

    def test_complete_missing_rules_leaves_existing_file_unchanged(self):
        before = copy.deepcopy(vars(self.row))
        with self.assertRaises(HTTPException) as e:
            self.env['complete_upload']('test-file', None, self.db, self.principal)
        self.assertEqual(e.exception.status_code, 503)
        self.loader.assert_called_once_with(self.db, project_id='test-project')
        self.env['_assert_file_access'].assert_called_once_with(self.row, self.principal)
        self.storage.head_object.assert_called_once_with(Bucket='test-bucket', Key='existing-step')
        self.storage.upload_fileobj.assert_not_called()
        self.env['sync_current_file_version'].assert_not_called()
        self.assertEqual(vars(self.row), before)
        self.assertEqual(self.db.mock_calls, [])

    def test_new_version_missing_rules_preserves_existing_version(self):
        before = copy.deepcopy(vars(self.row))
        u = SimpleNamespace(filename='sample.step', file=io.BytesIO(b'STEPtest'),
                            content_type='application/octet-stream')
        with self.assertRaises(HTTPException) as e:
            asyncio.run(self.env['upload_new_version']('test-file', u, None, None, self.db, self.principal))
        self.assertEqual(e.exception.status_code, 503)
        self.loader.assert_called_once_with(self.db, project_id='test-project')
        self.env['_assert_file_access'].assert_called_once_with(self.row, self.principal)
        self.env['s3_client'].assert_not_called()
        self.env['_safe_object_key'].assert_not_called()
        self.env['sync_current_file_version'].assert_not_called()
        self.env['create_new_file_version'].assert_not_called()
        self.assertEqual(vars(self.row), before)
        self.assertEqual(self.db.mock_calls, [])

    def test_complete_denied_before_rule_or_storage_lookup(self):
        before = copy.deepcopy(vars(self.row))
        self.env['_assert_file_access'].side_effect = HTTPException(403, 'denied')
        with self.assertRaises(HTTPException) as e:
            self.env['complete_upload']('test-file', None, self.db, self.principal)
        self.assertEqual(e.exception.status_code, 403)
        self.loader.assert_not_called()
        self.env['s3_client'].assert_not_called()
        self.assertEqual(vars(self.row), before)
        self.assertEqual(self.db.mock_calls, [])

    def test_direct_missing_rules_is_503_before_mutation(self):
        u=SimpleNamespace(filename='sample.step',file=io.BytesIO(b'STEPtest'),content_type='application/octet-stream')
        with self.assertRaises(HTTPException) as e:
            asyncio.run(self.env['direct_upload'](u,'test-project',None,self.db,self.principal))
        self.assertEqual(e.exception.status_code,503)
        self.loader.assert_called_once_with(self.db, project_id='test-project')
        self.tenant.assert_not_called()
        self.assertEqual(self.db.mock_calls,[])

if __name__ == '__main__': unittest.main()
