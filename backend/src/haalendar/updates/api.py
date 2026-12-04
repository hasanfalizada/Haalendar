"""The update check for administrators (contract: api/modules/admin.yaml, D-144).

+++===+++ 2026-12-04 12:00 +04 — Hasan Alizada — HAAL-227. GET the stored result, POST "Check now" (GitHub at most once a
minute), PUT the version whose notice the administrator closed (a release with security fixes cannot be closed).
"""

from __future__ import annotations

from fastapi import APIRouter, Request, status

from haalendar.deps import Admin, AppSettings, DbSession
from haalendar.errors import ProblemCode, ProblemError
from haalendar.updates import service
from haalendar.updates.schemas import DismissIn, UpdateStatusOut

router = APIRouter(prefix="/admin/update", tags=["admin"])


def _out(found: service.UpdateStatus, dismissed: str | None) -> UpdateStatusOut:
    return UpdateStatusOut(
        enabled=found.enabled,
        current=found.current,
        latest=found.latest,
        available=found.available,
        security=found.security,
        release_url=found.release_url,
        checked_at=found.checked_at,
        error=found.error,
        dismissed=found.available and not found.security and dismissed == found.latest,
    )


@router.get("", operation_id="adminGetUpdate")
async def get_update(admin: Admin, db: DbSession, settings: AppSettings) -> UpdateStatusOut:
    return _out(await service.status(db, settings), await service.dismissed(db, admin.user.id))


@router.post("/check", operation_id="adminCheckUpdate")
async def check_update(
    request: Request, admin: Admin, db: DbSession, settings: AppSettings
) -> UpdateStatusOut:
    if not service.enabled(settings):
        raise ProblemError(
            409, ProblemCode.INVALID_STATE, "The update check is turned off on this installation"
        )
    found = await service.check_now(request.app.state.session_factory, settings)
    return _out(found, await service.dismissed(db, admin.user.id))


@router.put("/dismissed", operation_id="adminDismissUpdate", status_code=status.HTTP_204_NO_CONTENT)
async def dismiss_update(body: DismissIn, admin: Admin, db: DbSession, settings: AppSettings) -> None:
    found = await service.status(db, settings)
    if not found.available or found.latest != body.version:
        raise ProblemError(409, ProblemCode.INVALID_STATE, "This version is not the one on offer")
    if found.security:
        raise ProblemError(
            409, ProblemCode.INVALID_STATE, "A release with security fixes stays on offer until the upgrade"
        )
    await service.dismiss(db, admin.user.id, body.version)
