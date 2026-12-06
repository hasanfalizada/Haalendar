"""Subscription links of calendars (FR-CAL-37, D-154).

+++===+++ 2026-12-06 15:10 +04 — Hasan Alizada — HAAL-240. The owner of a link turns it on, copies it again, replaces
and turns it off; the feed is read without signing in, holds the events of the last year and every series, and stops
at once when the link is replaced or off, or when its owner can no longer read the calendar. The token is stored only
as its hash and encrypted, and is never logged.
"""

from __future__ import annotations

import uuid
from datetime import date
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from haalendar.config import DEV_SECRET_KEY

from .account_helpers import sql
from .test_secret_key_change import NEW_KEY, OTHER_KEY, _app, _rotate
from .test_sharing import People
from .test_sync import _m, _push


@pytest.fixture
def people(api: TestClient, clean_db: str) -> People:
    return People(api, clean_db)


def _feed(people: People, headers: dict[str, str], calendar: str, method: str = "get") -> dict[str, object]:
    response = people.api.request(method.upper(), f"/api/v1/calendars/{calendar}/feed", headers=headers)
    assert response.status_code == 200, response.text
    body: dict[str, object] = response.json()
    return body


def _public(people: People, url: str) -> tuple[int, str]:
    """GET the feed as a calendar app does: no session cookie."""
    path = url.split("://", 1)[1].split("/", 1)[1]
    response = TestClient(people.api.app, base_url=str(people.api.base_url)).get("/" + path)
    return response.status_code, response.text


def _event(people: People, headers: dict[str, str], title: str, day: str, rrule: str | None = None) -> None:
    data: dict[str, object] = {
        "kind": "event",
        "container_kind": "calendar",
        "container_id": people.calendar,
        "title": title,
        "all_day": True,
        "start_date": day,
        "end_date": day,
    }
    if rrule:
        data["rrule"] = rrule
    result = _push(people.api, headers, _m("item", str(uuid.uuid7()), "create", data=data))[0]
    assert result["status"] == "applied", result


@pytest.mark.db
def test_a_link_is_turned_on_copied_again_read_replaced_and_turned_off(
    people: People, owner_db_url: str
) -> None:
    ada = people.as_("ada")
    assert _feed(people, ada, people.calendar) == {"active": False}
    today = date.today()
    _event(people, ada, "Last month", today.replace(day=1).isoformat())
    _event(people, ada, "Two years ago", today.replace(year=today.year - 2).isoformat())
    _event(people, ada, "Weekly since long", today.replace(year=today.year - 3).isoformat(), "FREQ=WEEKLY")

    on = _feed(people, ada, people.calendar, "post")
    assert on["active"] is True
    url = str(on["url"])
    assert url.startswith("http://") and "/api/v1/feeds/" in url and url.endswith(".ics")
    assert str(on["webcal_url"]) == "webcal://" + url.split("://", 1)[1]
    assert _feed(people, ada, people.calendar)["url"] == url  # shown again at any time

    status, text = _public(people, url)
    assert status == 200
    assert "X-WR-CALNAME:Family" in text and "REFRESH-INTERVAL;VALUE=DURATION:PT1H" in text
    assert "SUMMARY:Last month" in text and "SUMMARY:Weekly since long" in text
    assert "Two years ago" not in text  # ended more than a year ago

    token = url.rsplit("/", 1)[1].removesuffix(".ics")
    stored = sql(owner_db_url, "SELECT token_hash, token_enc FROM calendar_feed")
    assert len(stored) == 1 and token not in str(stored[0])

    again = _feed(people, ada, people.calendar, "post")
    assert again["url"] != url
    assert _public(people, url)[0] == 404  # the replaced address stops at once
    assert _public(people, str(again["url"]))[0] == 200

    assert people.api.delete(f"/api/v1/calendars/{people.calendar}/feed", headers=ada).status_code == 204
    assert _public(people, str(again["url"]))[0] == 404
    assert _feed(people, ada, people.calendar) == {"active": False}
    assert people.api.delete(f"/api/v1/calendars/{people.calendar}/feed", headers=ada).status_code == 404
    # Soft: every link is kept, turned off.
    assert sql(owner_db_url, "SELECT count(*), count(revoked_at) FROM calendar_feed") == [(2, 2)]


@pytest.mark.db
def test_a_shared_calendar_has_a_link_per_person_that_stops_with_the_share(people: People) -> None:
    ada = people.as_("ada")
    _event(people, ada, "Dinner", date.today().isoformat())
    share = people.share(ada, "bob@example.org", "view")
    assert share.status_code == 201
    bob = people.as_("bob")
    bobs = str(_feed(people, bob, people.calendar, "post")["url"])
    status, text = _public(people, bobs)
    assert status == 200 and "SUMMARY:Dinner" in text

    # Cid cannot see the calendar: no link, the same 404 as for an unknown calendar.
    cid = people.as_("cid")
    assert people.api.post(f"/api/v1/calendars/{people.calendar}/feed", headers=cid).status_code == 404
    assert people.api.get(f"/api/v1/calendars/{uuid.uuid7()}/feed", headers=cid).status_code == 404

    ada = people.as_("ada")
    assert people.api.delete(f"/api/v1/shares/{share.json()['id']}", headers=ada).status_code == 204
    assert _public(people, bobs)[0] == 404  # Bob's link stops with his access


@pytest.mark.db
def test_an_address_that_is_no_link_tells_nothing(people: People) -> None:
    for token in ("x" * 43, "short", "a" * 43 + "%2e%2e"):
        assert people.api.get(f"/api/v1/feeds/{token}.ics").status_code == 404


@pytest.mark.db
def test_the_token_is_never_logged(people: People, capsys: pytest.CaptureFixture[str]) -> None:
    ada = people.as_("ada")
    url = str(_feed(people, ada, people.calendar, "post")["url"])
    assert _public(people, url)[0] == 200
    token = url.rsplit("/", 1)[1].removesuffix(".ics")
    captured = capsys.readouterr()
    assert token not in captured.out + captured.err


@pytest.mark.db
def test_a_new_secret_key_keeps_the_links(
    people: People, clean_db: str, owner_db_url: str, mail_dir: Path
) -> None:
    ada = people.as_("ada")
    url = str(_feed(people, ada, people.calendar, "post")["url"])
    # With the previous key the address is still shown, and `migrate` encrypts the token again.
    with _app(people.api, clean_db, mail_dir, secret_key=NEW_KEY, secret_key_previous=DEV_SECRET_KEY) as both:
        assert both.get(f"/api/v1/calendars/{people.calendar}/feed", headers=ada).json()["url"] == url
    assert _rotate(owner_db_url, [NEW_KEY, DEV_SECRET_KEY]).reencrypted == 1
    with _app(people.api, clean_db, mail_dir, secret_key=NEW_KEY) as new:
        assert new.get(f"/api/v1/calendars/{people.calendar}/feed", headers=ada).json()["url"] == url
    # A key that opens nothing: the link works on (found by its hash), its address is not shown any more.
    with _app(people.api, clean_db, mail_dir, secret_key=OTHER_KEY) as other:
        shown = other.get(f"/api/v1/calendars/{people.calendar}/feed", headers=ada).json()
        assert shown["active"] is True and "url" not in shown
    assert _rotate(owner_db_url, [OTHER_KEY]).unreadable_feeds == 1
    assert _public(people, url)[0] == 200
