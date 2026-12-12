from __future__ import annotations

import asyncio
import io
from unittest.mock import MagicMock, patch

import pytest
from fastapi import HTTPException
from starlette.datastructures import Headers, UploadFile

from app.api.v1.routes import files
from app.core.ids import format_scx_file_id
from app.models.file import UploadFile as UploadFileModel
from app.security.deps import Principal

FILE_ID = format_scx_file_id("00000000-0000-0000-0000-000000000111")
OWNER_ID = "00000000-0000-0000-0000-000000000222"
PRINCIPAL = Principal(typ="user", user_id=OWNER_ID, role="member")
STEP_BYTES = b"ISO-10303-21;\nHEADER;\nENDSEC;\nEND-ISO-10303-21;\n"


@pytest.fixture
def runtime():
    db = MagicMock()
    db.refresh.side_effect = lambda row: setattr(row, "file_id", FILE_ID)
    storage = MagicMock()
    storage.head_object.return_value = {
        "ContentLength": len(STEP_BYTES),
        "ContentType": "application/octet-stream",
    }
    with (
        patch.object(files, "s3_client", return_value=storage),
        patch.object(files, "_load_rule_context", return_value=({}, "test")),
        patch.object(files, "decide_with_stell_ai", return_value={}),
        patch.object(files, "ensure_owner_tenant_id", return_value=1),
        patch.object(files, "_check_upload_rate"),
        patch.object(files, "sync_current_file_version") as sync_version,
        patch.object(files, "log_event"),
        patch.object(files, "sync_orchestrator_file"),
        patch("app.workers.tasks.enqueue_convert_file") as enqueue,
    ):
        yield db, storage, enqueue, sync_version


def intake_file() -> UploadFile:
    return UploadFile(
        filename="intake.step",
        file=io.BytesIO(STEP_BYTES),
        headers=Headers({"content-type": "application/octet-stream"}),
    )


def test_direct_queue_error_persists_failure_and_retry_uses_same_file(runtime):
    db, storage, enqueue, sync_version = runtime
    enqueue.side_effect = ConnectionError("private backend details")
    with pytest.raises(HTTPException) as failure:
        asyncio.run(files.direct_upload(intake_file(), None, None, db, PRINCIPAL))

    assert failure.value.status_code == 503
    assert failure.value.detail["file_id"] == FILE_ID
    assert failure.value.detail["code"] == "processing_unavailable"
    assert "private backend details" not in str(failure.value.detail)
    row = db.add.call_args_list[0].args[0]
    assert row.status == "failed"
    assert row.meta["stage"] == "processing_unavailable"
    assert sync_version.call_args.args[1] is row
    assert files._serialize_file_out(row).error == failure.value.detail["message"]
    assert db.commit.call_count >= 3
    storage.upload_fileobj.assert_called_once()

    enqueue.side_effect = None
    enqueue.return_value = "job-1"
    with patch.object(files, "_get_file_by_identifier", return_value=row):
        confirmed = files.complete_upload(FILE_ID, files.CompleteIn(), db, PRINCIPAL)
        repeated = files.complete_upload(FILE_ID, files.CompleteIn(), db, PRINCIPAL)

    assert confirmed.file_id == repeated.file_id == FILE_ID
    assert confirmed.status == repeated.status == "queued"
    assert confirmed.error is None
    assert row.meta["job_id"] == "job-1"
    assert enqueue.call_count == 2
    storage.head_object.assert_called_once()
    storage.upload_fileobj.assert_called_once()


def test_empty_job_acknowledgement_is_not_success(runtime):
    db, _, enqueue, _ = runtime
    enqueue.return_value = " "
    with pytest.raises(HTTPException) as failure:
        asyncio.run(files.direct_upload(intake_file(), None, None, db, PRINCIPAL))

    assert failure.value.status_code == 503
    assert db.add.call_args_list[0].args[0].status == "failed"


def test_acknowledged_worker_state_is_not_overwritten(runtime):
    db, _, enqueue, _ = runtime
    row = UploadFileModel(file_id=FILE_ID, status="queued", meta={})

    def enqueue_race(_file_id):
        row.status = "running"
        row.meta = {"job_id": "job-1", "stage": "pipeline"}
        return "job-1"

    enqueue.side_effect = enqueue_race
    assert files._start_upload_processing(db, row, PRINCIPAL) == "job-1"
    assert row.status == "running"
    assert row.meta == {"job_id": "job-1", "stage": "pipeline"}
    db.commit.assert_not_called()


def test_new_version_failure_keeps_saved_version_and_reports_unavailable(runtime):
    db, storage, enqueue, sync_version = runtime
    row = UploadFileModel(
        file_id=FILE_ID,
        owner_user_id=OWNER_ID,
        owner_sub=OWNER_ID,
        status="ready",
        meta={},
        bucket="uploads",
        object_key="prior-object",
    )
    enqueue.side_effect = TimeoutError("worker unavailable")
    with (
        patch.object(files, "_get_file_by_identifier", return_value=row),
        patch.object(files, "create_new_file_version") as create_version,
        pytest.raises(HTTPException) as failure,
    ):
        asyncio.run(files.upload_new_version(FILE_ID, intake_file(), None, None, db, PRINCIPAL))

    assert failure.value.status_code == 503
    assert failure.value.detail["file_id"] == FILE_ID
    assert row.status == "failed"
    assert row.meta["stage"] == "processing_unavailable"
    assert sync_version.call_args.args[1] is row
    assert row.object_key != "prior-object"
    create_version.assert_called_once()
    storage.upload_fileobj.assert_called_once()


def test_old_job_id_is_not_a_new_acknowledgement(runtime):
    db, _, enqueue, _ = runtime
    row = UploadFileModel(file_id=FILE_ID, status="queued", meta={"job_id": "old-job"})
    enqueue.side_effect = ConnectionError("queue offline")

    with pytest.raises(HTTPException) as failure:
        files._start_upload_processing(db, row, PRINCIPAL)

    assert failure.value.status_code == 503
    assert row.status == "failed"
    assert "job_id" not in row.meta
