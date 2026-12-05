"""The server's own texts in the user's language (D-147): complete catalogs, e-mails and reminder pushes in the language
of the profile, the language kept at sign-up and in the profile.

+++===+++ 2026-12-05 12:00 +04 — Hasan Alizada — HAAL-232. A catalog that misses a key or changes a field fails here,
so a new text in English cannot ship without its translations. The behaviour is checked with a made-up language
"xx" put in place for the test: the real languages join in HAAL-233…235.
"""

from __future__ import annotations

import json
import string
import uuid
from datetime import UTC, date, datetime, time
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from haalendar import texts
from haalendar.planning.reminders import push_message

from .account_helpers import create_user, mails, register, sql
from .test_admin_users import _admin, _smtp_client

MERGE = "application/merge-patch+json"


def _fields(template: str) -> set[str]:
    return {name for _, name, _, _ in string.Formatter().parse(template) if name is not None}


def _catalog(path: Path) -> dict[str, str]:
    data: dict[str, str] = json.loads(path.read_text(encoding="utf-8"))
    return data


def test_every_language_has_a_complete_catalog_and_no_other_exists() -> None:
    files = {path.stem: path for path in texts.CATALOGS.glob("*.json")}
    assert sorted(files) == sorted(texts.LANGUAGES)
    source = _catalog(files[texts.DEFAULT])
    for language, path in files.items():
        catalog = _catalog(path)
        assert sorted(catalog) == sorted(source), language
        for key, value in catalog.items():
            assert value.strip(), (language, key)
            assert _fields(value) == _fields(source[key]), (language, key)
        assert len(catalog["date.weekdays_short"].split()) == 7, language
        assert len(catalog["date.months_short"].split()) == 12, language


def test_english_dates_and_clock() -> None:
    assert texts.short_day("en", date(2026, 12, 7)) == "Mon, Dec 7"
    assert texts.clock("en", time(14, 5), twelve_hours=False) == "14:05"
    assert texts.clock("en", time(0, 5), twelve_hours=True) == "12:05 AM"
    assert texts.clock("en", time(14, 5), twelve_hours=True) == "2:05 PM"


def test_an_unknown_language_falls_back_to_english() -> None:
    assert texts.language_of("de") == "en" and texts.language_of(None) == "en"
    assert texts.text("de", "push.today") == "Today"


XX = {
    **_catalog(texts.CATALOGS / "en.json"),
    "mail.password_reset.subject": "XX reset",
    "mail.password_reset.body": "XX {name} {link}",
    "mail.invite.subject": "XX invited",
    "mail.invite.body": "XX {admin} {link}",
    "push.reminder.title": "XX: {title}",
    "push.today": "XX-today",
    "date.weekdays_short": "w1 w2 w3 w4 w5 w6 w7",
    "date.months_short": "m1 m2 m3 m4 m5 m6 m7 m8 m9 m10 m11 m12",
    "date.short_day": "{day} {month} ({weekday})",
}


@pytest.fixture
def xx(monkeypatch: pytest.MonkeyPatch) -> None:
    """A second language for the test; the API still accepts only the real ones (the contract's enum)."""
    real = texts.catalog
    monkeypatch.setattr(texts, "LANGUAGES", (*texts.LANGUAGES, "xx"))
    monkeypatch.setattr(texts, "catalog", lambda language: XX if language == "xx" else real(language))


def test_a_reminder_push_speaks_the_owner_language(xx: None) -> None:
    payload = {
        "reminder_id": str(uuid.uuid7()),
        "item_id": "n1",
        "kind": "note",
        "title": "Shopping",
        "fire_at": "2026-12-07T08:00:00+00:00",
        "late": False,
    }
    today = push_message(payload, uuid.uuid7(), "UTC", False, datetime(2026, 12, 7, 7, tzinfo=UTC), "xx")
    assert (today["title"], today["body"]) == ("XX: Shopping", "XX-today, 08:00")
    later = push_message(payload, uuid.uuid7(), "UTC", False, datetime(2026, 12, 1, tzinfo=UTC), "xx")
    assert later["body"] == "7 m12 (w1), 08:00"


@pytest.mark.db
def test_e_mails_speak_the_profile_language(api: TestClient, clean_db: str, mail_dir: Path, xx: None) -> None:
    create_user(api, clean_db, "ada@example.org", role="admin")
    sql(clean_db, "UPDATE user_account SET locale = 'xx' WHERE email = 'ada@example.org'")
    assert (
        api.post("/api/v1/auth/password-reset/request", json={"email": "ada@example.org"}).status_code == 202
    )
    reset = mails(mail_dir)[-1]
    assert reset["Subject"] == "XX reset"
    body = reset.get_payload(decode=True)
    assert isinstance(body, bytes) and body.decode().startswith("XX Test User http")


@pytest.mark.db
def test_an_invitation_speaks_the_inviting_administrator_language(
    clean_db: str, mail_dir: Path, monkeypatch: pytest.MonkeyPatch, xx: None
) -> None:
    # The invited person has no profile yet.
    with _smtp_client(clean_db, mail_dir, monkeypatch) as api:
        headers = _admin(api, clean_db)
        sql(clean_db, "UPDATE user_account SET locale = 'xx' WHERE role = 'admin'")
        sent = api.post("/api/v1/admin/invites", json={"email": "bo@example.org"}, headers=headers)
        assert sent.status_code == 201 and sent.json()["delivery"] == "email"
        invitation = mails(mail_dir)[-1]
        assert invitation["To"] == "bo@example.org" and invitation["Subject"] == "XX invited"


@pytest.mark.db
def test_the_language_is_kept_at_sign_up_and_in_the_profile(api: TestClient, clean_db: str) -> None:
    sql(clean_db, "UPDATE instance_settings SET registration_mode = 'open'")
    assert register(api, "cy@example.org", locale="en") == 202
    assert sql(clean_db, "SELECT locale FROM user_account WHERE email = 'cy@example.org'") == [("en",)]
    assert register(api, "di@example.org", locale="de") == 422
