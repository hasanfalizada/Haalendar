"""A change of HAALENDAR_SECRET_KEY (HAAL-198, D-131): with HAALENDAR_SECRET_KEY_PREVIOUS the secrets are read with the
earlier key and `haalendar-rotate-secrets` (run by `migrate`) encrypts them again with the new one; without it, a
two-factor sign-in says to use a recovery code (409, not a 500 and not a failed attempt), the account may turn
two-factor sign-in off (an administrator too) and set it up again, and the push key is replaced with the browsers
revoked (`key_changed`). Marker `db` except the key helpers and the settings.

+++===+++ 2026-11-28 — Hasan Alizada — HAAL-198.
"""

from __future__ import annotations

import tempfile
from collections.abc import Iterator
from pathlib import Path

import psycopg
import pyotp
import pytest
from fastapi.testclient import TestClient
from sqlalchemy.engine import make_url

from haalendar.accounts import crypto, rotation
from haalendar.accounts.rotation import Rotation, rotate
from haalendar.config import DEV_SECRET_KEY, load_settings
from haalendar.logging import _is_sensitive
from haalendar.main import create_app

from .account_helpers import PASSWORD, create_user, login, sql, sql_maintenance
from .conftest import make_settings
from .test_login_protection import _csrf, _enable_totp, _login_full, _next_code
from .test_push import Browser

NEW_KEY = "n" * 40
OTHER_KEY = "o" * 40


def test_a_secret_opens_with_the_current_or_the_previous_key() -> None:
    stored = crypto.encrypt_secret("JBSWY3DPEHPK3PXP", DEV_SECRET_KEY)
    assert crypto.read_secret(stored, [DEV_SECRET_KEY]) == ("JBSWY3DPEHPK3PXP", 0)
    assert crypto.read_secret(stored, [NEW_KEY, DEV_SECRET_KEY]) == ("JBSWY3DPEHPK3PXP", 1)
    with pytest.raises(crypto.UnreadableSecretError):
        crypto.read_secret(stored, [NEW_KEY, OTHER_KEY])
    with pytest.raises(crypto.UnreadableSecretError):
        crypto.read_secret("v9:whatever", [DEV_SECRET_KEY])


def test_the_previous_key_is_optional_and_never_the_current_one() -> None:
    assert make_settings().secret_keys == [DEV_SECRET_KEY]
    assert make_settings(secret_key=NEW_KEY, secret_key_previous=OTHER_KEY).secret_keys == [
        NEW_KEY,
        OTHER_KEY,
    ]
    production = {
        "HAALENDAR_ENV": "production",
        "HAALENDAR_SECRET_KEY": NEW_KEY,
        "HAALENDAR_PUBLIC_URL": "https://cal.example.org",
        "HAALENDAR_DATABASE_URL": "postgresql+psycopg://app:pw@db/haalendar",
        "HAALENDAR_STORAGE_DIR": str(Path(tempfile.gettempdir()) / "haalendar-test-storage"),
    }
    assert load_settings(production).secret_keys == [NEW_KEY]
    for previous in (NEW_KEY, "short"):
        with pytest.raises(ValueError, match="HAALENDAR_SECRET_KEY_PREVIOUS"):
            load_settings({**production, "HAALENDAR_SECRET_KEY_PREVIOUS": previous})


@pytest.fixture
def no_push(owner_db_url: str) -> Iterator[None]:
    """The push key and subscriptions belong to the whole database: none before, none left for the other tests."""
    sql_maintenance(owner_db_url, "DELETE FROM push_subscription")
    sql_maintenance(owner_db_url, "DELETE FROM push_key")
    yield
    sql_maintenance(owner_db_url, "DELETE FROM push_subscription")
    sql_maintenance(owner_db_url, "DELETE FROM push_key")


def _app(api: TestClient, clean_db: str, mail_dir: Path, **keys: str) -> TestClient:
    """The same installation started with other keys; the browser of `api` (its session cookie) carries over."""
    app = create_app(make_settings(database_url=clean_db, mail_dir=str(mail_dir), **keys))
    client = TestClient(app, base_url="https://testserver", raise_server_exceptions=False)
    client.cookies.update(api.cookies)
    return client


def _rotate(owner_db_url: str, keys: list[str]) -> Rotation:
    url = make_url(owner_db_url).set(drivername="postgresql").render_as_string(hide_password=False)
    with psycopg.connect(url) as conn:
        return rotate(conn, keys)


@pytest.mark.db
def test_a_change_with_the_previous_key_keeps_two_factor_and_push(
    api: TestClient, clean_db: str, owner_db_url: str, mail_dir: Path, no_push: None
) -> None:
    create_user(api, clean_db, "ida@example.org")
    _, body = login(api, "ida@example.org")
    headers = _csrf(body)
    totp, _ = _enable_totp(api, headers)
    old_public = api.get("/api/v1/push/vapid-public-key", headers=headers).json()["public_key"]
    before = sql(clean_db, "SELECT private_key_enc FROM push_key")[0][0]

    # The new key with the previous one: everything is read at once, before `migrate` has run.
    with _app(api, clean_db, mail_dir, secret_key=NEW_KEY, secret_key_previous=DEV_SECRET_KEY) as both:
        assert _login_full(both, "ida@example.org", totp_code=_next_code(totp))[0] == 200
        assert both.get("/api/v1/push/vapid-public-key", headers=headers).json()["public_key"] == old_public

    done = _rotate(owner_db_url, [NEW_KEY, DEV_SECRET_KEY])
    assert (done.reencrypted, done.push_key, done.unreadable_totp) == (1, "reencrypted", [])
    stored = sql(clean_db, "SELECT totp_secret_enc FROM user_account WHERE email = 'ida@example.org'")[0][0]
    assert crypto.read_secret(str(stored), [NEW_KEY])[0] == totp.secret
    assert sql(clean_db, "SELECT private_key_enc FROM push_key")[0][0] != before
    assert _rotate(owner_db_url, [NEW_KEY]).reencrypted == 0

    # The previous key removed from .env: the new one alone reads everything.
    sql_maintenance(owner_db_url, "UPDATE user_account SET totp_last_step = NULL")  # the same code once more
    with _app(api, clean_db, mail_dir, secret_key=NEW_KEY) as new:
        assert _login_full(new, "ida@example.org", totp_code=_next_code(totp))[0] == 200
        assert new.get("/api/v1/push/vapid-public-key", headers=headers).json()["public_key"] == old_public


@pytest.mark.db
def test_a_change_without_the_previous_key_falls_back(
    api: TestClient, clean_db: str, owner_db_url: str, mail_dir: Path, no_push: None
) -> None:
    create_user(api, clean_db, "boss@example.org", role="admin")
    sql(clean_db, "UPDATE instance_settings SET require_admin_2fa = true")
    _, body = login(api, "boss@example.org")
    headers = _csrf(body)
    totp, codes = _enable_totp(api, headers)
    old_public = api.get("/api/v1/push/vapid-public-key", headers=headers).json()["public_key"]
    added = api.post(
        "/api/v1/me/push-subscriptions",
        json=Browser().subscription("https://fcm.googleapis.com/fcm/send/boss"),
        headers=headers,
    )
    assert added.status_code == 201

    with _app(api, clean_db, mail_dir, secret_key=NEW_KEY) as new:
        # Before `migrate`: no 500 — the sign-in says what to do, the push key waits.
        status, problem = _login_full(new, "boss@example.org", totp_code=_next_code(totp))
        assert (status, problem["code"]) == (409, "invalid_state")
        assert "recovery codes" in str(problem["detail"])
        failures = sql(
            clean_db, "SELECT failed_login_count FROM user_account WHERE email = 'boss@example.org'"
        )
        assert failures[0][0] == 0
        assert new.get("/api/v1/push/vapid-public-key", headers=headers).status_code == 409

        done = _rotate(owner_db_url, [NEW_KEY])
        assert (done.push_key, done.subscriptions_revoked) == ("replaced", 1)
        assert done.unreadable_totp == [
            str(sql(clean_db, "SELECT id FROM user_account WHERE email = 'boss@example.org'")[0][0])
        ]
        assert sql(owner_db_url, "SELECT revoke_reason FROM push_subscription") == [("key_changed",)]
        replaced = new.get("/api/v1/push/vapid-public-key", headers=headers).json()["public_key"]
        assert replaced != old_public

        # A recovery code signs in; two-factor sign-in goes off (an administrator too) and is set up anew.
        status, signed_in = _login_full(new, "boss@example.org", recovery_code=codes[0])
        assert status == 200
        again = _csrf(signed_in)
        assert new.post("/api/v1/auth/reauth", json={"password": PASSWORD}, headers=again).status_code == 204
        assert new.post("/api/v1/me/totp/disable", headers=again).status_code == 204
        fresh, _ = _enable_totp(new, again)
        assert _login_full(new, "boss@example.org", totp_code=_next_code(fresh))[0] == 200


@pytest.mark.db
def test_a_setup_begun_with_the_old_key_is_started_again(
    api: TestClient, clean_db: str, owner_db_url: str, mail_dir: Path, no_push: None
) -> None:
    create_user(api, clean_db, "jo@example.org")
    _, body = login(api, "jo@example.org")
    headers = _csrf(body)
    secret = api.post("/api/v1/me/totp/setup", headers=headers).json()["secret"]
    with _app(api, clean_db, mail_dir, secret_key=NEW_KEY) as new:
        refused = new.post(
            "/api/v1/me/totp/enable", json={"totp_code": pyotp.TOTP(secret).now()}, headers=headers
        )
        assert (refused.status_code, refused.json()["detail"]) == (409, "Start the setup again")
    done = _rotate(owner_db_url, [NEW_KEY])
    assert done.pending_cleared == 1
    assert sql(
        clean_db, "SELECT totp_pending_secret_enc FROM user_account WHERE email = 'jo@example.org'"
    ) == [(None,)]


def test_the_rotation_log_keeps_its_counts_readable() -> None:
    """The fields of its log lines are not names the log masks (a field with "totp" in it would read [REDACTED])."""
    fields = ["reencrypted", "two_factor_unreadable", "pending_cleared", "push_key", "previous_key"]
    fields += ["subscriptions_revoked", "users"]
    assert not [name for name in fields if _is_sensitive(name)]
    source = Path(rotation.__file__).read_text(encoding="utf-8")
    assert all(f"{name}=" in source for name in fields)
