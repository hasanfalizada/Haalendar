"""The update check in the API (contract: api/modules/admin.yaml admin_update, D-144).

+++===+++ 2026-12-04 12:00 +04 — Hasan Alizada — HAAL-227.
"""

from __future__ import annotations

from datetime import datetime

from pydantic import Field

from haalendar.security.schemas import ApiModel


class UpdateStatusOut(ApiModel):
    enabled: bool
    current: str
    latest: str | None
    available: bool
    security: bool
    release_url: str | None
    checked_at: datetime | None
    error: str | None
    dismissed: bool


class DismissIn(ApiModel):
    version: str = Field(min_length=5, max_length=32, pattern=r"^\d{1,4}\.\d{1,4}\.\d{1,4}$")
