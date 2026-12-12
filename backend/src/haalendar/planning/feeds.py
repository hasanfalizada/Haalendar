"""Subscription links of calendars (FR-CAL-37, D-154): a calendar read by the phone's own calendar, its widgets and
the watch, without signing in.

+++===+++ 2026-12-06 14:50 +04 — Hasan Alizada — HAAL-240.
- A link belongs to one user and one calendar the user can read (own or shared): at most one is on at a time; turning
  it on again replaces it (the previous address stops at once), turning it off sets `revoked_at` (soft).
- The secret of the address is 256 random bits: the database finds the link by its SHA-256 and keeps the token
  encrypted with HAALENDAR_SECRET_KEY, so its owner can copy the link again at any time (maintainer decision).
- The feed is read as the owner of the link sees the calendar, with the same row-level security and authorization as
  the export: a link whose owner lost access to the calendar (a share revoked, the calendar deleted) answers 404, like
  an address that never existed, so nothing tells a guessed address from a stopped one.
- It holds the events that ended at most a year ago and every repeating series (maintainer decision), and asks calendar
  apps to read it again every hour.
The token is never logged: only ids.
"""

from __future__ import annotations

import re
import uuid
from datetime import UTC, date, datetime, timedelta
from typing import Any

from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from haalendar.accounts import crypto
from haalendar.authz import require
from haalendar.config import Settings
from haalendar.deps import USER_ID_SETTING
from haalendar.errors import ProblemCode, ProblemError
from haalendar.logging import get_logger
from haalendar.planning import ics
from haalendar.planning.ics_service import calendar_events
from haalendar.planning.models import Calendar, CalendarFeed

log = get_logger(__name__)

TOKEN_PATTERN = re.compile(r"^[A-Za-z0-9_-]{43}$")
WINDOW = timedelta(days=365)


def feed_url(settings: Settings, token: str) -> str:
    return f"{settings.public_url.rstrip('/')}/api/v1/feeds/{token}.ics"


def _out(settings: Settings, feed: CalendarFeed | None) -> dict[str, Any]:
    if feed is None:
        return {"active": False}
    out: dict[str, Any] = {"active": True, "created_at": feed.created_at}
    if feed.token_enc is not None:
        try:
            token, _ = crypto.read_secret(feed.token_enc, settings.secret_keys)
        except crypto.UnreadableSecretError:
            return out  # written with a key that is gone: the link works, a new one shows its address again
        url = feed_url(settings, token)
        out["url"] = url
        out["webcal_url"] = "webcal://" + url.split("://", 1)[1]
    return out


async def _active(db: AsyncSession, user_id: uuid.UUID, calendar_id: uuid.UUID) -> CalendarFeed | None:
    found: CalendarFeed | None = await db.scalar(
        select(CalendarFeed).where(
            CalendarFeed.owner_id == user_id,
            CalendarFeed.calendar_id == calendar_id,
            CalendarFeed.revoked_at.is_(None),
        )
    )
    return found


async def get_feed(
    db: AsyncSession, settings: Settings, user_id: uuid.UUID, calendar_id: uuid.UUID
) -> dict[str, Any]:
    await require(db, user_id, "read", "calendar", calendar_id)
    return _out(settings, await _active(db, user_id, calendar_id))


async def create_feed(
    db: AsyncSession, settings: Settings, user_id: uuid.UUID, calendar_id: uuid.UUID
) -> dict[str, Any]:
    await require(db, user_id, "read", "calendar", calendar_id)
    previous = await _active(db, user_id, calendar_id)
    if previous is not None:
        previous.revoked_at = func.now()
        await db.flush()
    token = crypto.new_token()
    feed = CalendarFeed(
        owner_id=user_id,
        calendar_id=calendar_id,
        token_hash=crypto.token_digest(token),
        token_enc=crypto.encrypt_secret(token, settings.secret_keys[0]),
    )
    db.add(feed)
    await db.flush()
    await db.refresh(feed)
    log.info(
        "calendar_feed_created",
        calendar_id=str(calendar_id),
        user_id=str(user_id),
        replaced=previous is not None,
    )
    return _out(settings, feed)


async def revoke_feed(db: AsyncSession, user_id: uuid.UUID, calendar_id: uuid.UUID) -> None:
    await require(db, user_id, "read", "calendar", calendar_id)
    feed = await _active(db, user_id, calendar_id)
    if feed is None:
        raise ProblemError(404, ProblemCode.NOT_FOUND, "The calendar has no subscription link")
    feed.revoked_at = func.now()
    await db.flush()
    log.info("calendar_feed_revoked", calendar_id=str(calendar_id), user_id=str(user_id))


def _gone() -> ProblemError:
    return ProblemError(404, ProblemCode.NOT_FOUND, "Not found")


async def feed_ics(db: AsyncSession, token: str, today: date | None = None) -> str:
    """The .ics text behind a subscription link; 404 for anything but an active link its owner may still read."""
    if not TOKEN_PATTERN.fullmatch(token):
        raise _gone()
    row = (
        await db.execute(
            text("SELECT owner_id, calendar_id FROM haalendar_calendar_feed(:hash)"),
            {"hash": crypto.token_digest(token)},
        )
    ).first()
    if row is None:
        raise _gone()
    owner_id, calendar_id = row
    await db.execute(select(func.set_config(USER_ID_SETTING, str(owner_id), True)))
    try:
        await require(db, owner_id, "read", "calendar", calendar_id)
    except ProblemError:
        log.info("calendar_feed_unreadable", calendar_id=str(calendar_id), user_id=str(owner_id))
        raise _gone() from None
    calendar = await db.get(Calendar, calendar_id)
    if calendar is None:
        raise _gone()
    since = (today or datetime.now(UTC).date()) - WINDOW
    events = await calendar_events(db, calendar_id, since)
    log.info("calendar_feed_read", calendar_id=str(calendar_id), events=len(events))
    return ics.calendar_ics(calendar.name, events, datetime.now(UTC), feed=True)
