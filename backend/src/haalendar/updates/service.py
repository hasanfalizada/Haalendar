"""Each installation checks for a new release (maintainer decision D-144).

+++===+++ 2026-12-04 12:00 +04 — Hasan Alizada — HAAL-227. The worker asks the project's latest release once a day
(and an administrator with "Check now"): one GET of `update_check_url` with a generic User-Agent naming the running
version, nothing else is sent. The answer is GitHub's "latest release" (`tag_name`, `html_url`, `body`); a draft or a
pre-release is never "latest". A newer version than the running one is stored with its page and whether its notes have
a "Security" section, and each active administrator gets one notification of that version. Errors are stored and
logged, never raised to the caller: the app works the same without the check.
"""

from __future__ import annotations

import asyncio
import json
import re
import urllib.error
import urllib.request
import uuid
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from urllib.parse import urlsplit

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from haalendar import __version__
from haalendar.accounts.models import UserAccount
from haalendar.config import Settings
from haalendar.deps import USER_ID_SETTING
from haalendar.logging import get_logger
from haalendar.notifications.service import notify_self
from haalendar.preferences.models import UserSettings
from haalendar.preferences.service import get_settings
from haalendar.updates.models import ReleaseCheck

log = get_logger(__name__)

TIMEOUT_SECONDS = 10
MAX_ANSWER_BYTES = 1_000_000
# "Check now" asks GitHub at most once a minute; a press within it answers the stored result.
CHECK_NOW_INTERVAL = timedelta(minutes=1)
VERSION = re.compile(r"^v?(\d{1,4})\.(\d{1,4})\.(\d{1,4})$")
# A heading named Security in the release notes (Keep a Changelog: "### Security").
SECURITY_SECTION = re.compile(r"^#{1,6}\s*security\b", re.IGNORECASE | re.MULTILINE)
NOTIFICATION_KIND = "update"


class CheckFailed(Exception):
    """The release could not be read; the message is stored and shown to administrators."""


@dataclass(frozen=True)
class Release:
    version: str
    url: str
    security: bool


@dataclass(frozen=True)
class UpdateStatus:
    enabled: bool
    current: str
    latest: str | None
    available: bool
    security: bool
    release_url: str | None
    checked_at: datetime | None
    error: str | None


def parse_version(text: str) -> tuple[int, int, int] | None:
    """(major, minor, patch) of "1.2.3" or "v1.2.3"; None for anything else (a build of a branch, a pre-release)."""
    match = VERSION.match(text.strip())
    return (int(match[1]), int(match[2]), int(match[3])) if match else None


def is_newer(latest: str | None, current: str) -> bool:
    new, now = parse_version(latest or ""), parse_version(current)
    return new is not None and now is not None and new > now


def enabled(settings: Settings) -> bool:
    return settings.update_check and not settings.demo_mode


def parse_release(raw: bytes) -> Release:
    try:
        data = json.loads(raw)
    except ValueError as error:
        raise CheckFailed("The answer is not JSON") from error
    if not isinstance(data, dict):
        raise CheckFailed("The answer is not a release")
    tag, url, body = data.get("tag_name"), data.get("html_url"), data.get("body") or ""
    version = parse_version(tag) if isinstance(tag, str) else None
    if version is None:
        raise CheckFailed("The release has no version number")
    if not isinstance(url, str) or urlsplit(url).scheme != "https" or len(url) > 500:
        raise CheckFailed("The release has no https page")
    return Release(
        version=".".join(str(part) for part in version),
        url=url,
        security=isinstance(body, str) and SECURITY_SECTION.search(body) is not None,
    )


def _get(url: str) -> bytes:
    request = urllib.request.Request(  # noqa: S310 - the scheme is checked in fetch_latest
        url,
        headers={
            "Accept": "application/vnd.github+json",
            "User-Agent": f"Haalendar/{__version__} (update check)",
        },
    )
    with urllib.request.urlopen(request, timeout=TIMEOUT_SECONDS) as answer:  # noqa: S310
        return bytes(answer.read(MAX_ANSWER_BYTES))


async def fetch_latest(settings: Settings) -> Release:
    if urlsplit(settings.update_check_url).scheme not in ("https", "http"):
        raise CheckFailed("The address of the update check is not http(s)")
    try:
        raw = await asyncio.to_thread(_get, settings.update_check_url)
    except urllib.error.HTTPError as error:
        raise CheckFailed(f"The release server answered {error.code}") from error
    except (urllib.error.URLError, TimeoutError, OSError) as error:
        raise CheckFailed("The release server could not be reached") from error
    return parse_release(raw)


async def _row(db: AsyncSession, *, for_update: bool = False) -> ReleaseCheck:
    query = select(ReleaseCheck).where(ReleaseCheck.id == 1)
    if for_update:
        query = query.with_for_update()
    row = (await db.execute(query)).scalar_one_or_none()
    if row is None:
        row = ReleaseCheck(id=1)
        db.add(row)
        await db.flush()
    return row


def to_status(row: ReleaseCheck | None, settings: Settings) -> UpdateStatus:
    latest = row.latest_version if row else None
    available = is_newer(latest, __version__)
    return UpdateStatus(
        enabled=enabled(settings),
        current=__version__,
        latest=latest,
        available=available,
        security=bool(row and row.security and available),
        release_url=row.release_url if row else None,
        checked_at=row.checked_at if row else None,
        error=row.error if row else None,
    )


async def status(db: AsyncSession, settings: Settings) -> UpdateStatus:
    row = (await db.execute(select(ReleaseCheck).where(ReleaseCheck.id == 1))).scalar_one_or_none()
    return to_status(row, settings)


async def _admins(db: AsyncSession) -> list[uuid.UUID]:
    query = select(UserAccount.id).where(UserAccount.role == "admin", UserAccount.deactivated_at.is_(None))
    return list((await db.execute(query)).scalars())


async def check(
    factory: async_sessionmaker[AsyncSession], settings: Settings, *, now: datetime | None = None
) -> UpdateStatus:
    """One check: ask, store, tell the administrators of a newer version once. Never raises for a failed request."""
    at = now or datetime.now(UTC)
    if not enabled(settings):
        async with factory() as db:
            return await status(db, settings)
    error: str | None = None
    release: Release | None = None
    try:
        release = await fetch_latest(settings)
    except CheckFailed as failed:
        error = str(failed)
        log.warning("update_check_failed", error=error)
    async with factory() as db, db.begin():
        row = await _row(db, for_update=True)
        row.checked_at = at
        row.error = error
        if release is not None:
            row.latest_version, row.release_url, row.security = release.version, release.url, release.security
        tell = (
            release is not None
            and is_newer(release.version, __version__)
            and row.notified_version != release.version
        )
        if tell and release is not None:
            row.notified_version = release.version
        result = to_status(row, settings)
    if release is not None:
        log.info("update_checked", latest=release.version, current=__version__, available=result.available)
    if tell and release is not None:
        await _notify_admins(factory, release)
    return result


async def _notify_admins(factory: async_sessionmaker[AsyncSession], release: Release) -> None:
    async with factory() as db:
        admins = await _admins(db)
    for admin in admins:
        try:
            async with factory() as db, db.begin():
                await db.execute(select(func.set_config(USER_ID_SETTING, str(admin), True)))
                await notify_self(
                    db,
                    admin,
                    NOTIFICATION_KIND,
                    {"version": release.version, "current": __version__, "security": release.security},
                )
        except Exception:  # one administrator's failure does not keep the others uninformed
            log.exception("update_notification_failed", user_id=str(admin))


async def check_now(
    factory: async_sessionmaker[AsyncSession], settings: Settings, *, now: datetime | None = None
) -> UpdateStatus:
    """An administrator's "Check now": asks at once unless the last check is under a minute old."""
    at = now or datetime.now(UTC)
    async with factory() as db:
        row = (await db.execute(select(ReleaseCheck).where(ReleaseCheck.id == 1))).scalar_one_or_none()
        if row is not None and row.checked_at is not None and at - row.checked_at < CHECK_NOW_INTERVAL:
            return to_status(row, settings)
    return await check(factory, settings, now=at)


async def dismissed(db: AsyncSession, user_id: uuid.UUID) -> str | None:
    return (await get_settings(db, user_id)).update_dismissed


async def dismiss(db: AsyncSession, user_id: uuid.UUID, version: str) -> None:
    """The administrator closed the notice of this version; it shows again for the next one."""
    row: UserSettings = await get_settings(db, user_id, for_update=True)
    row.update_dismissed = version
    log.info("update_notice_dismissed", user_id=str(user_id), version=version)
