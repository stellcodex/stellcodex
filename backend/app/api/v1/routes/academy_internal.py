"""Internal-only Academy execution bridge; dedicated token, disabled by default."""
from fastapi import APIRouter, Depends, HTTPException, Request
from starlette.concurrency import run_in_threadpool
from app.services.academy_bridge import get_bridge, ACTIONS
from app.services.academy_contract import Blocked, strict_json

router=APIRouter(prefix="/internal/academy",include_in_schema=False)


@router.post("/{action}")
async def academy_action(action:str,req:Request,bridge=Depends(get_bridge)):
    if bridge is None:raise HTTPException(503,"ACADEMY_BRIDGE_DISABLED")
    if not bridge.authenticated(req.headers.getlist("x-academy-token")):
        raise HTTPException(403,"ACADEMY_FORBIDDEN")
    if action not in ACTIONS:raise HTTPException(404,"UNKNOWN_ACTION")
    if req.headers.get("content-type","").split(";")[0].strip().lower()!="application/json":
        raise HTTPException(415,"JSON_REQUIRED")
    try:
        body=bytearray()
        async for chunk in req.stream():
            if len(body)+len(chunk)>32768:raise Blocked("BODY_LIMIT")
            body.extend(chunk)
        data=strict_json(bytes(body))
        return await run_in_threadpool(bridge.call,action,data)
    except Blocked as exc:
        raise HTTPException(409,exc.code) from None
    except Exception:
        # Never expose driver errors, paths, receipts, keys or raw provider output.
        raise HTTPException(503,"ACADEMY_PORT_UNAVAILABLE") from None
