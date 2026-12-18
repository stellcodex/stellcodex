from __future__ import annotations

import logging
from typing import Any

from app.core.config import settings
from app.services.internal_http import request_json

logger = logging.getLogger(__name__)


def proxy_orchestra(
    *,
    path: str,
    method: str = "GET",
    query: dict[str, Any] | None = None,
    payload: dict[str, Any] | list[Any] | None = None,
    timeout: int = 15,
) -> Any:
    return request_json(
        base_url=settings.orchestra_base_url,
        path=path,
        method=method,
        query=query,
        payload=payload,
        timeout=timeout,
    )


def sync_orchestrator_file(file_id: str) -> dict[str, Any]:
    return proxy_orchestra(path="/files/sync", method="POST", payload={"file_id": file_id}, timeout=20)


def notify_orchestrator_file_ready(file_id: str) -> None:
    """Refresh coordination without rolling back verified file artifacts.

    The protected decision endpoint reconciles from current file data on the
    next read. A missed notification is not an approval or a CAD job failure.
    """
    try:
        proxy_orchestra(path="/files/sync", method="POST", payload={"file_id": file_id}, timeout=3)
    except Exception as exc:
        logger.warning("Orchestra notification deferred (file_id=%s, error_type=%s)", file_id, type(exc).__name__)
