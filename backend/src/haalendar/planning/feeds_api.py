"""Subscription links of calendars (contract: api/modules/calendar.yaml — calendar_feed, feed_ics).

+++===+++ 2026-12-06 14:50 +04 — Hasan Alizada — HAAL-240 (D-154). The link is managed by its signed-in owner; the feed
itself is public, the secret in its address being the access (planning/feeds.py).
"""

from __future__ import annotations

import uuid
from typing import Any

from fastapi import APIRouter, Response

from haalendar.deps import AppSettings, Auth, DbSession
from haalendar.planning import feeds

router = APIRouter(tags=["calendar"])


@router.get("/calendars/{id}/feed", operation_id="getCalendarFeed")
async def get_calendar_feed(
    id: uuid.UUID, auth: Auth, db: DbSession, settings: AppSettings
) -> dict[str, Any]:
    return await feeds.get_feed(db, settings, auth.user.id, id)


@router.post("/calendars/{id}/feed", operation_id="createCalendarFeed")
async def create_calendar_feed(
    id: uuid.UUID, auth: Auth, db: DbSession, settings: AppSettings
) -> dict[str, Any]:
    return await feeds.create_feed(db, settings, auth.user.id, id)


@router.delete("/calendars/{id}/feed", operation_id="deleteCalendarFeed", status_code=204)
async def delete_calendar_feed(id: uuid.UUID, auth: Auth, db: DbSession) -> Response:
    await feeds.revoke_feed(db, auth.user.id, id)
    return Response(status_code=204)


@router.get(
    "/feeds/{token}.ics",
    operation_id="getFeedIcs",
    response_class=Response,
    responses={200: {"content": {"text/calendar": {}}}},
)
async def get_feed_ics(token: str, db: DbSession) -> Response:
    text = await feeds.feed_ics(db, token)
    return Response(
        content=text.encode("utf-8"),
        media_type="text/calendar; charset=utf-8",
        headers={
            "Cache-Control": "private, no-cache",
            "X-Content-Type-Options": "nosniff",
            "Referrer-Policy": "no-referrer",
        },
    )
