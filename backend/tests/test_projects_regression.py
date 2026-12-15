from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import patch

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.api.v1.routes import platform_contract as routes
from app.security.deps import Principal

UTC = timezone.utc
PLUS3 = timezone(timedelta(hours=3))
MEMBER = Principal(
    typ="user",
    user_id="00000000-0000-0000-0000-000000000111",
    role="member",
)


@pytest.mark.parametrize(
    "value, expected",
    [
        (datetime(2026, 12, 14, 12, tzinfo=UTC), 1797249600.0),
        (datetime(2026, 12, 14, 12), 1797249600.0),
        (datetime(2026, 12, 14, 15, tzinfo=PLUS3), 1797249600.0),
        (None, float("-inf")),
    ],
)
def test_project_updated_sort_key(value, expected):
    assert routes._project_updated_sort_key(value) == expected


def project_row(project_id, created_at):
    return SimpleNamespace(id=project_id, name=project_id, created_at=created_at)


@pytest.mark.parametrize(
    "dates, expected",
    [
        (
            {
                "old": datetime(2026, 12, 13),
                "utc": datetime(2026, 12, 14, 12, tzinfo=UTC),
                "offset": datetime(2026, 12, 14, 16, tzinfo=PLUS3),
                "empty": None,
            },
            ["offset", "utc", "old", "default", "empty"],
        ),
        ({"b": None, "a": None}, ["a", "b", "default"]),
        (
            {
                "b": datetime(2026, 12, 14, 12),
                "a": datetime(2026, 12, 14, 15, tzinfo=PLUS3),
            },
            ["a", "b", "default"],
        ),
        (
            {"historical": datetime(1960, 1, 1, tzinfo=UTC)},
            ["historical", "default"],
        ),
        ({}, ["default"]),
    ],
)
def test_projects_date_order(dates, expected):
    rows = {key: project_row(key, value) for key, value in dates.items()}
    app = FastAPI()
    app.include_router(routes.router, prefix="/api/v1")
    app.dependency_overrides[routes.get_db] = lambda: None
    app.dependency_overrides[routes.get_current_principal] = lambda: MEMBER

    with patch.object(routes, "_scoped_uploads", return_value=[]), patch.object(
        routes, "_project_rows_for_owner", return_value=rows
    ):
        with TestClient(app, raise_server_exceptions=False) as client:
            response = client.get("/api/v1/projects")

    assert response.status_code == 200, response.text
    assert [p["id"] for p in response.json()] == expected


@pytest.mark.parametrize("path", ["/api/v1/projects", "/api/v1/projects/default"])
def test_projects_anonymous_access_is_denied(path):
    app = FastAPI()
    app.include_router(routes.router, prefix="/api/v1")
    app.dependency_overrides[routes.get_db] = lambda: None

    with patch.object(routes, "_scoped_uploads") as uploads, patch.object(
        routes, "_project_rows_for_owner"
    ) as projects:
        with TestClient(app, raise_server_exceptions=False) as client:
            response = client.get(path)
        assert response.status_code == 401
        assert response.json() == {"detail": "Authentication required"}
        uploads.assert_not_called()
        projects.assert_not_called()
