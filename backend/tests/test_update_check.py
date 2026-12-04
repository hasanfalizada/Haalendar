"""Each installation checks for a new release (D-144): parsing, the worker's check, notifications once per version,
the administrators' API (marker `db` where a database is needed).
+++===+++ 2026-12-04 12:00 +04 — Hasan Alizada — HAAL-227.
"""

from __future__ import annotations

import asyncio
import json
import threading
from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from http.server import BaseHTTPRequestHandler, HTTPServer
from typing import Any

import psycopg
import pytest
from fastapi.testclient import TestClient

from haalendar import __version__
from haalendar.config import Settings
from haalendar.db import create_engine, create_session_factory
from haalendar.updates import service
from haalendar.updates.service import CheckFailed, Release, is_newer, parse_release, parse_version

from .account_helpers import create_user, login, sql
from .conftest import make_settings
from .test_isolation import _dsn

MAJOR, MINOR, PATCH = (int(part) for part in __version__.split("."))
NEWER = f"{MAJOR}.{MINOR}.{PATCH + 1}"
NEWEST = f"{MAJOR}.{MINOR + 1}.0"


def _release(tag: str, body: str = "### Added\n- Something", url: str | None = None) -> bytes:
    page = url or f"https://github.com/hasanfalizada/Haalendar/releases/tag/{tag}"
    return json.dumps({"tag_name": tag, "html_url": page, "body": body, "draft": False}).encode()


# ---------- parsing ----------


def test_versions_compare_as_numbers() -> None:
    assert parse_version("v1.10.0") == (1, 10, 0)
    assert parse_version("1.3.0") == (1, 3, 0)
    assert parse_version("1.3.0-rc.1") is None
    assert parse_version("main") is None
    assert is_newer("1.10.0", "1.9.9")
    assert not is_newer("1.3.0", "1.3.0")
    assert not is_newer("1.2.9", "1.3.0")
    assert not is_newer(None, "1.3.0")
    assert not is_newer("1.4.0", "0.0.0-dev")  # a build of a branch is never offered an upgrade


def test_a_release_with_a_security_section_is_marked() -> None:
    plain = parse_release(_release("v1.4.0"))
    assert plain == Release("1.4.0", "https://github.com/hasanfalizada/Haalendar/releases/tag/v1.4.0", False)
    assert parse_release(_release("v1.4.1", "Fixes.\n\n### Security\n\n- A fix")).security


@pytest.mark.parametrize(
    "raw",
    [
        b"not json",
        b"[]",
        json.dumps({"tag_name": "nightly", "html_url": "https://example.org/x"}).encode(),
        json.dumps({"tag_name": "v1.4.0", "html_url": "http://example.org/x"}).encode(),
        json.dumps({"tag_name": "v1.4.0"}).encode(),
    ],
)
def test_an_answer_that_is_not_a_release_is_refused(raw: bytes) -> None:
    with pytest.raises(CheckFailed):
        parse_release(raw)


class _Server:
    """A local release server: answers with `body` and `status`, keeps the User-Agent it received."""

    def __init__(self) -> None:
        self.body = _release("v9.9.9")
        self.status = 200
        self.agents: list[str] = []
        server = self

        class Handler(BaseHTTPRequestHandler):
            def do_GET(self) -> None:
                server.agents.append(self.headers.get("User-Agent", ""))
                self.send_response(server.status)
                self.send_header("Content-Type", "application/json")
                self.end_headers()
                self.wfile.write(server.body)

            def log_message(self, *_: Any) -> None:
                pass

        self.http = HTTPServer(("127.0.0.1", 0), Handler)
        self.url = f"http://127.0.0.1:{self.http.server_address[1]}/releases/latest"
        threading.Thread(target=self.http.serve_forever, daemon=True).start()


@pytest.fixture
def release_server() -> Iterator[_Server]:
    server = _Server()
    yield server
    server.http.shutdown()


def test_the_request_names_only_the_running_version(release_server: _Server) -> None:
    settings = make_settings(update_check_url=release_server.url)
    assert asyncio.run(service.fetch_latest(settings)).version == "9.9.9"
    assert release_server.agents == [f"Haalendar/{__version__} (update check)"]
    release_server.status = 503
    with pytest.raises(CheckFailed, match="503"):
        asyncio.run(service.fetch_latest(settings))


def test_the_check_is_off_by_setting_and_in_demo_mode() -> None:
    assert service.enabled(make_settings())
    assert not service.enabled(make_settings(update_check="false"))
    assert not service.enabled(make_settings(demo_mode="true", setup_token="x" * 32))


# ---------- the worker's check ----------


def _check(db_url: str, settings: Settings, now: datetime | None = None, *, now_only: bool = False) -> Any:
    engine = create_engine(make_settings(database_url=db_url))

    async def go() -> Any:
        try:
            factory = create_session_factory(engine)
            return await (service.check_now if now_only else service.check)(factory, settings, now=now)
        finally:
            await engine.dispose()

    return asyncio.run(go())


def _answers(monkeypatch: pytest.MonkeyPatch, *answers: Release | CheckFailed) -> list[int]:
    calls: list[int] = []
    queue = list(answers)

    async def fake(_settings: Settings) -> Release:
        calls.append(1)
        answer = queue.pop(0) if len(queue) > 1 else queue[0]
        if isinstance(answer, CheckFailed):
            raise answer
        return answer

    monkeypatch.setattr(service, "fetch_latest", fake)
    return calls


def _notifications(owner_db_url: str) -> list[tuple[object, ...]]:
    """Everyone's update notifications (the owner role: row-level security shows the application role none)."""
    with psycopg.connect(_dsn(owner_db_url)) as conn:
        return conn.execute(
            "SELECT u.email, n.payload->>'version', (n.payload->>'security')::boolean FROM notification n "
            "JOIN user_account u ON u.id = n.owner_id WHERE n.kind = 'update' ORDER BY u.email, n.created_at"
        ).fetchall()


@pytest.mark.db
def test_a_newer_release_is_stored_and_each_administrator_told_once(
    api: TestClient, clean_db: str, owner_db_url: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    create_user(api, clean_db, "root@example.org", role="admin")
    create_user(api, clean_db, "gone@example.org", role="admin")
    create_user(api, clean_db, "ann@example.org")
    sql(clean_db, "UPDATE user_account SET deactivated_at = now() WHERE email = 'gone@example.org'")
    url = f"https://github.com/hasanfalizada/Haalendar/releases/tag/v{NEWER}"
    _answers(monkeypatch, Release(NEWER, url, False))
    settings = make_settings()

    found = _check(clean_db, settings)
    assert (found.available, found.latest, found.current, found.release_url, found.error) == (
        True,
        NEWER,
        __version__,
        url,
        None,
    )
    _check(clean_db, settings)  # the same release again: nobody is told twice
    assert _notifications(owner_db_url) == [("root@example.org", NEWER, False)]
    # The administrator's list carries it (the answer is checked against the contract).
    assert login(api, "root@example.org")[0] == 200
    listed = api.get("/api/v1/notifications").json()
    assert [(n["kind"], n["payload"]["version"]) for n in listed["data"]] == [("update", NEWER)]

    _answers(monkeypatch, Release(NEWEST, url, True))
    assert _check(clean_db, settings).security
    assert _notifications(owner_db_url) == [
        ("root@example.org", NEWER, False),
        ("root@example.org", NEWEST, True),
    ]


@pytest.mark.db
def test_the_running_version_tells_nobody_and_a_failure_keeps_the_last_answer(
    api: TestClient, clean_db: str, owner_db_url: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    create_user(api, clean_db, "root@example.org", role="admin")
    _answers(monkeypatch, Release(__version__, "https://github.com/x", False))
    found = _check(clean_db, make_settings())
    assert (found.available, found.latest) == (False, __version__)
    assert _notifications(owner_db_url) == []

    _answers(monkeypatch, CheckFailed("The release server could not be reached"))
    found = _check(clean_db, make_settings())
    assert (found.latest, found.error) == (__version__, "The release server could not be reached")
    assert sql(clean_db, "SELECT count(*) FROM release_check")[0][0] == 1


@pytest.mark.db
def test_check_now_asks_at_most_once_a_minute(
    api: TestClient, clean_db: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    calls = _answers(monkeypatch, Release(NEWER, "https://github.com/x", False))
    at = datetime(2026, 12, 4, 12, 0, tzinfo=UTC)
    _check(clean_db, make_settings(), at, now_only=True)
    _check(clean_db, make_settings(), at + timedelta(seconds=59), now_only=True)
    assert len(calls) == 1
    _check(clean_db, make_settings(), at + timedelta(seconds=61), now_only=True)
    assert len(calls) == 2


@pytest.mark.db
def test_a_turned_off_check_asks_nothing(
    api: TestClient, clean_db: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    calls = _answers(monkeypatch, Release(NEWER, "https://github.com/x", False))
    found = _check(clean_db, make_settings(update_check="false"))
    assert (found.enabled, found.latest, calls) == (False, None, [])


# ---------- the administrators' API ----------


def _admin(api: TestClient, db_url: str) -> dict[str, str]:
    create_user(api, db_url, "root@example.org", role="admin")
    status, body = login(api, "root@example.org")
    assert status == 200
    return {"X-CSRF-Token": str(body["csrf_token"])}


@pytest.mark.db
def test_administrators_read_check_and_close_the_notice(
    api: TestClient, clean_db: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    headers = _admin(api, clean_db)
    before = api.get("/api/v1/admin/update", headers=headers).json()
    assert before == {
        "enabled": True,
        "current": __version__,
        "latest": None,
        "available": False,
        "security": False,
        "release_url": None,
        "checked_at": None,
        "error": None,
        "dismissed": False,
    }
    _answers(monkeypatch, Release(NEWER, "https://github.com/hasanfalizada/Haalendar/releases/tag/v1", False))
    checked = api.post("/api/v1/admin/update/check", headers=headers).json()
    assert (checked["available"], checked["latest"], checked["dismissed"]) == (True, NEWER, False)
    assert checked["checked_at"] is not None

    wrong = api.put("/api/v1/admin/update/dismissed", headers=headers, json={"version": NEWEST})
    assert wrong.status_code == 409
    assert (
        api.put("/api/v1/admin/update/dismissed", headers=headers, json={"version": NEWER}).status_code == 204
    )
    assert api.get("/api/v1/admin/update", headers=headers).json()["dismissed"] is True
    # Settings keep their version: closing the notice is not an edit of the settings.
    assert api.get("/api/v1/me/settings", headers=headers).json()["version"] == 1


@pytest.mark.db
def test_a_security_release_cannot_be_closed(
    api: TestClient, clean_db: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    headers = _admin(api, clean_db)
    _answers(monkeypatch, Release(NEWER, "https://github.com/x", True))
    assert api.post("/api/v1/admin/update/check", headers=headers).json()["security"] is True
    closed = api.put("/api/v1/admin/update/dismissed", headers=headers, json={"version": NEWER})
    assert closed.status_code == 409


@pytest.mark.db
def test_only_administrators_see_it(api: TestClient, clean_db: str) -> None:
    create_user(api, clean_db, "ann@example.org")
    status, body = login(api, "ann@example.org")
    assert status == 200
    headers = {"X-CSRF-Token": str(body["csrf_token"])}
    assert api.get("/api/v1/admin/update", headers=headers).status_code == 403
    assert api.post("/api/v1/admin/update/check", headers=headers).status_code == 403


@pytest.mark.db
def test_check_now_is_refused_while_the_check_is_off(clean_db: str, mail_dir: Any) -> None:
    from haalendar.main import create_app

    app = create_app(make_settings(database_url=clean_db, mail_dir=str(mail_dir), update_check="false"))
    with TestClient(app, base_url="https://testserver", raise_server_exceptions=False) as api:
        headers = _admin(api, clean_db)
        assert api.get("/api/v1/admin/update", headers=headers).json()["enabled"] is False
        assert api.post("/api/v1/admin/update/check", headers=headers).status_code == 409
