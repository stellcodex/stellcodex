"""Dependency-free regression for the real complete_upload function.

This checks order and in-memory mutation only, not a live ASGI or DB session.
"""
import ast
import copy
from pathlib import Path
from types import SimpleNamespace
import unittest
from unittest.mock import Mock


class HTTPException(Exception):
    def __init__(self, status_code, detail):
        self.status_code = status_code
        self.detail = detail


class RuleConfigMissingError(Exception):
    pass


class RetryRuleGate(unittest.TestCase):
    def setUp(self):
        path = Path(__file__).resolve().parents[1] / "app/api/v1/routes/files.py"
        tree = ast.parse(path.read_text(encoding="utf-8"))
        names = {"_load_rule_context", "_cad_conversion_failed",
                 "_check_uploaded_object", "complete_upload"}
        funcs = [n for n in tree.body if isinstance(n, ast.FunctionDef) and n.name in names]
        self.assertEqual({f.name for f in funcs}, names)
        for f in funcs:
            f.decorator_list = []
            f.returns = None
            for arg in f.args.args + f.args.kwonlyargs:
                arg.annotation = None
            f.args.defaults = [ast.Constant(value=None) for _ in f.args.defaults]
        self.db = Mock()
        self.principal = SimpleNamespace(owner_sub="owner", user_id="owner")
        self.row = SimpleNamespace(
            file_id="file-1", bucket="uploads", object_key="original.step",
            original_filename="original.step", size_bytes=8,
            content_type="application/octet-stream",
            status="failed", gltf_key="previous.glb", thumbnail_key="previous.png",
            folder_key="old-folder",
            meta={"project_id": "project-1", "stage": "cad_conversion_failed"},
        )
        self.loader = Mock(side_effect=RuleConfigMissingError("rules unavailable"))
        self.storage = Mock()
        self.storage.head_object.return_value = {
            "ContentLength": 8, "ContentType": "application/octet-stream",
        }
        self.env = dict(
            HTTPException=HTTPException,
            RuleConfigMissingError=RuleConfigMissingError,
            log=Mock(),
            load_hybrid_v1_config=self.loader,
            CAD_CONVERSION_FAILED="cad_conversion_failed",
            is_source_mislabeled=Mock(return_value=True),
            _feature_on=Mock(),
            _normalize_file_id=lambda value: value,
            _get_file_by_identifier=Mock(return_value=self.row),
            _assert_file_access=Mock(),
            _derive_kind_mode=Mock(return_value=("3d", "part")),
            s3_client=Mock(return_value=self.storage),
            _start_upload_processing=Mock(side_effect=AssertionError("processing started before rules")),
            sync_current_file_version=Mock(side_effect=AssertionError("version changed before rules")),
        )
        exec(compile(ast.fix_missing_locations(ast.Module(body=funcs, type_ignores=[])),
                     str(path), "exec"), self.env)

    def assert_retry_rejected_without_mutation(self):
        old = copy.deepcopy(vars(self.row))
        with self.assertRaises(HTTPException) as failure:
            self.env["complete_upload"]("file-1", None, self.db, self.principal)
        self.assertEqual(failure.exception.status_code, 503)
        self.loader.assert_called_once_with(self.db, project_id="project-1")
        self.storage.head_object.assert_called_once_with(Bucket="uploads", Key="original.step")
        self.storage.upload_fileobj.assert_not_called()
        self.env["_start_upload_processing"].assert_not_called()
        self.env["sync_current_file_version"].assert_not_called()
        self.assertEqual(self.db.mock_calls, [])
        self.assertEqual(vars(self.row), old)

    def test_failed_conversion_retains_existing_references_on_503(self):
        self.assert_retry_rejected_without_mutation()

    def test_mislabeled_ready_conversion_retains_references_on_503(self):
        self.row.status = "ready"
        self.assert_retry_rejected_without_mutation()

    def test_valid_rules_allow_retry_and_clear_invalid_references(self):
        self.loader.side_effect = None
        self.loader.return_value = ({}, "approved-version")
        self.env.update(
            _base_file_meta=Mock(return_value={"decision_json": {"rule_version": "approved-version"}}),
            _now=lambda: "test-time",
            _serialize_file_out=lambda row: row,
        )
        self.env["sync_current_file_version"].side_effect = None
        self.env["_start_upload_processing"].side_effect = None
        result = self.env["complete_upload"]("file-1", None, self.db, self.principal)
        self.assertIs(result, self.row)
        self.assertEqual(result.status, "queued")
        self.assertEqual(result.object_key, "original.step")
        self.assertIsNone(result.gltf_key)
        self.assertIsNone(result.thumbnail_key)
        self.assertEqual(result.decision_json["rule_version"], "approved-version")
        self.env["_start_upload_processing"].assert_called_once_with(self.db, self.row, self.principal)


if __name__ == "__main__":
    unittest.main()
