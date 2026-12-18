"""Read-only dependency check for the isolated remote CAD worker."""
from __future__ import annotations

import os
from urllib.parse import parse_qs, urlsplit


def validate_remote_env(env):
    db = urlsplit(env.get("DATABASE_URL", ""))
    if db.scheme not in {"postgresql", "postgresql+psycopg2"} or not db.hostname:
        raise ValueError("remote CAD requires explicit PostgreSQL destination")
    if parse_qs(db.query).get("sslmode") != ["verify-full"]:
        raise ValueError("remote CAD requires PostgreSQL sslmode=verify-full")
    redis = urlsplit(env.get("REDIS_URL", ""))
    query = parse_qs(redis.query, keep_blank_values=True)
    if redis.scheme != "rediss" or not redis.hostname or not redis.password:
        raise ValueError("remote CAD requires authenticated rediss URL")
    if query.get("ssl_cert_reqs", ["required"]) != ["required"]:
        raise ValueError("remote CAD requires Redis certificate verification")
    if query.get("ssl_check_hostname") != ["true"]:
        raise ValueError("remote CAD requires Redis hostname verification")
    if env.get("STELLCODEX_S3_AWS_DEFAULT_CREDENTIALS", "").lower() not in {"true", "1"}:
        raise ValueError("remote CAD requires AWS default S3 credentials mode")


def preflight():
    validate_remote_env(os.environ)
    from redis import Redis
    from sqlalchemy import create_engine, text
    from app.core.config import settings
    from app.core.storage import get_s3_client

    # A single successful SQL read, authenticated Redis PING and existing S3
    # bucket lookup are required before fetching any CAD job.
    db_engine = create_engine(str(settings.database_url), connect_args={"connect_timeout": 5})
    try:
        with db_engine.connect() as db:
            assert db.execute(text("SELECT 1")).scalar_one() == 1
    finally:
        db_engine.dispose()
    queue_conn = Redis.from_url(
        str(settings.redis_url),
        ssl_cert_reqs="required",
        ssl_check_hostname=True,
        socket_connect_timeout=5,
        socket_timeout=5,
    )
    if not queue_conn.ping():
        raise RuntimeError("Redis PING failed")
    get_s3_client(settings).head_bucket(Bucket=settings.s3_bucket)
    return queue_conn
