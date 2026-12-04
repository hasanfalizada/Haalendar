"""The latest release the worker found (migration 0045, D-144).

+++===+++ 2026-12-04 12:00 +04 — Hasan Alizada — HAAL-227. One row (id = 1), instance-wide service data.
"""

from __future__ import annotations

from datetime import datetime

from sqlalchemy import Boolean, DateTime, SmallInteger, String
from sqlalchemy.orm import Mapped, mapped_column

from haalendar.models import Base


class ReleaseCheck(Base):
    __tablename__ = "release_check"

    id: Mapped[int] = mapped_column(SmallInteger, primary_key=True, default=1)
    latest_version: Mapped[str | None] = mapped_column(String(32))
    release_url: Mapped[str | None] = mapped_column(String(500))
    security: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")
    checked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    error: Mapped[str | None] = mapped_column(String(200))
    notified_version: Mapped[str | None] = mapped_column(String(32))
