"""Run from backend with python -m unittest discover -s tests -p test_project_progress.py.

For persistence tests set STELL_PROGRESS_TEST_URL to a fresh local PostgreSQL
database. The script creates the panel table once and never drops any data.
"""
import os
import secrets
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from unittest.mock import patch

from fastapi import HTTPException, Response
from pydantic import ValidationError

from sqlalchemy.engine import make_url
from sqlalchemy.orm import Session

from app.api.v1.routes.project_progress import Read, Write, progress, require_service, panel_engine


class GuardTests(unittest.TestCase):
    def test_service_only(self):
        value = secrets.token_hex(32)
        with patch.dict(os.environ, {"STELL_PROGRESS_SERVICE_TOKEN": ""}):
            with self.assertRaises(HTTPException) as error:
                require_service("Bearer ")
            self.assertEqual(error.exception.status_code, 403)
        with patch.dict(os.environ, {"STELL_PROGRESS_SERVICE_TOKEN": value}):
            require_service("Bearer " + value)
            with self.assertRaises(HTTPException):
                require_service("Bearer wrong")

    def test_no_default_database(self):
        panel_engine.cache_clear()
        with patch.dict(os.environ, {"STELL_PROGRESS_DATABASE_URL": ""}):
            with self.assertRaises(HTTPException) as error:
                panel_engine()
            self.assertEqual(error.exception.status_code, 503)

    def test_schema(self):
        for data in [{"owner": "a"}, {"owner": "a" * 64, "board": {}}]:
            with self.assertRaises(ValidationError):
                Read(read=True, **data)
        with self.assertRaises(ValidationError):
            Write(owner="b" * 64, revision="old", board={})


@unittest.skipUnless(os.getenv("STELL_PROGRESS_TEST_URL"), "Requires empty local PostgreSQL")
class StorageTests(unittest.TestCase):
    def test_concurrent_writes(self):
        url = make_url(os.environ["STELL_PROGRESS_TEST_URL"])
        self.assertEqual(url.host, "127.0.0.1")
        panel_engine.cache_clear()
        with patch.dict(os.environ, {"STELL_PROGRESS_DATABASE_URL": os.environ["STELL_PROGRESS_TEST_URL"]}):
            engine = panel_engine()
        self.addCleanup(panel_engine.cache_clear)
        self.addCleanup(engine.dispose)
        with engine.begin() as connection:
            sql = Path(__file__).resolve().parents[1] / "sql" / "project_progress.sql"
            connection.exec_driver_sql(sql.read_text(encoding="utf-8"))

        def call(data):
            with Session(engine) as db:
                try:
                    return progress(data, Response(), db)
                except HTTPException as error:
                    return error.status_code

        owner = "a" * 64
        read = Read(owner=owner, read=True)
        empty = {"board": None, "revision": ""}
        self.assertEqual(call(read), empty)
        revision = ""
        for step in range(2):
            writes = [Write(owner=owner, revision=revision, board={"aşama": step, "id": i})
                      for i in range(2)]
            with ThreadPoolExecutor(2) as pool:
                results = list(pool.map(call, writes))
            self.assertEqual(results.count(409), 1)
            saved = call(read)
            self.assertIn(saved, results)
            self.assertNotEqual(saved["revision"], revision)
            revision = saved["revision"]
        self.assertEqual(call(Read(owner="b" * 64, read=True)), empty)
