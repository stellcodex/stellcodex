from __future__ import annotations

import os

from rq import Worker


def main() -> None:
    if os.getenv("STELLCODEX_REMOTE_CAD_ONLY") == "1":
        from app.workers.remote_preflight import preflight
        try:
            conn = preflight()
        except Exception:
            # Do not emit URLs, credentials or raw exceptions on failure.
            raise SystemExit("Remote CAD dependency preflight failed") from None
        from app.workers.bootstrap import prepare_worker_runtime
        prepare_worker_runtime()
        worker = Worker(["cad"], connection=conn)
    else:
        from app.queue import redis_conn
        from app.workers.bootstrap import prepare_worker_runtime
        from app.workers.scheduler import start_retention_scheduler
        prepare_worker_runtime()
        start_retention_scheduler()
        worker = Worker(["cad", "drawing", "render"], connection=redis_conn)
    worker.work()


if __name__ == "__main__":
    main()
