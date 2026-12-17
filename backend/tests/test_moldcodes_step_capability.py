"""Isolated API and worker regression; no DB, Redis, storage, or real credentials."""
import ast
from pathlib import Path
import unittest
from typing import Any

from fastapi import APIRouter, Depends, FastAPI, HTTPException, status
from fastapi.testclient import TestClient
from pydantic import BaseModel, Field

ROOT = Path(__file__).resolve().parents[1] / "app"


def load_nodes(path, names, scope):
    tree = ast.parse((ROOT / path).read_text(encoding="utf-8"))
    selected = [
        node for node in tree.body
        if isinstance(node, (ast.FunctionDef, ast.ClassDef)) and node.name in names
    ]
    assert {node.name for node in selected} == set(names)
    exec(compile(ast.Module(body=selected, type_ignores=[]), path, "exec"), scope)
    return scope


def must_not_run(*args, **kwargs):
    raise AssertionError("Unavailable STEP export attempted to mutate state")


class MoldcodesCapabilityTest(unittest.TestCase):
    def setUp(self):
        def principal():
            raise HTTPException(status_code=401, detail="Sign in required")

        self.principal = principal
        api = FastAPI()
        router = APIRouter()
        load_nodes(
            "api/v1/routes/platform_contract.py",
            {"MoldcodesExportIn", "JobEnqueueOut", "job_moldcodes_export"},
            dict(
                Any=Any, BaseModel=BaseModel, Field=Field, router=router,
                HTTPException=HTTPException, status=status, Depends=Depends,
                Principal=object, get_current_principal=principal,
                enqueue_moldcodes_export=must_not_run,
            ),
        )
        api.include_router(router)
        self.api = api
        self.client = TestClient(api)
        self.url = "/jobs/moldcodes_export"
        self.payload = {"project_id": "test", "category": "plates", "family": "standard", "params": {}}

    def signed_in(self):
        self.api.dependency_overrides[self.principal] = object

    def test_keeps_auth_required(self):
        self.assertEqual(self.client.post(self.url, json=self.payload).status_code, 401)

    def test_preserves_validation(self):
        self.signed_in()
        self.assertEqual(self.client.post(self.url, json={"params": []}).status_code, 422)

    def test_signed_in_gets_stable_501_without_job(self):
        self.signed_in()
        response = self.client.post(self.url, json=self.payload)
        self.assertEqual(response.status_code, 501, response.text)
        self.assertEqual(response.json()["detail"]["code"], "MOLDCODES_STEP_UNAVAILABLE")
        self.assertNotIn("job_id", response.json())

    def test_old_job_and_direct_enqueue_refuse_before_side_effects(self):
        scope = load_nodes(
            "workers/tasks.py", {"moldcodes_export_job", "enqueue_moldcodes_export"},
            dict(SessionLocal=must_not_run, get_queue=must_not_run, get_s3_client=must_not_run),
        )
        for name in ("moldcodes_export_job", "enqueue_moldcodes_export"):
            with self.subTest(name=name), self.assertRaisesRegex(NotImplementedError, "^MOLDCODES_STEP_UNAVAILABLE$"):
                scope[name]("sample", None, None, False, "test", "plates", "standard", {})


if __name__ == "__main__":
    unittest.main()
