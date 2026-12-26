"""Wait for sustained CAD backlog without importing the conversion stack."""
import logging
import os
import time

from redis import Redis
from redis.exceptions import RedisError
from rq import Queue


def wait_for_work(queue, delay, poll=2):
    head = None
    next_report = 0
    while True:
        try:
            ids = queue.get_job_ids(length=1)
            now = time.monotonic()
            if now >= next_report:
                next_report = now + 10
                try:
                    queue.connection.set("stell:cad:watcher", "1", ex=30)
                except RedisError:
                    logging.warning("CAD watcher heartbeat unavailable")
            current = ids[0] if ids else None
            if current != head:
                head = current
                since = time.monotonic()
            if head and time.monotonic() - since >= delay:
                return
        except RedisError as exc:
            head = None
            logging.warning("CAD queue unavailable (%s)", type(exc).__name__)
        time.sleep(poll)


def watch(delay):
    redis = Redis.from_url(os.environ["REDIS_URL"], socket_connect_timeout=5, socket_timeout=5)
    try:
        wait_for_work(Queue("cad", connection=redis), delay)
    finally:
        redis.close()


if __name__ == "__main__":
    import sys

    fallback = "--fallback" in sys.argv
    watch(90 if fallback else 2)
    os.execv(sys.executable, [sys.executable, "-m", "app.workers.render_cad", "--fallback" if fallback else "--burst"])
