from redis import Redis
from rq import Queue

from .config import settings


redis_conn = Redis.from_url(settings.redis_url)
# User-triggered recovery must fail promptly without changing the workers' connections.
cad_retry_redis = Redis.from_url(settings.redis_url, socket_connect_timeout=2, socket_timeout=2)


def get_queue(name: str) -> Queue:
    return Queue(name, connection=redis_conn)
