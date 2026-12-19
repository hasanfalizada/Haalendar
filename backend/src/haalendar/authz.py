"""Authorization for planning data: loads the access facts of a container and applies the authz.check.v1 atom.

+++===+++ 2026-10-15 — Hasan Alizada — HAAL-165. Every content endpoint calls `require(...)` before acting (FR-ACC-07,
ADR-0005 section 7). Facts are read inside the request transaction, i.e. already under row-level security: a container
the user may not read is simply not found, which matches the atom's 404. Refusals are logged with ids only.
+++===+++ 2026-10-29 — Hasan Alizada — HAAL-094. An archived calendar is read-only (D-82): writing its items is refused
with 409 invalid_state even for the owner; reading and sharing stay.
+++===+++ 2026-10-29 — Hasan Alizada — HAAL-100. A note is its own container (D-87): its owner is the note's owner; an
archived note stays writable (archive ≠ delete, only hidden from the main list), and a note in the trash is still
found, so its delete can repeat and its restore can run (the note row says it is deleted).
+++===+++ 2026-10-29 — Hasan Alizada — HAAL-110. Boards are containers like calendars (D-90): shared the same way, and
an archived board is read-only in the same way.
+++===+++ 2026-12-19 — Hasan Alizada — HAAL-269 (D-163). The events of a subscribed calendar come only from its link:
writing its items is refused with 409 invalid_state for everyone, the owner too; only the refresh writes them, inside
`subscription_writer()`. Reading, sharing for viewing, personal reminders, renaming and archiving stay.
"""

from __future__ import annotations

import uuid
from collections.abc import Iterator
from contextlib import contextmanager
from contextvars import ContextVar
from dataclasses import dataclass

from sqlalchemy import false, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from haalendar.atoms.authz.check import Action, Decision, SharePermission, check
from haalendar.errors import ProblemCode, ProblemError
from haalendar.logging import get_logger
from haalendar.planning.models import Board, Calendar, Item
from haalendar.security.rls import ContainerKind

log = get_logger(__name__)

# Container kind → model of the container tables (sharing, archive); a note is its own container (below).
CONTAINERS: dict[ContainerKind, type[Calendar] | type[Board]] = {"calendar": Calendar, "board": Board}


_REFRESHING: ContextVar[bool] = ContextVar("haalendar_subscription_refresh", default=False)


@contextmanager
def subscription_writer() -> Iterator[None]:
    """The refresh of a subscribed calendar writes its events (D-163); nobody else may."""
    token = _REFRESHING.set(True)
    try:
        yield
    finally:
        _REFRESHING.reset(token)


@dataclass(frozen=True, slots=True)
class ContainerAccess:
    owner_id: uuid.UUID
    share_permission: SharePermission | None
    archived: bool = False
    subscription: bool = False


async def container_access(
    db: AsyncSession, kind: ContainerKind, container_id: uuid.UUID
) -> ContainerAccess | None:
    """Owner and the current user's active share of a live container, or None when it is not visible."""
    if kind == "note":
        return await _note_access(db, container_id)
    model = CONTAINERS.get(kind)
    if model is None:
        return None
    subscribed = Calendar.is_subscription if model is Calendar else false()
    found = (
        await db.execute(
            select(model.owner_id, model.archived_at, subscribed).where(
                model.id == container_id, model.deleted_at.is_(None)
            )
        )
    ).first()
    if found is None:
        return None
    owner_id, archived_at, subscription = found
    permission = await db.scalar(select(func.haalendar_share_permission(kind, container_id)))
    return ContainerAccess(
        owner_id=owner_id,
        share_permission=permission if permission in ("view", "edit") else None,
        archived=archived_at is not None,
        subscription=bool(subscription),
    )


async def _note_access(db: AsyncSession, note_id: uuid.UUID) -> ContainerAccess | None:
    owner_id = await db.scalar(select(Item.owner_id).where(Item.id == note_id, Item.kind == "note"))
    if owner_id is None:
        return None
    permission = await db.scalar(select(func.haalendar_share_permission("note", note_id)))
    return ContainerAccess(
        owner_id=owner_id, share_permission=permission if permission in ("view", "edit") else None
    )


async def require(
    db: AsyncSession, user_id: uuid.UUID, action: Action, kind: ContainerKind, container_id: uuid.UUID
) -> Decision:
    """Allow or raise 404 (not readable: no existence leak) / 403 (readable, action not permitted)."""
    access = await container_access(db, kind, container_id)
    decision = (
        check(user_id, action, access.owner_id, access.share_permission)
        if access is not None
        else Decision(False, 404, "not_shared")
    )
    if decision.allowed:
        if action == "write_items" and access is not None and access.archived:
            log.info(
                "authz_archived", user_id=str(user_id), container_kind=kind, container_id=str(container_id)
            )
            raise ProblemError(409, ProblemCode.INVALID_STATE, f"This {kind} is archived")
        if action == "write_items" and access is not None and access.subscription and not _REFRESHING.get():
            log.info("authz_subscription", user_id=str(user_id), container_id=str(container_id))
            raise ProblemError(
                409,
                ProblemCode.INVALID_STATE,
                "This calendar is a subscription: its events come from its link",
            )
        return decision
    log.info(
        "authz_denied",
        user_id=str(user_id),
        action=action,
        container_kind=kind,
        container_id=str(container_id),
        reason=decision.reason,
    )
    if decision.deny_status == 404:
        raise ProblemError(404, ProblemCode.NOT_FOUND, "Not found")
    raise ProblemError(403, ProblemCode.FORBIDDEN, "You do not have permission for this action")
