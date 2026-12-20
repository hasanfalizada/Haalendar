"""Calendars subscribed by their ICS link (FR-CAL-38, maintainer decisions D-163).

+++===+++ 2026-12-19 — Hasan Alizada — HAAL-269.
- A subscription is a calendar of its own (`calendar.is_subscription`) with its link (`calendar_subscription`). The
  link is checked by reading it before anything is made; it is kept encrypted and only its host is shown and logged.
  At most MAX_PER_USER per user; the refresh interval is one of `intervals(settings)` (15 min, 1 h, 6 h, 24 h; a lower
  minimum set by the operator adds itself).
- A refresh reads the link (security.fetch: public addresses only, 5 MB, 20 s; ETag / Last-Modified when the source
  gives them) and brings the calendar in line with it, as the calendar's owner, inside `subscription_writer()` (the
  only writer of these events). The source is read in groups: a series with its replaced and cancelled dates and its
  extra dates is one group (by UID), an event without a UID is a group of its own (by its content). Each group carries
  a fingerprint: an unchanged group is not touched; a changed single event is changed in place (its id, and so the
  personal reminders on it, stay); any other changed group is made again; a group gone from the source goes to the
  trash (soft delete). Every group is written in its own savepoint: one the event checks refuse is skipped.
- The worker refreshes the links whose `next_at` has come (`haalendar_subscriptions_due`); after an error the next try
  waits 15 min, 1 h, then 6 h (never less than the interval). "Refresh now" waits at least REFRESH_GAP between tries.
- Off when HAALENDAR_ICS_SUBSCRIPTIONS is false and always in demo mode: nothing is fetched; the calendars stay with
  their events, read-only.
"""

from __future__ import annotations

import asyncio
import hashlib
import json
import re
import uuid
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from haalendar import __version__
from haalendar.accounts import crypto
from haalendar.accounts.models import UserAccount
from haalendar.authz import require, subscription_writer
from haalendar.config import Environment, Settings
from haalendar.deps import USER_ID_SETTING
from haalendar.errors import ProblemCode, ProblemError
from haalendar.logging import get_logger
from haalendar.planning import ics
from haalendar.planning.models import Calendar, CalendarSubscription, Event, Item
from haalendar.planning.occurrences import exclude, is_occurrence
from haalendar.planning.service import create_item, delete_item, update_item
from haalendar.preferences.service import get_settings
from haalendar.security import fetch as fetching
from haalendar.sync.pull import current_state

log = get_logger(__name__)

INTERVALS = (15, 60, 360, 1440)
DEFAULT_INTERVAL = 60
MAX_PER_USER = 20
REFRESH_GAP = timedelta(minutes=1)
BACKOFF_MINUTES = (15, 60, 360)
BATCH = 20
NAME_PATTERN = re.compile(rb"^X-WR-CALNAME[^:\r\n]*:(.*?)\r?$", re.MULTILINE)


def enabled(settings: Settings) -> bool:
    return settings.ics_subscriptions and not settings.demo_mode


def intervals(settings: Settings) -> list[int]:
    least = settings.ics_subscription_min_minutes
    return sorted({least, *(minutes for minutes in INTERVALS if minutes >= least)})


@dataclass
class Report:
    added: int = 0
    changed: int = 0
    removed: int = 0
    skipped: list[tuple[str, str]] = field(default_factory=list)
    unchanged: bool = False  # the source answered "not modified"


@dataclass
class Group:
    key: str
    master: ics.Draft | None = None
    extras: list[ics.Draft] = field(default_factory=list)
    overrides: list[ics.Draft] = field(default_factory=list)

    def drafts(self) -> list[ics.Draft]:
        return [*([self.master] if self.master else []), *self.extras, *self.overrides]

    def fingerprint(self) -> str:
        def one(draft: ics.Draft) -> dict[str, Any]:
            data = {name: value for name, value in draft.data.items() if name != "color"}
            return {
                "data": data,
                "exdates": [day.isoformat() for day in draft.exdates],
                "of": draft.recurrence_of.isoformat() if draft.recurrence_of else None,
                "cancelled": draft.cancelled,
            }

        body = json.dumps([one(draft) for draft in self.drafts()], sort_keys=True, default=str)
        return hashlib.sha256(body.encode()).hexdigest()

    def single(self) -> bool:
        """One event without repeats: changed in place."""
        return (
            self.master is not None
            and not self.extras
            and not self.overrides
            and not self.master.data.get("rrule")
        )


def _digest(value: str) -> str:
    return hashlib.sha256(value.encode()).hexdigest()


def groups(parsed: ics.Parsed) -> tuple[dict[str, Group], list[tuple[str, str]]]:
    """The source's events in groups by key, and those left out (a second event with the same UID)."""
    found: dict[str, Group] = {}
    skipped: list[tuple[str, str]] = []
    for draft in parsed.events:
        if draft.series_uid is not None:
            key = _digest("uid:" + draft.series_uid)
            if key in found:
                found[key].extras.append(draft)
            continue
        if draft.uid is None:
            key = _digest("event:" + json.dumps(draft.data, sort_keys=True, default=str))
            found.setdefault(key, Group(key=key, master=draft))
            continue
        key = _digest("uid:" + draft.uid)
        if key in found and found[key].master is not None:
            skipped.append((draft.title, "The source has another event with the same UID"))
            continue
        found.setdefault(key, Group(key=key)).master = draft
    for uid, overrides in parsed.overrides.items():
        key = _digest("uid:" + uid)
        found.setdefault(key, Group(key=key)).overrides.extend(overrides)
    return found, skipped


def calendar_name(raw: bytes) -> str | None:
    """The source's own name for itself (X-WR-CALNAME), if it gives one."""
    match = NAME_PATTERN.search(raw[:65536])
    if match is None:
        return None
    name = match.group(1).decode("utf-8", "replace").replace("\\,", ",").replace("\\;", ";").strip()
    return name[:100] or None


# ---------------------------------------------------------------- writing the events


async def _create(
    db: AsyncSession, owner_id: uuid.UUID, calendar_id: uuid.UUID, draft: ics.Draft, group: str, digest: str
) -> uuid.UUID:
    item_id = uuid.uuid7()
    data = {"kind": "event", "container_kind": "calendar", "container_id": str(calendar_id), **draft.data}
    await create_item(db, owner_id, item_id, data)
    event = await db.get(Event, item_id)
    if event is not None:
        event.ics_uid = draft.uid if draft.recurrence_of is None else None
        event.ics_group, event.ics_hash = group, digest
        await db.flush()
    return item_id


async def _make(
    db: AsyncSession, owner_id: uuid.UUID, calendar_id: uuid.UUID, group: Group, digest: str
) -> int:
    """Every event of a group, as an import makes them (D-83); the number made."""
    made = 0
    master_id: uuid.UUID | None = None
    if group.master is not None:
        master_id = await _create(db, owner_id, calendar_id, group.master, group.key, digest)
        made += 1
        master = await db.get(Event, master_id)
        for day in group.master.exdates:
            if master is not None and is_occurrence(master, day):
                await exclude(db, owner_id, master_id, day, None, {})
    for extra in group.extras:
        await _create(db, owner_id, calendar_id, extra, group.key, digest)
        made += 1
    master_event = await db.get(Event, master_id) if master_id is not None else None
    series = master_event if master_event is not None and master_event.rrule else None
    for override in group.overrides:
        when = override.recurrence_of
        fits = series is not None and when is not None and is_occurrence(series, when)
        if override.cancelled:
            if fits and master_id is not None and when is not None:
                await exclude(db, owner_id, master_id, when, None, {})
            continue
        item_id = await _create(db, owner_id, calendar_id, override, group.key, digest)
        made += 1
        if fits and master_id is not None and when is not None:
            await exclude(db, owner_id, master_id, when, item_id, {})
    return made


async def _existing(
    db: AsyncSession, calendar_id: uuid.UUID
) -> dict[str, list[tuple[uuid.UUID, str | None, bool]]]:
    """The live events of the calendar by group: (id, fingerprint, repeats)."""
    rows = (
        await db.execute(
            select(Event.id, Event.ics_group, Event.ics_hash, Event.rrule)
            .join(Item, Item.id == Event.id)
            .where(Item.container_id == calendar_id, Item.kind == "event", Item.deleted_at.is_(None))
        )
    ).all()
    found: dict[str, list[tuple[uuid.UUID, str | None, bool]]] = {}
    for event_id, group, digest, rrule in rows:
        found.setdefault(group or f"none:{event_id}", []).append((event_id, digest, rrule is not None))
    return found


def _reason(error: ProblemError) -> str:
    details = [str(e.get("detail")) for e in (error.errors or []) if e.get("detail")]
    return "; ".join(details) if details else (error.detail or error.code.value)


async def apply(db: AsyncSession, owner_id: uuid.UUID, calendar_id: uuid.UUID, raw: bytes) -> Report:
    """Bring the calendar in line with the source's text. Raises ics.NotCalendarError when it is no calendar."""
    owner = await db.get(UserAccount, owner_id)
    preferences = await get_settings(db, owner_id)
    parsed = ics.parse(raw, owner.time_zone if owner else "UTC", preferences.default_color)
    wanted, skipped = groups(parsed)
    report = Report(skipped=[*parsed.skipped, *skipped])
    with subscription_writer():
        have = await _existing(db, calendar_id)
        for key, group in wanted.items():
            if not group.drafts():
                continue
            title = group.drafts()[0].title
            digest = group.fingerprint()
            old = have.pop(key, [])
            if old and all(previous == digest for _, previous, _ in old):
                continue
            try:
                async with db.begin_nested():
                    if len(old) == 1 and not old[0][2] and group.single() and group.master is not None:
                        event_id = old[0][0]
                        state = await current_state(db, "item", event_id) or {}
                        new = dict(group.master.data)
                        await update_item(
                            db, owner_id, event_id, {name: state.get(name) for name in new}, new, state
                        )
                        event = await db.get(Event, event_id)
                        if event is not None:
                            event.ics_hash = digest
                            await db.flush()
                        report.changed += 1
                        continue
                    for event_id, _, _ in old:
                        await delete_item(db, owner_id, event_id)
                    made = await _make(db, owner_id, calendar_id, group, digest)
            except ProblemError as error:
                report.skipped.append((title, _reason(error)))
                continue
            if old:
                report.changed += 1
            else:
                report.added += made
        for old in have.values():
            for event_id, _, _ in old:
                await delete_item(db, owner_id, event_id)
                report.removed += 1
    return report


# ---------------------------------------------------------------- the link


def _user_agent() -> str:
    return f"Haalendar/{__version__} (calendar subscription)"


def _allow_private(settings: Settings) -> bool:
    return settings.env != Environment.PRODUCTION


async def _read(
    settings: Settings, url: str, etag: str | None = None, last_modified: str | None = None
) -> fetching.Fetched:
    return await asyncio.to_thread(
        fetching.fetch,
        url,
        user_agent=_user_agent(),
        etag=etag,
        last_modified=last_modified,
        max_bytes=ics.MAX_BYTES,
        allow_private=_allow_private(settings),
    )


def _link_problem(code: str) -> ProblemError:
    return ProblemError(
        422,
        ProblemCode.VALIDATION_FAILED,
        "The calendar could not be read from this link",
        errors=[{"pointer": "/url", "code": code, "detail": LINK_ERRORS.get(code, LINK_ERRORS["http"])}],
    )


LINK_ERRORS = {
    "scheme": "Use an https:// or webcal:// link",
    "credentials": "Use a link with no user name or password in it",
    "url": "This is not a link",
    "address": "The link leads to an address that is not public",
    "unreachable": "The server of the link cannot be reached",
    "timeout": "The server of the link did not answer in time",
    "too_large": "The calendar is larger than 5 MB",
    "redirects": "The link redirects too often or to an unsafe address",
    "not_found": "The server says there is nothing at this link",
    "denied": "The server refuses this link: it may need a sign-in or have been replaced",
    "http": "The server answered with an error",
    "not_calendar": "There is no calendar with at most 5000 events at this link",
}


def _check_enabled(settings: Settings) -> None:
    if not enabled(settings):
        raise ProblemError(409, ProblemCode.INVALID_STATE, "Subscriptions to calendars are turned off here")


def _check_interval(settings: Settings, minutes: int) -> None:
    if minutes not in intervals(settings):
        raise ProblemError(
            422,
            ProblemCode.VALIDATION_FAILED,
            "Choose one of the offered intervals",
            errors=[{"pointer": "/interval_minutes", "detail": "Choose one of the offered intervals"}],
        )


def out(subscription: CalendarSubscription) -> dict[str, Any]:
    return {
        "id": str(subscription.id),
        "calendar_id": str(subscription.calendar_id),
        "host": subscription.url_host,
        "interval_minutes": subscription.interval_minutes,
        "next_at": subscription.next_at,
        "last_attempt_at": subscription.last_attempt_at,
        "last_success_at": subscription.last_success_at,
        "last_error": subscription.last_error,
    }


def report_out(report: Report) -> dict[str, Any]:
    return {
        "added": report.added,
        "changed": report.changed,
        "removed": report.removed,
        "unchanged": report.unchanged,
        "skipped": len(report.skipped),
        "skipped_events": [{"title": title, "reason": reason} for title, reason in report.skipped],
    }


async def list_subscriptions(db: AsyncSession, settings: Settings, user_id: uuid.UUID) -> dict[str, Any]:
    rows = await db.scalars(
        select(CalendarSubscription)
        .join(Calendar, Calendar.id == CalendarSubscription.calendar_id)
        .where(CalendarSubscription.owner_id == user_id, Calendar.deleted_at.is_(None))
        .order_by(CalendarSubscription.created_at)
    )
    return {
        "enabled": enabled(settings),
        "intervals": intervals(settings),
        "max": MAX_PER_USER,
        "subscriptions": [out(row) for row in rows],
    }


async def _first_read(settings: Settings, url: str) -> tuple[str, fetching.Fetched]:
    try:
        link = fetching.normalise_url(url, allow_private=_allow_private(settings))
        return link, await _read(settings, link)
    except fetching.FetchError as error:
        raise _link_problem(error.code) from None


async def create_subscription(
    db: AsyncSession,
    settings: Settings,
    user_id: uuid.UUID,
    url: str,
    name: str | None,
    color: str,
    interval_minutes: int,
) -> dict[str, Any]:
    _check_enabled(settings)
    _check_interval(settings, interval_minutes)
    count = await db.scalar(
        select(func.count())
        .select_from(CalendarSubscription)
        .join(Calendar, Calendar.id == CalendarSubscription.calendar_id)
        .where(CalendarSubscription.owner_id == user_id, Calendar.deleted_at.is_(None))
    )
    if (count or 0) >= MAX_PER_USER:
        raise ProblemError(409, ProblemCode.INVALID_STATE, f"At most {MAX_PER_USER} subscriptions")
    link, fetched = await _first_read(settings, url)
    host = fetching.host_of(link)
    calendar = Calendar(
        id=uuid.uuid7(),
        owner_id=user_id,
        name=(name or "").strip()[:100] or calendar_name(fetched.body) or host[:100],
        color=color,
        is_subscription=True,
        created_by=user_id,
        updated_by=user_id,
    )
    db.add(calendar)
    await db.flush()
    try:
        async with db.begin_nested():
            report = await apply(db, user_id, calendar.id, fetched.body)
    except ics.NotCalendarError:
        raise _link_problem("not_calendar") from None
    now = datetime.now(UTC)
    subscription = CalendarSubscription(
        owner_id=user_id,
        calendar_id=calendar.id,
        url_enc=crypto.encrypt_secret(link, settings.secret_keys[0]),
        url_host=host,
        interval_minutes=interval_minutes,
        next_at=now + timedelta(minutes=interval_minutes),
        last_attempt_at=now,
        last_success_at=now,
        etag=(fetched.etag or "")[:500] or None,
        last_modified=(fetched.last_modified or "")[:100] or None,
    )
    db.add(subscription)
    await db.flush()
    await db.refresh(subscription)
    log.info(
        "calendar_subscription_created",
        calendar_id=str(calendar.id),
        user_id=str(user_id),
        host=host,
        added=report.added,
        skipped=len(report.skipped),
    )
    return {"subscription": out(subscription), "report": report_out(report)}


async def _own(db: AsyncSession, user_id: uuid.UUID, subscription_id: uuid.UUID) -> CalendarSubscription:
    found = await db.scalar(
        select(CalendarSubscription)
        .join(Calendar, Calendar.id == CalendarSubscription.calendar_id)
        .where(
            CalendarSubscription.id == subscription_id,
            CalendarSubscription.owner_id == user_id,
            Calendar.deleted_at.is_(None),
        )
    )
    if found is None:
        raise ProblemError(404, ProblemCode.NOT_FOUND, "Not found")
    return found


async def update_subscription(
    db: AsyncSession,
    settings: Settings,
    user_id: uuid.UUID,
    subscription_id: uuid.UUID,
    url: str | None,
    interval_minutes: int | None,
) -> dict[str, Any]:
    subscription = await _own(db, user_id, subscription_id)
    await require(db, user_id, "share", "calendar", subscription.calendar_id)  # the owner only
    result: dict[str, Any] = {}
    if interval_minutes is not None and interval_minutes != subscription.interval_minutes:
        _check_interval(settings, interval_minutes)
        subscription.interval_minutes = interval_minutes
        subscription.next_at = (subscription.last_attempt_at or datetime.now(UTC)) + timedelta(
            minutes=interval_minutes
        )
    if url is not None:
        _check_enabled(settings)
        link, fetched = await _first_read(settings, url)
        subscription.url_enc = crypto.encrypt_secret(link, settings.secret_keys[0])
        subscription.url_host = fetching.host_of(link)
        try:
            async with db.begin_nested():
                report = await apply(db, user_id, subscription.calendar_id, fetched.body)
        except ics.NotCalendarError:
            raise _link_problem("not_calendar") from None
        _succeeded(subscription, fetched, datetime.now(UTC))
        result["report"] = report_out(report)
    await db.flush()
    await db.refresh(subscription)
    log.info(
        "calendar_subscription_changed",
        calendar_id=str(subscription.calendar_id),
        user_id=str(user_id),
        host=subscription.url_host,
        link_replaced=url is not None,
    )
    return {"subscription": out(subscription), **result}


def _succeeded(subscription: CalendarSubscription, fetched: fetching.Fetched, now: datetime) -> None:
    subscription.last_attempt_at = subscription.last_success_at = now
    subscription.last_error, subscription.failures = None, 0
    subscription.etag = (fetched.etag or "")[:500] or None
    subscription.last_modified = (fetched.last_modified or "")[:100] or None
    subscription.next_at = now + timedelta(minutes=subscription.interval_minutes)


def _failed(subscription: CalendarSubscription, code: str, now: datetime) -> None:
    subscription.last_attempt_at, subscription.last_error = now, code[:40]
    subscription.failures = min(subscription.failures + 1, 1000)
    pause = BACKOFF_MINUTES[min(subscription.failures, len(BACKOFF_MINUTES)) - 1]
    subscription.next_at = now + timedelta(minutes=max(pause, subscription.interval_minutes))


async def refresh(
    db: AsyncSession, settings: Settings, subscription: CalendarSubscription, now: datetime | None = None
) -> Report | None:
    """Read the link once and apply it; None after an error (kept in the subscription)."""
    at = now or datetime.now(UTC)
    try:
        link, _ = crypto.read_secret(subscription.url_enc, settings.secret_keys)
    except crypto.UnreadableSecretError:
        _failed(subscription, "unreadable", at)
        return None
    try:
        fetched = await _read(settings, link, subscription.etag, subscription.last_modified)
    except fetching.FetchError as error:
        _failed(subscription, error.code, at)
        log.info(
            "calendar_subscription_failed",
            calendar_id=str(subscription.calendar_id),
            host=subscription.url_host,
            error=error.code,
        )
        return None
    if fetched.status == 304:
        _succeeded(subscription, fetched, at)
        return Report(unchanged=True)
    try:
        async with db.begin_nested():
            report = await apply(db, subscription.owner_id, subscription.calendar_id, fetched.body)
    except ics.NotCalendarError:
        _failed(subscription, "not_calendar", at)
        return None
    _succeeded(subscription, fetched, at)
    log.info(
        "calendar_subscription_refreshed",
        calendar_id=str(subscription.calendar_id),
        host=subscription.url_host,
        added=report.added,
        changed=report.changed,
        removed=report.removed,
        skipped=len(report.skipped),
    )
    return report


async def refresh_now(
    db: AsyncSession, settings: Settings, user_id: uuid.UUID, subscription_id: uuid.UUID
) -> dict[str, Any]:
    _check_enabled(settings)
    subscription = await _own(db, user_id, subscription_id)
    calendar = await db.get(Calendar, subscription.calendar_id)
    if calendar is not None and calendar.archived_at is not None:
        raise ProblemError(409, ProblemCode.INVALID_STATE, "This calendar is archived")
    now = datetime.now(UTC)
    if subscription.last_attempt_at is not None and now - subscription.last_attempt_at < REFRESH_GAP:
        raise ProblemError(429, ProblemCode.RATE_LIMITED, "It was read a moment ago; try again in a minute")
    report = await refresh(db, settings, subscription, now)
    await db.flush()
    await db.refresh(subscription)
    return {"subscription": out(subscription), "report": report_out(report) if report else None}


DUE = text("SELECT subscription_id, owner_id FROM haalendar_subscriptions_due(:at, :max_rows)")


async def refresh_due(
    factory: async_sessionmaker[AsyncSession], settings: Settings, now: datetime | None = None
) -> dict[str, int]:
    """One round of the worker: every link due, each in its own transaction as its owner."""
    if not enabled(settings):
        return {}
    at = now or datetime.now(UTC)
    async with factory() as db, db.begin():
        rows = (await db.execute(DUE, {"at": at, "max_rows": BATCH})).all()
    counts: dict[str, int] = {}
    for subscription_id, owner_id in rows:
        try:
            async with factory() as db, db.begin():
                await db.execute(select(func.set_config(USER_ID_SETTING, str(owner_id), True)))
                subscription = await db.get(CalendarSubscription, subscription_id)
                if subscription is None:
                    continue
                outcome = "refreshed" if await refresh(db, settings, subscription, at) else "failed"
        except Exception:
            log.exception("calendar_subscription_round_failed", subscription_id=str(subscription_id))
            outcome = "failed"
        counts[outcome] = counts.get(outcome, 0) + 1
    if rows:
        log.info("calendar_subscriptions_checked", **counts)
    return counts
