"""The secrets in the database after a change of HAALENDAR_SECRET_KEY (`haalendar-rotate-secrets`, run by `migrate`).

+++===+++ 2026-11-28 — Hasan Alizada — HAAL-198 (D-131). On every start, after the migrations, as the owner role:
- a two-factor secret (active or being set up) or the push key that only HAALENDAR_SECRET_KEY_PREVIOUS opens is
  encrypted again with HAALENDAR_SECRET_KEY, so the previous key can be removed from .env afterwards;
- a two-factor secret no key opens stays as it is: its user signs in with a recovery code and sets two-factor sign-in
  up again (accounts.service); a pending one is cleared (the setup is started again);
- a push key no key opens is replaced by a new key pair and the browsers subscribed with the old one are revoked
  (`key_changed`, soft): pushes signed with the new key would not reach them; each subscribes again when its user turns
  notifications on.
Nothing is done (and nothing is logged but the summary) when every secret opens with the current key. Ids and counts
only in the log, never a secret.
"""

from __future__ import annotations

import sys
from dataclasses import dataclass, field

import psycopg
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ec
from sqlalchemy.engine import make_url

from haalendar.accounts import crypto
from haalendar.config import Settings, load_settings
from haalendar.logging import configure_logging, get_logger
from haalendar.push import webpush

log = get_logger(__name__)


@dataclass
class Rotation:
    """What was done: secrets encrypted again, unreadable ones, and whether the push key was replaced."""

    reencrypted: int = 0
    unreadable_totp: list[str] = field(default_factory=list)
    pending_cleared: int = 0
    push_key: str = "unchanged"  # unchanged | reencrypted | replaced | none
    subscriptions_revoked: int = 0
    unreadable_feeds: int = 0
    unreadable_subscriptions: int = 0


def _new_push_key(current: str) -> tuple[str, str]:
    private = ec.generate_private_key(ec.SECP256R1())
    pem = private.private_bytes(
        serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()
    ).decode("ascii")
    return webpush.b64url(webpush.public_bytes(private.public_key())), crypto.encrypt_secret(pem, current)


def rotate(conn: psycopg.Connection, keys: list[str]) -> Rotation:
    """Brings every stored secret to the current key (`keys[0]`); one transaction."""
    current = keys[0]
    done = Rotation()
    with conn.transaction():
        users = conn.execute(
            "SELECT id, totp_secret_enc, totp_pending_secret_enc FROM user_account "
            "WHERE totp_secret_enc IS NOT NULL OR totp_pending_secret_enc IS NOT NULL"
        ).fetchall()
        for user_id, active, pending in users:
            if active is not None:
                try:
                    plain, index = crypto.read_secret(active, keys)
                except crypto.UnreadableSecretError:
                    done.unreadable_totp.append(str(user_id))
                else:
                    if index > 0:
                        conn.execute(
                            "UPDATE user_account SET totp_secret_enc = %s WHERE id = %s",
                            (crypto.encrypt_secret(plain, current), user_id),
                        )
                        done.reencrypted += 1
            if pending is not None:
                try:
                    plain, index = crypto.read_secret(pending, keys)
                except crypto.UnreadableSecretError:
                    conn.execute(
                        "UPDATE user_account SET totp_pending_secret_enc = NULL WHERE id = %s", (user_id,)
                    )
                    done.pending_cleared += 1
                else:
                    if index > 0:
                        conn.execute(
                            "UPDATE user_account SET totp_pending_secret_enc = %s WHERE id = %s",
                            (crypto.encrypt_secret(plain, current), user_id),
                        )
                        done.reencrypted += 1
        # +++===+++ 2026-12-06 15:00 +04 — Hasan Alizada — HAAL-240. The tokens of the subscription links: encrypted
        # again like the two-factor secrets; one no key opens stays (its link works, a new link shows an address).
        feeds = conn.execute(
            "SELECT id, token_enc FROM calendar_feed WHERE revoked_at IS NULL AND token_enc IS NOT NULL"
        ).fetchall()
        for feed_id, stored in feeds:
            try:
                plain, index = crypto.read_secret(stored, keys)
            except crypto.UnreadableSecretError:
                done.unreadable_feeds += 1
            else:
                if index > 0:
                    conn.execute(
                        "UPDATE calendar_feed SET token_enc = %s WHERE id = %s",
                        (crypto.encrypt_secret(plain, current), feed_id),
                    )
                    done.reencrypted += 1
        # +++===+++ 2026-12-19 — Hasan Alizada — HAAL-269 (D-163). The links of subscribed calendars, the same way; one no
        # key opens stays (its refresh fails with "unreadable" until its owner gives the link again).
        links = conn.execute("SELECT id, url_enc FROM calendar_subscription").fetchall()
        for link_id, stored in links:
            try:
                plain, index = crypto.read_secret(stored, keys)
            except crypto.UnreadableSecretError:
                done.unreadable_subscriptions += 1
            else:
                if index > 0:
                    conn.execute(
                        "UPDATE calendar_subscription SET url_enc = %s WHERE id = %s",
                        (crypto.encrypt_secret(plain, current), link_id),
                    )
                    done.reencrypted += 1
        row = conn.execute("SELECT private_key_enc FROM push_key WHERE id = 1").fetchone()
        if row is None:
            done.push_key = "none"
        else:
            try:
                plain, index = crypto.read_secret(row[0], keys)
            except crypto.UnreadableSecretError:
                public, private_enc = _new_push_key(current)
                conn.execute(
                    "UPDATE push_key SET public_key = %s, private_key_enc = %s WHERE id = 1",
                    (public, private_enc),
                )
                revoked = conn.execute(
                    "UPDATE push_subscription SET revoked_at = now(), revoke_reason = 'key_changed' "
                    "WHERE revoked_at IS NULL"
                )
                done.push_key = "replaced"
                done.subscriptions_revoked = revoked.rowcount
            else:
                if index > 0:
                    conn.execute(
                        "UPDATE push_key SET private_key_enc = %s WHERE id = 1",
                        (crypto.encrypt_secret(plain, current),),
                    )
                    done.push_key = "reencrypted"
    return done


def run(settings: Settings) -> Rotation:
    owner = make_url(settings.migration_database_url.get_secret_value())
    with psycopg.connect(owner.set(drivername="postgresql").render_as_string(hide_password=False)) as conn:
        done = rotate(conn, settings.secret_keys)
    if done.unreadable_totp:
        log.warning("totp_secrets_unreadable", users=done.unreadable_totp)
    if done.push_key == "replaced":
        log.warning("push_key_replaced", subscriptions_revoked=done.subscriptions_revoked)
    log.info(
        "secrets_rotation_done",
        reencrypted=done.reencrypted,
        two_factor_unreadable=len(done.unreadable_totp),
        feeds_unreadable=done.unreadable_feeds,
        subscriptions_unreadable=done.unreadable_subscriptions,
        pending_cleared=done.pending_cleared,
        push_key=done.push_key,
        previous_key=len(settings.secret_keys) > 1,
    )
    return done


def main() -> None:
    settings = load_settings()
    configure_logging(settings)
    try:
        run(settings)
    except psycopg.Error as exc:
        log.error("secrets_rotation_failed", error_type=type(exc).__name__)
        sys.exit(1)


if __name__ == "__main__":
    main()
