"""Short-lived STEP previews for the single ASGI process. No storage credentials on workers."""
import asyncio
import base64
import hashlib
import logging
import os
import secrets
import time

from cryptography.hazmat.primitives.serialization import load_der_public_key
from fastapi import APIRouter, HTTPException, Request, Response

router = APIRouter()
log = logging.getLogger("uvicorn.error")
waiting = {}
seen = {}
workers = {}


def connected():
    now = time.monotonic()
    return any(now - t < 30 for t in workers.copy().values())


def available():
    return len(waiting) < 4 and connected()


async def preview(data, compressed):
    if not available():
        return None
    job = secrets.token_hex(16)
    future = asyncio.get_running_loop().create_future()
    waiting[job] = dict(data=data, compressed=compressed, future=future,
                        start=time.monotonic(), owner=None)
    try:
        return await asyncio.wait_for(future, 115 if compressed else 70)
    except asyncio.TimeoutError:
        return None
    finally:
        waiting.pop(job, None)


async def verify(request, action):
    role = request.headers.get("x-role", "")
    stamp = request.headers.get("x-stamp", "")
    token = request.headers.get("x-signature", "")
    now = time.time()
    if role not in ("a","b") or not stamp.isdigit() or len(stamp)>16 or abs(now-int(stamp)/1000)>45:
        raise HTTPException(403)
    digest = request.headers.get("x-digest","")
    try:
        key = load_der_public_key(base64.b64decode(os.environ["CAD_PUBLIC_"+role.upper()]))
        sig = base64.b64decode(token, validate=True)
        key.verify(sig, f"{role}:{stamp}:{action}:{digest}".encode())
    except Exception:
        raise HTTPException(403)
    for old in list(seen):
        if seen[old] < now:
            del seen[old]
    if sig in seen:
        raise HTTPException(403)
    seen[sig] = now+95
    body = bytearray()
    async for chunk in request.stream():
        body.extend(chunk)
        if len(body)>4000084:
            raise HTTPException(413)
    if hashlib.sha256(body).hexdigest()!=digest:
        raise HTTPException(403)
    return role, bytes(body)


@router.post("/cad-pool/next")
async def claim(request: Request):
    role, _ = await verify(request, "next")
    if role not in workers:
        log.info("cad-pool connected %s", role)
    for _ in range(64):
        if await request.is_disconnected():
            return Response(status_code=204)
        now = time.monotonic()
        workers[role] = now
        for job, item in waiting.items():
            if item["owner"] or item["future"].done():
                continue
            if role=="b" and now-item["start"] < 2:
                continue
            item["owner"] = role
            log.info("cad-pool claimed %s", role)
            return Response(item["data"],headers={"X-Job":job,"X-Pack":"gzip" if item["compressed"] else "raw"})
        await asyncio.sleep(.25)
    return Response(status_code=204)


@router.post("/cad-pool/result/{job}")
async def finish(job: str, request: Request):
    role, body = await verify(request, "result/"+job)
    item = waiting.get(job)
    if not item or item["owner"]!=role or item["future"].done():
        raise HTTPException(409)
    item["future"].set_result(body or None)
    log.info("cad-pool finished %s bytes=%s", role, len(body))
    return Response(status_code=204)
