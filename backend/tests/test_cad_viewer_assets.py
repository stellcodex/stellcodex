from datetime import datetime, timezone
import json
from pathlib import Path
import shutil
import struct
from unittest.mock import MagicMock, patch

import pytest
from boto3.exceptions import S3UploadFailedError
from fastapi import HTTPException

from app.api.v1.routes import explorer, files, share
from app.core.viewer_assets import CAD_CONVERSION_FAILED, has_glb_geometry
from app.workers import tasks
from tests.test_upload_processing import FILE_ID, PRINCIPAL, queued_file, runtime

STEP = Path(__file__).parent / "fixtures" / "stellcodex-test-plate-40x30x10-dia10.step"


def mesh_glb(with_geometry=True, *, image_uri=None):
    data = struct.pack("<9f", 0, 0, 0, 1, 0, 0, 0, 1, 0)
    doc = {
        "asset": {"version": "2.0"},
        "buffers": [{"byteLength": len(data)}],
        "bufferViews": [{"buffer": 0, "byteLength": len(data), "target": 34962}],
        "accessors": [
            {"bufferView": 0, "type": "VEC3", "componentType": 5126, "count": 3, "min": [0, 0, 0], "max": [1, 1, 0]},
        ],
        "meshes": [{"primitives": [{"attributes": {"POSITION": 0}}]}] if with_geometry else [],
        "nodes": [{"mesh": 0}] if with_geometry else [],
        "scenes": [{"nodes": [0]}] if with_geometry else [{"nodes": []}],
        "scene": 0,
    }
    if image_uri:
        doc["images"] = [{"uri": image_uri}]
    chunk = json.dumps(doc).encode("ascii")
    chunk += b" " * (-len(chunk) % 4)
    return (
        struct.pack("<4sIII4s", b"glTF", 2, 28 + len(chunk) + len(data), len(chunk), b"JSON")
        + chunk + struct.pack("<I4s", len(data), b"BIN\0") + data
    )


def test_double_converter_failure_preserves_source_and_allows_same_file_retry(runtime):
    db, store, enqueue, _ = runtime
    row = queued_file()
    row.original_filename = STEP.name
    row.size_bytes = STEP.stat().st_size
    store.head_object.return_value["ContentLength"] = row.size_bytes
    db.query.return_value.filter.return_value.first.return_value = row
    store.download_file.side_effect = lambda _bucket, _key, dest: shutil.copyfile(STEP, dest)
    original_stream = MagicMock()
    store.get_object.return_value = {"Body": original_stream}

    with (
        patch.object(tasks, "SessionLocal", return_value=db),
        patch.object(tasks, "get_s3_client", return_value=store),
        patch.object(tasks, "load_hybrid_v1_config", return_value=({}, "test")),
        patch.object(tasks, "sync_current_file_version"),
        patch.object(tasks, "log_event"),
        patch.object(tasks, "decide_with_stell_ai", return_value={}),
        patch.object(tasks, "sync_orchestrator_file"),
        patch.object(tasks, "_hybrid_artifacts_if_step", return_value=(None, None)),
        patch.object(tasks, "_convert_with_occt", return_value=False) as occt,
        patch.object(tasks, "_convert_with_assimp", return_value=False) as assimp,
        patch.object(files, "_get_file_by_identifier", return_value=row),
    ):
        assert tasks.convert_file(row.file_id) == {"status": "failed", "reason": CAD_CONVERSION_FAILED}
        occt.assert_called_once()
        assimp.assert_called_once()
        assert row.status == "failed"
        assert row.gltf_key is None
        assert row.meta["stage"] == CAD_CONVERSION_FAILED
        assert row.object_key == "original-step"
        assert files._serialize_file_out(row).original_url.endswith("/content")
        assert files._serialize_file_out(row).gltf_url is None
        assert files.file_status(row.file_id, db, PRINCIPAL).derivatives_available == []
        assert files.download_content(row.file_id, db, PRINCIPAL).headers["Content-Disposition"] == "attachment"
        store.get_object.assert_called_once_with(Bucket="uploads", Key="original-step")
        with pytest.raises(HTTPException) as rejected:
            files.download_gltf(row.file_id, db, PRINCIPAL)
        assert rejected.value.status_code == 409
        store.put_object.assert_not_called()
        store.upload_file.assert_not_called()
        enqueue.return_value = "another-job"
        assert files.complete_upload(row.file_id, files.CompleteIn(), db, PRINCIPAL).file_id == FILE_ID
        assert row.status == "queued"
        store.upload_fileobj.assert_not_called()


def test_empty_primary_mesh_falls_back_to_valid_geometry_without_stock_angles(tmp_path):
    row = queued_file()
    local_step = tmp_path / "input.step"
    shutil.copyfile(STEP, local_step)
    store = MagicMock()
    verified_outputs = []

    def primary(_source, out):
        out.write_bytes(mesh_glb(with_geometry=False))
        assert not has_glb_geometry(out)
        return True

    def fallback(_source, out):
        assert not out.exists()
        out.write_bytes(mesh_glb())
        return True

    def upload(name, _bucket, _key, ExtraArgs):
        assert ExtraArgs["ContentType"] == "model/gltf-binary"
        verified_outputs.append(has_glb_geometry(Path(name)))

    store.upload_file.side_effect = upload
    with (
        patch.object(tasks, "_convert_with_occt", side_effect=primary),
        patch.object(tasks, "_convert_with_assimp", side_effect=fallback),
        patch.object(tasks, "_geometry_meta", return_value={"part_count": 1}),
        patch.object(tasks.shutil, "which", return_value=None),
    ):
        result = tasks._pipeline_3d(row, local_step, "brep", store)

    assert verified_outputs == [True]
    assert result["gltf_key"].endswith("/model.glb") and result["gltf_key"] != row.object_key
    assert "preview_jpg_keys" not in result
    assert result["thumbnail_key"] is None
    assert tasks._is_ready_contract("3d", result, result["gltf_key"], result["thumbnail_key"])


@pytest.mark.parametrize("preview_upload_fails", [False, True])
def test_converted_model_publishes_rendered_png_and_angle_jpegs(tmp_path, preview_upload_fails):
    row = queued_file()
    local_step = tmp_path / "input.step"
    shutil.copyfile(STEP, local_step)
    store = MagicMock()
    uploads = {}

    def convert(_source, out):
        out.write_bytes(mesh_glb())
        return True

    def render(command, timeout):
        assert command[-2:] == [str(tmp_path / "model.glb"), str(tmp_path)]
        assert timeout <= 45
        (tmp_path / "thumbnail.png").write_bytes(b"\x89PNG\r\n\x1a\ntest")
        for index in range(3):
            (tmp_path / f"view-{index}.jpg").write_bytes(b"\xff\xd8\xff" + bytes([index]))

    def upload(filename, _bucket, key, ExtraArgs):
        if preview_upload_fails and key.endswith("/view-1.jpg"):
            raise S3UploadFailedError("temporary preview storage failure")
        uploads[key] = (ExtraArgs["ContentType"], Path(filename).read_bytes())

    store.upload_file.side_effect = upload
    with (
        patch.object(tasks, "_convert_with_occt", side_effect=convert),
        patch.object(tasks.shutil, "which", return_value="/test/bin/blender"),
        patch.object(tasks, "_run", side_effect=render),
    ):
        result = tasks._pipeline_3d(row, local_step, "brep", store)

    if preview_upload_fails:
        assert result["gltf_key"] in uploads
        assert result["thumbnail_key"] is None
        assert "preview_jpg_keys" not in result
        assert tasks._is_ready_contract("3d", result, result["gltf_key"], None)
        return
    assert uploads[result["thumbnail_key"]] == ("image/png", b"\x89PNG\r\n\x1a\ntest")
    assert [uploads[key] for key in result["preview_jpg_keys"]] == [
        ("image/jpeg", b"\xff\xd8\xff" + bytes([index])) for index in range(3)
    ]


@pytest.mark.parametrize("ext,mime", [("glb", "model/gltf-binary"), ("gltf", "model/gltf+json")])
def test_native_model_passthrough_keeps_original_and_type(runtime, tmp_path, ext, mime):
    db, store, _, _ = runtime
    row = queued_file()
    row.original_filename = f"native.{ext}"
    row.content_type = mime
    local = tmp_path / row.original_filename
    local.write_bytes(mesh_glb() if ext == "glb" else b'{"asset":{"version":"2.0"},"scenes":[{}]}')
    with (
        patch.object(tasks, "_convert_with_assimp") as converter,
        patch.object(tasks, "_generate_cad_previews", return_value={"thumbnail_key": "rendered/thumb.png"}) as previews,
    ):
        result = tasks._pipeline_3d(row, local, "visual_only", store)
        converter.assert_not_called()
        if ext == "glb":
            previews.assert_called_once_with(row, local, store)
            assert result["thumbnail_key"] == "rendered/thumb.png"
        else:
            previews.assert_not_called()
            assert result["thumbnail_key"] is None
    row.gltf_key = result["gltf_key"]
    row.meta = result
    row.status = "ready"
    assert row.gltf_key == row.object_key
    with patch.object(files, "_get_file_by_identifier", return_value=row):
        assert files.download_gltf(row.file_id, db, PRINCIPAL).media_type == mime
    store.upload_file.assert_not_called()


def test_ready_native_glb_previews_can_be_regenerated(runtime):
    db, store, _, _ = runtime
    row = queued_file()
    row.original_filename = "native.glb"
    row.gltf_key = row.object_key
    row.status = "ready"
    db.query.return_value.filter.return_value.first.return_value = row
    db.refresh.side_effect = None
    store.download_file.side_effect = lambda _bucket, _key, dest: Path(dest).write_bytes(mesh_glb())
    generated = {"thumbnail_key": "rendered/thumb.png", "preview_jpg_keys": ["rendered/angle.jpg"]}
    with (
        patch.object(tasks, "SessionLocal", return_value=db),
        patch.object(tasks, "get_s3_client", return_value=store),
        patch.object(tasks, "_generate_cad_previews", return_value=generated),
        patch.object(tasks, "sync_current_file_version"),
    ):
        assert tasks.generate_thumbnails(row.file_id) == {"status": "ok", "thumbnail_key": "rendered/thumb.png"}
    assert store.download_file.call_args.args[:2] == (row.bucket, row.object_key)
    assert row.meta["preview_jpg_keys"] == generated["preview_jpg_keys"]
    db.refresh.assert_called_once_with(row, with_for_update=True)


@pytest.mark.parametrize("embedded", [True, False])
def test_parasolid_adapter_uses_only_valid_embedded_geometry(tmp_path, monkeypatch, embedded):
    source = tmp_path / "part.x_t"
    source.write_text("fixture input")
    row = queued_file()
    row.original_filename = source.name
    store = MagicMock()
    monkeypatch.setattr(tasks.settings, "parasolid_converter_bin", "/opt/xt-adapter")

    def run(command, timeout):
        assert command[:2] == ["/opt/xt-adapter", str(source)]
        assert timeout == tasks.settings.conversion_timeout_seconds
        Path(command[2]).write_bytes(mesh_glb(image_uri=None if embedded else "external.png"))

    with (
        patch.object(tasks.shutil, "which", side_effect=lambda binary: binary if binary == "/opt/xt-adapter" else None),
        patch.object(tasks, "_run", side_effect=run),
        patch.object(tasks, "_convert_with_occt", return_value=False) as fallback,
        patch.object(tasks, "_convert_with_assimp", return_value=False),
    ):
        if embedded:
            assert tasks._pipeline_3d(row, source, "brep", store)["gltf_key"].endswith("/model.glb")
            fallback.assert_not_called()
        else:
            with pytest.raises(tasks.CadConversionFailed):
                tasks._pipeline_3d(row, source, "brep", store)
            fallback.assert_called_once()
            store.upload_file.assert_not_called()
    assert source.read_text() == "fixture input"


def test_renderer_skips_external_glb_resources(tmp_path):
    model = tmp_path / "model.glb"
    model.write_bytes(mesh_glb(image_uri="external.png"))
    assert has_glb_geometry(model)
    with patch.object(tasks.shutil, "which", return_value="blender"), patch.object(tasks, "_run") as render:
        assert tasks._generate_cad_previews(queued_file(), model, MagicMock()) == {}
    render.assert_not_called()


def test_explorer_parent_folder_links_to_file_and_excludes_stock_previews(runtime):
    db, _, _, _ = runtime
    row = queued_file()
    row.status = "ready"
    row.original_filename = STEP.name
    row.gltf_key = "converted/model.glb"
    row.folder_key = "project/demo/3d/brep"
    row.thumbnail_key = f"thumbnails/{row.file_id}/thumb.png"
    row.meta = {"project_id": "demo", "preview_jpg_keys": [f"previews/{row.file_id}/preview_iso.jpg", "rendered/angle.jpg"]}
    db.query.return_value.filter.return_value.all.return_value = [row]
    db.query.return_value.filter.return_value.order_by.return_value.all.return_value = [row]

    tree = explorer.explorer_tree("demo", db, PRINCIPAL)
    assert tree.folders[0].parent_key is None
    result = explorer.explorer_list("demo", "project/demo", None, "newest", None, db, PRINCIPAL)
    assert result.total == 1
    item = result.items[0]
    assert item.open_url == f"/files/{item.file_id}"
    assert item.thumb_url is None
    assert item.preview_urls == [f"/api/v1/files/{item.file_id}/preview/1"]


def test_legacy_source_is_not_advertised_in_model_endpoints(runtime):
    db, store, _, _ = runtime
    row = queued_file()
    row.status = "ready"
    row.gltf_key = row.object_key
    row.meta = {"assembly_meta_key": "old.json", "preview_jpg_keys": ["stock.jpg"] * 3}
    share_row = MagicMock(permission="view", expires_at=datetime.now(timezone.utc))
    with patch.object(files, "_get_file_by_identifier", return_value=row):
        assert files._build_lod_map(row) == {}
        assert files._serialize_file_out(row).status == "failed"
        assert files._serialize_file_out(row).gltf_url is None
        assert files.file_status(FILE_ID, db, PRINCIPAL).stage == CAD_CONVERSION_FAILED
        with pytest.raises(HTTPException):
            files.download_gltf(FILE_ID, db, PRINCIPAL)
    public = share._serialize_share_resolve("token", share_row, row)
    assert public.status == "failed"
    assert public.gltf_url is None and public.original_url is None
    with patch.object(share, "_resolve_active_share", return_value=(share_row, row)), pytest.raises(HTTPException):
        share.share_gltf("token", MagicMock(), db)
    store.get_object.assert_not_called()


def test_initial_signature_probe_reads_only_fixed_prefix():
    source = MagicMock()
    stream = MagicMock()
    source.open.return_value.__enter__.return_value = stream
    stream.read.return_value = b"synthetic clean prefix"
    assert tasks._scan_file_for_virus(source) == "clean"
    source.open.assert_called_once_with("rb")
    stream.read.assert_called_once_with(5_000_000)
    source.read_bytes.assert_not_called()

def test_orchestra_outage_does_not_reclassify_converted_geometry(runtime):
    db, store, _, _ = runtime
    row = queued_file()
    row.original_filename = STEP.name
    db.query.return_value.filter.return_value.first.return_value = row
    store.download_file.side_effect = lambda _bucket, _key, dest: shutil.copyfile(STEP, dest)
    store.get_object.return_value = {"Body": MagicMock()}
    with (
        patch.object(tasks, "SessionLocal", return_value=db),
        patch.object(tasks, "get_s3_client", return_value=store),
        patch.object(tasks, "load_hybrid_v1_config", return_value=({}, "test")),
        patch.object(tasks, "sync_current_file_version"),
        patch.object(tasks, "decide_with_stell_ai", return_value={}),
        patch.object(tasks, "_hybrid_artifacts_if_step", return_value=(None, None)),
        patch.object(tasks, "_convert_with_occt", side_effect=lambda _src, out: bool(out.write_bytes(mesh_glb()))),
        patch.object(tasks, "_geometry_meta", return_value={"part_count": 1}),
        patch.object(tasks, "log_event") as events,
        patch("app.services.orchestra_client.proxy_orchestra", side_effect=HTTPException(503, "unavailable")) as orchestra,
        patch.object(files, "_get_file_by_identifier", return_value=row),
    ):
        assert tasks.convert_file(row.file_id)["status"] == "ready"
        orchestra.assert_called_once()
        assert row.status == "ready"
        assert row.meta["stage"] == "ready"
        assert row.meta["decision_json"] == {}
        assert files.download_gltf(row.file_id, db, PRINCIPAL).media_type == "model/gltf-binary"
        assert not any(call.args[1] == "job.failed" for call in events.call_args_list)
