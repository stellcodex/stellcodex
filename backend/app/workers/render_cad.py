"""Run one CAD queue consumer alongside the single Render web process."""
import asyncio
import logging
import os
import sys

log = logging.getLogger("uvicorn.error")


async def supervise(stop: asyncio.Event):
    while not stop.is_set():
        process = None
        try:
            args = (["app.cad_demand", "--fallback"] if os.getenv("STELL_EMBEDDED_CAD") == "fallback"
                    else ["app.workers.render_cad"])
            process = await asyncio.create_subprocess_exec(
                sys.executable, "-m", *args,
                start_new_session=True,
            )
            while process.returncode is None and not stop.is_set():
                try:
                    await asyncio.wait_for(stop.wait(), 2)
                except asyncio.TimeoutError:
                    pass
            if not stop.is_set() and process.returncode != 0:
                log.warning("CAD worker exited (%s), retrying in 30 seconds", process.returncode)
        except OSError:
            log.exception("CAD worker startup failed")
        finally:
            if process and process.returncode is None:
                try:
                    process.terminate()
                    await asyncio.wait_for(process.wait(), 15)
                except asyncio.TimeoutError:
                    process.kill()
                    await process.wait()
                except ProcessLookupError:
                    pass
        try:
            await asyncio.wait_for(stop.wait(), 30)
        except asyncio.TimeoutError:
            pass


def register_render_worker(app):
    if (os.getenv("RENDER_SERVICE_TYPE") != "web" or not os.getenv("REDIS_URL")
            or os.getenv("STELL_EMBEDDED_CAD", "1") not in ("1", "fallback")):
        return

    @app.on_event("startup")
    async def start_cad():
        app.state.cad_stop = asyncio.Event()
        app.state.cad_task = asyncio.create_task(supervise(app.state.cad_stop))

    @app.on_event("shutdown")
    async def stop_cad():
        app.state.cad_stop.set()
        await app.state.cad_task


if __name__ == "__main__":
    from rq import Worker
    from app.queue import redis_conn
    from app.workers.bootstrap import prepare_worker_runtime

    os.nice(5)
    prepare_worker_runtime()
    worker = Worker(["cad"], connection=redis_conn)
    if "--fallback" in sys.argv:
        worker.work(burst=True, max_jobs=1)
    else:
        worker.work(burst="--burst" in sys.argv)
