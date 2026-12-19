"""Calendars subscribed by their ICS link (FR-CAL-38, D-163): subscribing reads the link at once, a refresh follows
the source (added, changed in place, made again, removed to the trash, untouched when unchanged or "not modified"),
the events are read-only for everyone, sharing is for viewing only, the limits and the switch, the worker's round
with its pauses after errors. The source is a local HTTP server (the test settings reach private addresses).
Marker `db`.

+++===+++ 2026-12-19 — Hasan Alizada — HAAL-269.
"""

from __future__ import annotations

import asyncio
import threading
import uuid
from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any

import psycopg
import pytest
from fastapi.testclient import TestClient

from haalendar.config import DEV_SECRET_KEY
from haalendar.db import create_engine, create_session_factory
from haalendar.planning.subscriptions import refresh_due

from .account_helpers import login
from .conftest import make_settings
from .test_isolation import _dsn
from .test_reminders import _as, _reminder
from .test_secret_key_change import NEW_KEY, OTHER_KEY, _app, _rotate
from .test_sharing import People
from .test_sync import _m, _push


class Source:
    """A calendar served over HTTP; its text can change between reads."""

    def __init__(self) -> None:
        self.body = b""
        self.status = 200
        self.etag: str | None = None
        self.reads = 0
        source = self

        class Handler(BaseHTTPRequestHandler):
            def do_GET(self) -> None:
                source.reads += 1
                if source.etag and self.headers.get("If-None-Match") == source.etag:
                    self.send_response(304)
                    self.end_headers()
                    return
                self.send_response(source.status)
                self.send_header("Content-Type", "text/calendar")
                self.send_header("Content-Length", str(len(source.body)))
                if source.etag:
                    self.send_header("ETag", source.etag)
                self.end_headers()
                self.wfile.write(source.body)

            def log_message(self, *args: Any) -> None:
                return

        self.server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.url = f"http://127.0.0.1:{self.server.server_address[1]}/private/abc123/basic.ics"
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()

    def close(self) -> None:
        self.server.shutdown()
        self.server.server_close()


@pytest.fixture
def source() -> Iterator[Source]:
    served = Source()
    yield served
    served.close()


@pytest.fixture
def people(api: TestClient, clean_db: str) -> People:
    return People(api, clean_db)


def _cal(*events: str, name: str = "Work (Zoho)") -> bytes:
    body = "".join(events)
    return (
        f"BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:test\r\nX-WR-CALNAME:{name}\r\n{body}END:VCALENDAR\r\n"
    ).encode()


def _ev(uid: str, title: str, day: str, *lines: str) -> str:
    extra = "".join(f"{line}\r\n" for line in lines)
    return (
        f"BEGIN:VEVENT\r\nUID:{uid}\r\nSUMMARY:{title}\r\n"
        f"DTSTART:{day}T090000Z\r\nDTEND:{day}T100000Z\r\n{extra}END:VEVENT\r\n"
    )


def _subscribe(people: People, headers: dict[str, str], url: str, **body: Any) -> Any:
    return people.api.post("/api/v1/calendar-subscriptions", json={"url": url, **body}, headers=headers)


def _events(people: People, calendar: str) -> list[tuple[Any, ...]]:
    return _as(
        people,
        "ada",
        "SELECT i.title, e.start_date::text, e.rrule FROM item i JOIN event e ON e.id = i.id "
        "WHERE i.container_id = %s AND i.deleted_at IS NULL ORDER BY e.start_date, i.title",
        calendar,
    )


def _ids(people: People, calendar: str) -> dict[str, str]:
    rows = _as(
        people,
        "ada",
        "SELECT i.title, i.id::text FROM item i WHERE i.container_id = %s AND i.deleted_at IS NULL",
        calendar,
    )
    return {title: item_id for title, item_id in rows}


def _refresh(people: People, headers: dict[str, str], subscription: str) -> Any:
    _push_back(people, subscription)
    return people.api.post(f"/api/v1/calendar-subscriptions/{subscription}/refresh", headers=headers)


def _push_back(people: People, subscription: str) -> None:
    """Make the last read look older than the one-minute gap of "Refresh now" (owner role: test set-up only)."""
    with psycopg.connect(_dsn(people.db_url), autocommit=True) as conn:
        conn.execute("SELECT set_config('app.user_id', %s, false)", (people.ids["ada"],))
        conn.execute(
            "UPDATE calendar_subscription SET last_attempt_at = last_attempt_at - interval '2 minutes' WHERE id = %s",
            (subscription,),
        )


@pytest.mark.db
def test_subscribing_reads_the_link_and_makes_a_read_only_calendar(people: People, source: Source) -> None:
    ada = people.as_("ada")
    source.body = _cal(
        _ev("a", "Standup", "20270104", "RRULE:FREQ=WEEKLY;BYDAY=MO;COUNT=4"),
        _ev("b", "Review", "20270105"),
    )
    response = _subscribe(people, ada, source.url)
    assert response.status_code == 201, response.text
    result = response.json()
    subscription = result["subscription"]
    assert result["report"]["added"] == 2
    assert subscription["host"] == "127.0.0.1" and subscription["interval_minutes"] == 60
    assert "url" not in subscription and source.url not in response.text
    calendar = subscription["calendar_id"]
    assert _as(
        people, "ada", "SELECT name, is_subscription, is_default FROM calendar WHERE id = %s", calendar
    ) == [("Work (Zoho)", True, False)]
    assert _events(people, calendar) == [
        ("Standup", "2027-01-04", "FREQ=WEEKLY;BYDAY=MO;COUNT=4"),
        ("Review", "2027-01-05", None),
    ]
    stored = _as(people, "ada", "SELECT url_enc, url_host FROM calendar_subscription")
    assert stored[0][1] == "127.0.0.1" and "abc123" not in stored[0][0]

    # Read-only for its owner too: a new event, a change, a delete; not the default calendar either.
    review = _ids(people, calendar)["Review"]
    results = _push(
        people.api,
        ada,
        _m(
            "item",
            str(uuid.uuid7()),
            "create",
            data={
                "kind": "event",
                "container_kind": "calendar",
                "container_id": calendar,
                "title": "Mine",
                "all_day": True,
                "start_date": "2027-01-06",
                "end_date": "2027-01-06",
            },
        ),
        _m("item", review, "update", base={"title": "Review"}, data={"title": "Changed"}),
        _m("item", review, "delete"),
        _m("calendar", calendar, "update", base={"is_default": False}, data={"is_default": True}),
    )
    assert [r["status"] for r in results] == ["rejected"] * 4, results
    assert {r["problem"]["status"] for r in results} == {409}

    # A personal reminder is allowed (viewing is enough), renaming the calendar too.
    assert _reminder(people, ada, review, offset_minutes=10)["status"] == "applied"
    renamed = _push(
        people.api,
        ada,
        _m("calendar", calendar, "update", base={"name": "Work (Zoho)"}, data={"name": "Work"}),
    )
    assert renamed[0]["status"] == "applied"

    listed = people.api.get("/api/v1/calendar-subscriptions", headers=ada).json()
    assert listed["enabled"] is True and listed["intervals"] == [15, 60, 360, 1440] and listed["max"] == 20
    assert [s["calendar_id"] for s in listed["subscriptions"]] == [calendar]


@pytest.mark.db
def test_a_refresh_follows_the_source(people: People, source: Source) -> None:
    ada = people.as_("ada")
    source.body = _cal(
        _ev("a", "Standup", "20270104", "RRULE:FREQ=WEEKLY;BYDAY=MO;COUNT=4"),
        _ev("b", "Review", "20270105"),
        _ev("c", "Lunch", "20270106"),
    )
    created = _subscribe(people, ada, source.url, name="Team").json()
    subscription, calendar = created["subscription"]["id"], created["subscription"]["calendar_id"]
    before = _ids(people, calendar)
    reminder = _reminder(people, ada, before["Review"], offset_minutes=10)

    # Unchanged: nothing is written.
    same = _refresh(people, ada, subscription).json()
    assert same["report"] == {
        "added": 0,
        "changed": 0,
        "removed": 0,
        "unchanged": False,
        "skipped": 0,
        "skipped_events": [],
    }
    assert _ids(people, calendar) == before

    # Review moved (changed in place: its id and its reminder stay), the series changed (made again), Lunch gone,
    # Party new.
    source.body = _cal(
        _ev("a", "Standup", "20270104", "RRULE:FREQ=WEEKLY;BYDAY=MO;COUNT=6"),
        _ev("b", "Review", "20270107"),
        _ev("d", "Party", "20270108"),
    )
    report = _refresh(people, ada, subscription).json()["report"]
    assert (report["added"], report["changed"], report["removed"]) == (1, 2, 1)
    after = _ids(people, calendar)
    assert after["Review"] == before["Review"] and after["Standup"] != before["Standup"]
    assert _events(people, calendar) == [
        ("Standup", "2027-01-04", "FREQ=WEEKLY;BYDAY=MO;COUNT=6"),
        ("Review", "2027-01-07", None),
        ("Party", "2027-01-08", None),
    ]
    assert _as(people, "ada", "SELECT deleted_at IS NULL FROM reminder WHERE id = %s", reminder["id"]) == [
        (True,)
    ]
    # Gone from the source: in the trash (soft), not removed.
    assert _as(people, "ada", "SELECT deleted_at IS NOT NULL FROM item WHERE id = %s", before["Lunch"]) == [
        (True,)
    ]

    # "Not modified": nothing read, nothing written.
    source.etag = '"v3"'
    _refresh(people, ada, subscription)
    reads = source.reads
    again = _refresh(people, ada, subscription).json()
    assert again["report"]["unchanged"] is True and source.reads == reads + 1

    # Too soon after the last read.
    too_soon = people.api.post(f"/api/v1/calendar-subscriptions/{subscription}/refresh", headers=ada)
    assert too_soon.status_code == 429


@pytest.mark.db
def test_bad_links_limits_interval_and_sharing(people: People, source: Source) -> None:
    ada = people.as_("ada")
    for url, code in (
        ("ftp://example.org/a.ics", "scheme"),
        ("https://user:pass@example.org/a.ics", "credentials"),
    ):
        refused = _subscribe(people, ada, url)
        assert refused.status_code == 422 and refused.json()["errors"][0]["code"] == code
    source.status = 404
    assert _subscribe(people, ada, source.url).json()["errors"][0]["code"] == "not_found"
    source.status, source.body = 200, b"<html>not a calendar</html>"
    assert _subscribe(people, ada, source.url).json()["errors"][0]["code"] == "not_calendar"
    assert _as(people, "ada", "SELECT count(*) FROM calendar WHERE is_subscription") == [(0,)]
    source.body = _cal(_ev("a", "One", "20270104"))
    assert _subscribe(people, ada, source.url, interval_minutes=5).status_code == 422

    created = _subscribe(people, ada, source.url, interval_minutes=15).json()["subscription"]
    changed = people.api.patch(
        f"/api/v1/calendar-subscriptions/{created['id']}", json={"interval_minutes": 1440}, headers=ada
    )
    assert changed.status_code == 200 and changed.json()["subscription"]["interval_minutes"] == 1440

    # Shared for viewing only; the viewer cannot write either.
    people.calendar = created["calendar_id"]
    edit = people.share(ada, "bob@example.org", "edit")
    assert edit.status_code == 422 and edit.json()["errors"][0]["code"] == "subscription"
    view = people.share(ada, "bob@example.org", "view")
    assert view.status_code == 201, view.text
    bob = people.as_("bob")
    assert people.api.get("/api/v1/calendar-subscriptions", headers=bob).json()["subscriptions"] == []
    assert (
        people.api.post(f"/api/v1/calendar-subscriptions/{created['id']}/refresh", headers=bob).status_code
        == 404
    )


@pytest.mark.db
def test_at_most_twenty_and_turned_off(people: People, source: Source, clean_db: str, mail_dir: Any) -> None:
    ada = people.as_("ada")
    source.body = _cal(_ev("a", "One", "20270104"))
    for _ in range(20):
        assert _subscribe(people, ada, source.url).status_code == 201
    over = _subscribe(people, ada, source.url)
    assert over.status_code == 409

    from haalendar.main import create_app

    # Turned off by the operator (demo mode turns it off the same way: subscriptions.enabled).
    app = create_app(make_settings(database_url=clean_db, mail_dir=str(mail_dir), ics_subscriptions="false"))
    with TestClient(app, base_url="https://testserver", raise_server_exceptions=False) as demo:
        status, body = login(demo, "ada@example.org")
        assert status == 200
        headers = {"X-CSRF-Token": str(body["csrf_token"])}
        assert demo.get("/api/v1/calendar-subscriptions", headers=headers).json()["enabled"] is False
        assert (
            demo.post("/api/v1/calendar-subscriptions", json={"url": source.url}, headers=headers).status_code
            == 409
        )


def _round(people: People, at: datetime) -> dict[str, int]:
    engine = create_engine(make_settings(database_url=people.db_url))

    async def go() -> dict[str, int]:
        try:
            return await refresh_due(create_session_factory(engine), make_settings(), now=at)
        finally:
            await engine.dispose()

    return asyncio.run(go())


@pytest.mark.db
def test_the_worker_reads_links_when_due_and_waits_longer_after_errors(
    people: People, source: Source
) -> None:
    ada = people.as_("ada")
    source.body = _cal(_ev("a", "One", "20270104"))
    created = _subscribe(people, ada, source.url, interval_minutes=15).json()["subscription"]
    now = datetime.now(UTC)
    assert _round(people, now) == {}  # not due yet
    source.body = _cal(_ev("a", "One", "20270104"), _ev("b", "Two", "20270105"))
    assert _round(people, now + timedelta(minutes=16)) == {"refreshed": 1}
    assert [title for title, *_ in _events(people, created["calendar_id"])] == ["One", "Two"]

    source.status = 500
    later = now + timedelta(minutes=40)
    assert _round(people, later) == {"failed": 1}
    state = _as(
        people,
        "ada",
        "SELECT last_error, failures, next_at FROM calendar_subscription WHERE id = %s",
        created["id"],
    )[0]
    assert state[0] == "http" and state[1] == 1 and state[2] == later + timedelta(minutes=15)
    assert _round(people, later + timedelta(minutes=16)) == {"failed": 1}
    state = _as(
        people, "ada", "SELECT failures, next_at FROM calendar_subscription WHERE id = %s", created["id"]
    )[0]
    assert state == (2, later + timedelta(minutes=16) + timedelta(minutes=60))
    assert [title for title, *_ in _events(people, created["calendar_id"])] == [
        "One",
        "Two",
    ]  # kept on errors

    # An archived calendar is not read.
    _push(
        people.api,
        ada,
        _m(
            "calendar",
            created["calendar_id"],
            "update",
            base={"archived_at": None},
            data={"archived_at": now.isoformat()},
        ),
    )
    assert _round(people, later + timedelta(days=1)) == {}


def test_demo_mode_turns_subscriptions_off() -> None:
    from haalendar.planning.subscriptions import enabled, intervals

    assert enabled(make_settings()) is True
    assert enabled(make_settings(demo_mode="true")) is False
    assert enabled(make_settings(ics_subscriptions="false")) is False
    assert intervals(make_settings(ics_subscription_min_minutes="5")) == [5, 15, 60, 360, 1440]
    assert intervals(make_settings(ics_subscription_min_minutes="120")) == [120, 360, 1440]


@pytest.mark.db
def test_a_new_secret_key_keeps_the_links(
    people: People, source: Source, clean_db: str, owner_db_url: str, mail_dir: Any
) -> None:
    ada = people.as_("ada")
    source.body = _cal(_ev("a", "One", "20270104"))
    created = _subscribe(people, ada, source.url).json()["subscription"]
    assert _rotate(owner_db_url, [NEW_KEY, DEV_SECRET_KEY]).reencrypted == 1
    _push_back(people, created["id"])
    with _app(people.api, clean_db, mail_dir, secret_key=NEW_KEY) as new:
        read = new.post(f"/api/v1/calendar-subscriptions/{created['id']}/refresh", headers=ada).json()
        assert read["report"] is not None and read["subscription"]["last_error"] is None
    # A key that opens nothing: the refresh says so, the calendar keeps its events.
    assert _rotate(owner_db_url, [OTHER_KEY]).unreadable_subscriptions == 1
    _push_back(people, created["id"])
    with _app(people.api, clean_db, mail_dir, secret_key=OTHER_KEY) as other:
        read = other.post(f"/api/v1/calendar-subscriptions/{created['id']}/refresh", headers=ada).json()
        assert read["report"] is None and read["subscription"]["last_error"] == "unreadable"
    assert [title for title, *_ in _events(people, created["calendar_id"])] == ["One"]
