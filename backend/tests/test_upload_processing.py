from __future__ import annotations

import inspect
import io
from datetime import datetime, timezone
from unittest.mock import MagicMock, patch

import pytest
from botocore.exceptions import ConnectionClosedError
from fastapi import HTTPException
from redis.exceptions import ConnectionError as RedisConnectionError, LockError
from rq.exceptions import NoSuchJobError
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
        patch("app.workers.tasks.enqueue_convert_file") as enqueue,
        patch("app.queue.cad_retry_redis"),
        patch("rq.job.Job.fetch"),
    ):
        yield db, storage, enqueue, sync_version


def intake_file() -> UploadFile:
    return UploadFile(
        filename="intake.step",
        file=io.BytesIO(STEP_BYTES),
        headers=Headers({"content-type": "application/octet-stream"}),
    )


@pytest.mark.parametrize("handler", [files.direct_upload, files.upload_new_version])
def test_blocking_upload_handlers_are_dispatched_to_fastapi_thread_pool(handler):
    # StellAI asks the API for rules while upload is awaiting its decision.
    assert not inspect.iscoroutinefunction(handler)


def test_direct_queue_error_persists_failure_and_retry_uses_same_file(runtime):
    db, storage, enqueue, sync_version = runtime
    enqueue.side_effect = ConnectionError("private backend details")
    with pytest.raises(HTTPException) as failure:
        files.direct_upload(intake_file(), None, None, db, PRINCIPAL)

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


def test_direct_storage_failure_is_visible_and_does_not_enqueue(runtime):
    db, storage, enqueue, sync_version = runtime
    storage.upload_fileobj.side_effect = ConnectionClosedError(endpoint_url="http://private-storage")
    with pytest.raises(HTTPException) as failure:
        files.direct_upload(intake_file(), None, None, db, PRINCIPAL)

    assert failure.value.status_code == 503
    assert failure.value.detail["code"] == "upload_storage_unavailable"
    assert "private-storage" not in str(failure.value.detail)
    row = db.add.call_args_list[0].args[0]
    assert row.status == "failed"
    assert row.meta["stage"] == "upload_storage_unavailable"
    assert sync_version.call_args.args[1] is row
    enqueue.assert_not_called()


def test_empty_job_acknowledgement_is_not_success(runtime):
    db, _, enqueue, _ = runtime
    enqueue.return_value = " "
    with pytest.raises(HTTPException) as failure:
        files.direct_upload(intake_file(), None, None, db, PRINCIPAL)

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
        files.upload_new_version(FILE_ID, intake_file(), None, None, db, PRINCIPAL)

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



def queued_file():
    return UploadFileModel(
        file_id=FILE_ID,
        owner_user_id=OWNER_ID,
        owner_sub=OWNER_ID,
        original_filename="intake.step",
        created_at=datetime.now(timezone.utc),
        status="queued",
        meta={"job_id": "old-job", "project_id": "project-1"},
        bucket="uploads",
        object_key="original-step",
        size_bytes=len(STEP_BYTES),
        content_type="application/octet-stream",
        visibility="private",
    )


def test_expired_job_is_requeued_once_using_same_object(runtime):
    db, storage, enqueue, _ = runtime
    row = queued_file()
    enqueue.return_value = "replacement-job"
    with patch.object(files, "_get_file_by_identifier", return_value=row), patch("rq.job.Job.fetch") as fetch:
        fetch.side_effect = [NoSuchJobError(), MagicMock()]
        result = files.complete_upload(FILE_ID, files.CompleteIn(), db, PRINCIPAL)
        repeated = files.complete_upload(FILE_ID, files.CompleteIn(), db, PRINCIPAL)

    assert result.file_id == repeated.file_id == FILE_ID
    assert row.meta == {"job_id": "replacement-job", "project_id": "project-1"}
    assert [call.args[0] for call in fetch.call_args_list] == ["old-job", "replacement-job"]
    storage.head_object.assert_called_once_with(Bucket="uploads", Key="original-step")
    storage.upload_fileobj.assert_not_called()
    enqueue.assert_called_once_with(FILE_ID)


def test_unreachable_queue_does_not_reset_an_accepted_job(runtime):
    db, storage, enqueue, _ = runtime
    row = queued_file()
    with (
        patch.object(files, "_get_file_by_identifier", return_value=row),
        patch("rq.job.Job.fetch", side_effect=RedisConnectionError("internal details")),
        pytest.raises(HTTPException) as failure,
    ):
        files.complete_upload(FILE_ID, files.CompleteIn(), db, PRINCIPAL)

    assert failure.value.status_code == 503
    assert "internal details" not in str(failure.value.detail)
    assert row.status == "queued"
    assert row.meta["job_id"] == "old-job"
    db.commit.assert_not_called()
    storage.head_object.assert_not_called()
    enqueue.assert_not_called()


def test_expired_job_does_not_requeue_without_matching_stored_object(runtime):
    db, storage, enqueue, _ = runtime
    row = queued_file()
    storage.head_object.return_value["ContentLength"] += 1
    with (
        patch.object(files, "_get_file_by_identifier", return_value=row),
        patch("rq.job.Job.fetch", side_effect=NoSuchJobError()),
        pytest.raises(HTTPException) as failure,
    ):
        files.complete_upload(FILE_ID, files.CompleteIn(), db, PRINCIPAL)

    assert failure.value.status_code == 400
    assert row.meta["job_id"] == "old-job"
    db.commit.assert_not_called()
    enqueue.assert_not_called()


def test_expired_job_check_does_not_restart_a_file_that_became_ready(runtime):
    db, storage, enqueue, _ = runtime
    row = queued_file()

    def head_object(**_kwargs):
        row.status = "ready"
        row.gltf_key = "completed.glb"
        return {"ContentLength": len(STEP_BYTES), "ContentType": "application/octet-stream"}

    storage.head_object.side_effect = head_object
    with patch.object(files, "_get_file_by_identifier", return_value=row), patch("rq.job.Job.fetch", side_effect=NoSuchJobError()):
        files.complete_upload(FILE_ID, files.CompleteIn(), db, PRINCIPAL)

    assert row.status == "ready"
    db.commit.assert_not_called()
    enqueue.assert_not_called()



def test_busy_recovery_lock_does_not_fork_a_second_job(runtime):
    db, storage, enqueue, _ = runtime
    row = queued_file()
    with (
        patch.object(files, "_get_file_by_identifier", return_value=row),
        patch("app.queue.cad_retry_redis") as retry_redis,
        patch("rq.job.Job.fetch") as fetch,
        pytest.raises(HTTPException) as failure,
    ):
        retry_redis.lock.return_value.__enter__.side_effect = LockError("lock is held")
        files.complete_upload(FILE_ID, files.CompleteIn(), db, PRINCIPAL)

    assert failure.value.status_code == 503
    assert row.meta["job_id"] == "old-job"
    db.commit.assert_not_called()
    storage.head_object.assert_not_called()
    fetch.assert_not_called()
    enqueue.assert_not_called()

def test_upload_queues_without_waiting_for_orchestra(runtime):
    db, store, enqueue, _ = runtime
    enqueue.return_value = "healthy-cad-job"
    with patch("app.services.orchestra_client.proxy_orchestra", side_effect=TimeoutError) as orchestra:
        result = files.direct_upload(intake_file(), None, None, db, PRINCIPAL)
    assert result.file_id == FILE_ID
    assert result.status == "queued"
    enqueue.assert_called_once_with(FILE_ID)
    store.upload_fileobj.assert_called_once()
    orchestra.assert_not_called()
