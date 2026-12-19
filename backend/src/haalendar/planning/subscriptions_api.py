"""Calendars subscribed by their ICS link (contract: api/modules/calendar.yaml — calendar_subscriptions).

+++===+++ 2026-12-19 — Hasan Alizada — HAAL-269 (D-163). Managed by the calendar's owner: subscribe (the link is read
at once and its events made), change the interval or the link, refresh now. The link itself is never sent back.
"""

from __future__ import annotations

import uuid
from typing import Any

from fastapi import APIRouter
from pydantic import Field

from haalendar.deps import AppSettings, Auth, DbSession
from haalendar.planning import subscriptions
from haalendar.security.schemas import ApiModel
from haalendar.sync.schemas import Color

router = APIRouter(tags=["calendar"])


class SubscriptionIn(ApiModel):
    url: str = Field(min_length=1, max_length=2000)
    name: str | None = Field(default=None, max_length=100)
    color: Color = "blue"
    interval_minutes: int = Field(default=subscriptions.DEFAULT_INTERVAL, ge=1, le=1440)


class SubscriptionPatch(ApiModel):
    url: str | None = Field(default=None, min_length=1, max_length=2000)
    interval_minutes: int | None = Field(default=None, ge=1, le=1440)


@router.get("/calendar-subscriptions", operation_id="listCalendarSubscriptions")
async def list_calendar_subscriptions(auth: Auth, db: DbSession, settings: AppSettings) -> dict[str, Any]:
    return await subscriptions.list_subscriptions(db, settings, auth.user.id)


@router.post("/calendar-subscriptions", operation_id="createCalendarSubscription", status_code=201)
async def create_calendar_subscription(
    body: SubscriptionIn, auth: Auth, db: DbSession, settings: AppSettings
) -> dict[str, Any]:
    return await subscriptions.create_subscription(
        db, settings, auth.user.id, body.url, body.name, body.color, body.interval_minutes
    )


@router.patch("/calendar-subscriptions/{id}", operation_id="updateCalendarSubscription")
async def update_calendar_subscription(
    id: uuid.UUID, body: SubscriptionPatch, auth: Auth, db: DbSession, settings: AppSettings
) -> dict[str, Any]:
    return await subscriptions.update_subscription(
        db, settings, auth.user.id, id, body.url, body.interval_minutes
    )


@router.post("/calendar-subscriptions/{id}/refresh", operation_id="refreshCalendarSubscription")
async def refresh_calendar_subscription(
    id: uuid.UUID, auth: Auth, db: DbSession, settings: AppSettings
) -> dict[str, Any]:
    return await subscriptions.refresh_now(db, settings, auth.user.id, id)
