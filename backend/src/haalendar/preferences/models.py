"""User settings (domain model section 6, maintainer decision D-50).

+++===+++ 2026-10-19 — Hasan Alizada — HAAL-045. One row per user, keyed by owner_id (owner-only row-level security);
never deleted. Defaults: week starts on Monday, 24-hour time, theme follows the system, brown for new items, agenda of
30 days, Week A/B off with labels A and B.
"""

from __future__ import annotations

import uuid
from datetime import date, datetime

from sqlalchemy import BigInteger, Boolean, Date, DateTime, ForeignKey, SmallInteger, String, Uuid, func
from sqlalchemy.dialects.postgresql import ARRAY
from sqlalchemy.orm import Mapped, mapped_column

from haalendar.models import Base


class UserSettings(Base):
    __tablename__ = "user_settings"

    owner_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("user_account.id"), primary_key=True)
    week_start: Mapped[int] = mapped_column(SmallInteger, default=1, server_default="1")
    time_format: Mapped[str] = mapped_column(String(3), default="24h", server_default="24h")
    theme: Mapped[str] = mapped_column(String(6), default="system", server_default="system")
    default_color: Mapped[str] = mapped_column(String(10), default="brown", server_default="brown")
    agenda_days: Mapped[int] = mapped_column(SmallInteger, default=30, server_default="30")
    week_ab_enabled: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")
    week_ab_anchor: Mapped[date | None] = mapped_column(Date)
    week_ab_labels: Mapped[list[str]] = mapped_column(
        ARRAY(String(10)), default=lambda: ["A", "B"], server_default="{A,B}"
    )
    # +++===+++ 2026-10-29 — Hasan Alizada — HAAL-094. Calendars this user hides in the calendar views (D-82).
    hidden_calendars: Mapped[list[uuid.UUID]] = mapped_column(
        ARRAY(Uuid(as_uuid=True)), default=list, server_default="{}"
    )
    # +++===+++ 2026-11-18 14:33 +04 — Hasan Alizada — HAAL-103. Grid or list on the To-Do page (D-110).
    note_layout: Mapped[str] = mapped_column(String(4), default="grid", server_default="grid")
    # +++===+++ 2026-11-18 16:37 +04 — Hasan Alizada — HAAL-185. The order of a day's events: by time or colour (D-111).
    day_order: Mapped[str] = mapped_column(String(5), default="time", server_default="time")
    # +++===+++ 2026-11-23 22:58 +04 — Hasan Alizada — HAAL-121. Layers hidden in the calendar views (D-122).
    hidden_layers: Mapped[list[str]] = mapped_column(ARRAY(String(8)), default=list, server_default="{}")
    # +++===+++ 2026-11-25 11:40 +04 — Hasan Alizada — HAAL-195. The day view as a list or as hours (D-124).
    day_layout: Mapped[str] = mapped_column(String(5), default="list", server_default="list")
    # +++===+++ 2026-12-03 — Hasan Alizada — HAAL-210. "N overdue events" under the mini month, off by default (D-137).
    overdue_counter: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")
    # +++===+++ 2026-12-03 — Hasan Alizada — HAAL-211. The scale of the hour grid: 60, 30, 15 minutes a row, or fit (D-138).
    time_scale: Mapped[str] = mapped_column(String(3), default="30", server_default="30")
    # +++===+++ 2026-12-03 — Hasan Alizada — HAAL-218. A sound when a reminder comes, on by default (D-139).
    reminder_sound: Mapped[bool] = mapped_column(Boolean, default=True, server_default="true")
    # +++===+++ 2026-12-03 — Hasan Alizada — HAAL-220. The colour theme of the app (D-140).
    color_theme: Mapped[str] = mapped_column(String(8), default="teal", server_default="teal")
    # +++===+++ 2026-12-13 — Hasan Alizada — HAAL-255. The page the app opens at its start (D-157).
    start_page: Mapped[str] = mapped_column(String(8), default="calendar", server_default="calendar")
    # +++===+++ 2026-12-04 12:00 +04 — Hasan Alizada — HAAL-227 (D-144). The version whose update notice an
    # administrator closed; it shows again for the next version. Not part of the settings API.
    update_dismissed: Mapped[str | None] = mapped_column(String(32))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    version: Mapped[int] = mapped_column(BigInteger, default=1, server_default="1")
    sync_seq: Mapped[int | None] = mapped_column(BigInteger)
