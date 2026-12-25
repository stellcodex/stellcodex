"""Opt-in two-file diagnostic. Never writes to a user's drive."""
import hashlib
import os
import time

from fastapi import APIRouter, HTTPException, Request, Response
from sqlalchemy import text
from starlette.concurrency import run_in_threadpool

router = APIRouter()
used = set()


def roundtrip(packed, mesh):
    from app.db.session import SessionLocal
    from app.services.compact_stl import convert
    from app.services.scan import scan_bytes
    if scan_bytes(mesh) != "clean":
        raise HTTPException(422)
    objects = convert(mesh, step_preview=True)
    objects["original"] = packed
    with SessionLocal() as db:
        db.execute(text("CREATE TEMP TABLE probe_step (k text PRIMARY KEY, payload bytea) ON COMMIT DROP"))
        db.execute(text("INSERT INTO pg_temp.probe_step VALUES (:k,:v)"),
                   [{"k":k,"v":v} for k,v in objects.items()])
        restored = {k:bytes(v) for k,v in db.execute(text("SELECT k,payload FROM pg_temp.probe_step"))}
        if restored != objects:
            raise HTTPException(500)
        db.commit()
    return restored["model.glb"]


@router.post("/cad-pool/probe/{slot}", include_in_schema=False)
async def probe(slot: str, request: Request):
    from app.services.packed_step import inspect_step
    from app.services.preview_pool import preview
    from app.services.scan import safe_upload
    import hmac
    config = os.getenv("STEP_PROBE_WINDOW","").split(":")
    if len(config) != 5 or time.time() > int(config[0]) or slot not in ("1","2") or slot in used:
        raise HTTPException(404)
    token = request.headers.get("x-probe","")
    if not hmac.compare_digest(hashlib.sha256(token.encode()).hexdigest(),config[int(slot)]):
        raise HTTPException(403)
    buf = bytearray()
    async for block in request.stream():
        buf.extend(block)
        if len(buf)>20971520:
            raise HTTPException(413)
    data = bytes(buf)
    if hashlib.sha256(data).hexdigest()!=config[2+int(slot)] or slot in used:
        raise HTTPException(403)
    used.add(slot)
    size, _ = await run_in_threadpool(inspect_step,data)
    if not await run_in_threadpool(safe_upload,"probe.step",data):
        raise HTTPException(422)
    mesh = await preview(data,True)
    if not mesh:
        raise HTTPException(503)
    glb = await run_in_threadpool(roundtrip,data,mesh)
    return Response(glb, media_type="model/gltf-binary",
                    headers={"Cache-Control":"no-store","X-Step-Bytes":str(size)})
