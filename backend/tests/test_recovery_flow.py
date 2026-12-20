from types import SimpleNamespace
from unittest.mock import MagicMock
from urllib.parse import parse_qs, urlsplit

import pytest
from fastapi import HTTPException, Request

from app.api.v1.routes import auth, users
from app.services import email


def test_global_outage_before_account_lookup(monkeypatch):
    monkeypatch.setattr(users, "RESEND_API_KEY", "")
    db = MagicMock()
    with pytest.raises(HTTPException) as exc:
        users.forgot_password(users.ForgotPasswordIn(email="qa@example.org"), db)
    assert exc.value.status_code == 503
    db.query.assert_not_called()


def test_reset_link_and_single_use(monkeypatch):
    monkeypatch.setattr(users, "RESEND_API_KEY", "test")
    monkeypatch.setattr(email, "RESEND_API_KEY", "test")
    post = MagicMock(return_value=SimpleNamespace(status_code=200))
    monkeypatch.setattr("requests.post", post)
    db = MagicMock()
    user = SimpleNamespace(id=1, email="qa@example.org")
    lookup = db.query.return_value
    lookup.filter.return_value.first.return_value = user
    data = users.ForgotPasswordIn(email="QA@example.org")
    known = users.forgot_password(data, db)
    assert lookup.filter.call_args.args[0].right.value == user.email
    token_row = db.add.call_args.args[0]
    html = post.call_args.kwargs["json"]["html"]
    url = urlsplit(html.split('href="')[1].split('"')[0])
    assert url.path == "/reset-password"
    token = parse_qs(url.query)["token"][0]
    lookup.filter.return_value.first.return_value = None
    assert users.forgot_password(data, db) == known
    post.assert_called_once()
    lookup.filter.return_value.first.return_value = token_row
    db.get.return_value = user
    request = users.ResetPasswordIn(token=token, new_password="test-pass-1234")
    assert users.reset_password(request, db)["ok"]
    assert lookup.filter.call_args.args[0].right.value == token_row.token_hash
    assert token_row.used_at and users.verify_password(request.new_password, user.password_hash)


def test_callback_keeps_session_on_callback_host(monkeypatch):
    monkeypatch.setattr(auth.settings, "site_url", "https://stellcodex.com")
    monkeypatch.setattr(auth.settings, "google_client_id", "test")
    monkeypatch.setattr(auth.settings, "google_client_secret", "test")
    monkeypatch.setattr(auth, "exchange_code_for_profile", lambda **kw: {"email":"qa@example.org","sub":"test"})
    monkeypatch.setattr(auth, "upsert_google_user", lambda *a, **kw: SimpleNamespace(id=1,role="member"))
    scope = {"type":"http","scheme":"https","path":"/","headers":[]}
    start = auth.google_start(Request(scope), next="/projects")
    state = parse_qs(urlsplit(start.headers["location"]).query)["state"][0]
    cookie = start.headers["set-cookie"].split(";")[0].encode()
    callback = Request({**scope,"headers":[(b"cookie",cookie)]})
    response = auth.google_callback(callback, code="test", state=state, db=MagicMock())
    assert response.headers["location"] == "/projects"
    assert any(c.startswith(auth.settings.auth_session_cookie_name + "=") for c in response.headers.getlist("set-cookie"))
