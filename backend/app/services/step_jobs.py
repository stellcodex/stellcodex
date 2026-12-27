"""Persist source first, then run at most two STEP conversions per API instance."""
import asyncio
import logging
import os

from app.db.session import SessionLocal
from app.models.file import UploadFile
from app.services import cad_objects, preview_pool
from app.services.compact_stl import BUCKET, convert
from app.services.file_versions import sync_current_file_version
from app.services.scan import scan_bytes

log = logging.getLogger("uvicorn.error")
active = {}
slots = asyncio.Semaphore(2)


def _pending(f):
    return (f and f.bucket == BUCKET and f.status == "queued"
            and (f.meta or {}).get("step_pending") is True)


def _recover():
    with SessionLocal() as db:
        return [row.file_id for row in db.query(UploadFile).filter_by(
            bucket=BUCKET,status="queued").all() if _pending(row)]


def _read(file_id):
    with SessionLocal() as db:
        f = db.get(UploadFile,file_id)
        if _pending(f):
            return f.object_key, bool(f.meta.get("step_gzip")), cad_objects.read(db,file_id,f.object_key)


def _finish(file_id, key, mesh):
    artifacts = None
    if mesh and scan_bytes(mesh) == "clean":
        artifacts = convert(mesh, step_preview=True)
        artifacts.pop("original",None)
    with SessionLocal() as db:
        f = db.query(UploadFile).filter_by(file_id=file_id).with_for_update().first()
        if not _pending(f) or f.object_key != key:
            return
        meta = dict(f.meta)
        meta.pop("step_pending",None)
        if artifacts:
            prefix = key.removesuffix("original")
            cad_objects.save(db,file_id,{prefix+name:data for name,data in artifacts.items()})
            f.gltf_key = prefix+"model.glb"
            f.thumbnail_key = prefix+"0.png"
            f.status = "ready"
            meta.update(stage="ready", progress_percent=100, assembly_meta_key=prefix+"assembly.json",
                        preview_jpg_keys=[prefix+str(i)+".jpg" for i in range(3)])
        else:
            f.status = "failed"
            meta.update(stage="preview_failed", step_failed=True,
                        error="Dosya kaydedildi. 3B önizleme hazırlanamadı.")
        f.meta = meta
        sync_current_file_version(db,f,created_by_user_id=str(f.owner_user_id))
        db.commit()
        log.info("STEP preview %s %s",file_id,f.status)


async def _process(file_id):
    async with slots:
        for attempt in range(3):
            try:
                source = await asyncio.to_thread(_read,file_id)
                if not source:
                    return
                key, packed, data = source
                for _ in range(15):
                    if preview_pool.available():
                        break
                    await asyncio.sleep(1)
                mesh = await preview_pool.preview(data, packed)
                if mesh:
                    await asyncio.to_thread(_finish,file_id,key,mesh)
                    return
            except Exception as exc:
                log.warning("STEP preview %s attempt %d: %s",file_id,attempt+1,type(exc).__name__)
            await asyncio.sleep(2*(attempt+1))
        source = await asyncio.to_thread(_read,file_id)
        if source:
            await asyncio.to_thread(_finish,file_id,source[0],None)


def submit(file_id):
    if file_id not in active:
        task = asyncio.create_task(_process(file_id))
        active[file_id] = task
        task.add_done_callback(lambda done: active.pop(file_id,None))


def register(app):
    if os.getenv("COMPACT_STL_ENABLED") != "1":
        return

    @app.on_event("startup")
    async def recover_step_previews():
        for file_id in await asyncio.to_thread(_recover):
            submit(file_id)

    @app.on_event("shutdown")
    async def stop_step_previews():
        tasks = list(active.values())
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks,return_exceptions=True)
