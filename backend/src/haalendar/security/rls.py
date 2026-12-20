"""PostgreSQL row-level security for owner/share-filtered tables (ADR-0005 section 7, domain model section 7).

+++===+++ 2026-10-15 — Hasan Alizada — HAAL-165. Second layer behind the authz atom. Every request transaction carries
`app.user_id` (set_config(..., true) after the session is resolved); policies compare against it:
- containers (calendar, later board and note): read = owner or an active share; insert/update = owner only
  (rename, archive and soft-delete of a container are owner actions);
- shares: read = grantee or container owner; insert/update (grant, change, revoke) = container owner only, never to
  oneself;
- no DELETE policy exists (and the application role has no DELETE privilege): rows are never removed physically;
- without `app.user_id` (not signed in, admin endpoints, background code) no protected row is visible.
Helper functions are SECURITY DEFINER (owned by the migration role, which RLS does not restrict) with a fixed
search_path, so container and share policies can look at each other without recursion. They only answer questions
about the current user and never return another user's data.
Migrations call these builders; PROTECTED_TABLES lists every table that must be covered (checked by the test suite).
Builders used by an applied migration are frozen: a rule change needs new builders and a new migration, so a fresh
install and an upgraded one always end with the same policies.
"""

from __future__ import annotations

from typing import Literal

ContainerKind = Literal["calendar", "board", "note"]

# Table → protection pattern. A table with owner_id / container_id / grantee_id that is missing here fails the tests.
PROTECTED_TABLES: dict[str, Literal["container", "share", "audit", "content", "self", "link"]] = {
    "calendar": "container",
    "share": "share",
    "audit_log": "audit",  # HAAL-032: haalendar.audit.sql.audit_read_policy
    "item": "content",  # HAAL-040: content_policies
    "attachment": "content",  # HAAL-040: content_policies
    "export_request": "self",  # HAAL-043: self_policies
    "user_settings": "self",  # HAAL-045: self_policies
    "notification": "self",  # HAAL-048: self_policies
    "sync_mutation": "self",  # HAAL-053: self_policies
    "event": "content",  # HAAL-066: content_child_policies
    "recurrence_exception": "content",  # HAAL-066: content_policies
    "reminder": "self",  # HAAL-091: self_policies (reminders are personal, also on shared events)
    "reminder_schedule": "self",  # HAAL-091: self_policies (the worker works as the owner)
    "push_subscription": "self",  # HAAL-091: self_policies (one browser of one user)
    "note": "content",  # HAAL-100: content_child_policies (a note is its own container)
    "checklist_item": "content",  # HAAL-101: content_policies (author: created_by)
    "board": "container",  # HAAL-110: container_policies
    "board_column": "content",  # HAAL-111: content_policies (author: created_by)
    "card": "content",  # HAAL-112: content_child_policies
    "label": "content",  # HAAL-112: content_policies (author: created_by)
    "item_label": "content",  # HAAL-112: content_policies (author: created_by)
    "card_assignee": "content",  # HAAL-119: content_policies (author: created_by)
    "link": "link",  # HAAL-120: link_policies (either end reads, both read and one writes to change)
    "comment": "content",  # HAAL-114: content_policies (author: author_id)
    "calendar_feed": "self",  # HAAL-240: self_policies (the public feed finds its link through CALENDAR_FEED_FUNCTION_0046)
    "calendar_subscription": "self",  # HAAL-269: self_policies (the worker finds the due ones through SUBSCRIPTIONS_DUE_FUNCTION_0049)
}

CURRENT_USER_FUNCTION = """
CREATE OR REPLACE FUNCTION haalendar_current_user_id() RETURNS uuid
LANGUAGE sql STABLE PARALLEL SAFE
AS $$ SELECT nullif(current_setting('app.user_id', true), '')::uuid $$
"""

SHARE_PERMISSION_FUNCTION = """
CREATE OR REPLACE FUNCTION haalendar_share_permission(kind text, container uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
  SELECT s.permission FROM share s
  WHERE s.container_kind = kind AND s.container_id = container
    AND s.grantee_id = haalendar_current_user_id() AND s.revoked_at IS NULL
  LIMIT 1
$$
"""


def owns_container_function(container_tables: dict[ContainerKind, str]) -> str:
    """`haalendar_owns_container(kind, id)`: true when the current user owns that container. Re-created by each
    migration that adds a container table (board, note) with the complete kind → table map."""
    branches = "\n".join(
        f"    WHEN '{kind}' THEN RETURN EXISTS (SELECT 1 FROM {table} WHERE id = container AND owner_id = me);"  # noqa: S608 — kind/table are constants from migration code, never user input
        for kind, table in container_tables.items()
    )
    return f"""
CREATE OR REPLACE FUNCTION haalendar_owns_container(kind text, container uuid) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
DECLARE me uuid := haalendar_current_user_id();
BEGIN
  IF me IS NULL THEN RETURN false; END IF;
  CASE kind
{branches}
    ELSE RETURN false;
  END CASE;
END
$$
"""


def container_policies(table: str, kind: ContainerKind) -> list[str]:
    me = "haalendar_current_user_id()"
    return [
        f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY",
        f"CREATE POLICY {table}_read ON {table} FOR SELECT "
        f"USING (owner_id = {me} OR haalendar_share_permission('{kind}', id) IS NOT NULL)",
        f"CREATE POLICY {table}_insert ON {table} FOR INSERT WITH CHECK (owner_id = {me})",
        f"CREATE POLICY {table}_update ON {table} FOR UPDATE USING (owner_id = {me}) WITH CHECK (owner_id = {me})",
    ]


def share_policies() -> list[str]:
    me = "haalendar_current_user_id()"
    owns = "haalendar_owns_container(container_kind, container_id)"
    return [
        "ALTER TABLE share ENABLE ROW LEVEL SECURITY",
        f"CREATE POLICY share_read ON share FOR SELECT USING (grantee_id = {me} OR {owns})",
        f"CREATE POLICY share_insert ON share FOR INSERT WITH CHECK ({owns} AND granted_by = {me} AND grantee_id <> {me})",
        f"CREATE POLICY share_update ON share FOR UPDATE USING ({owns}) WITH CHECK ({owns} AND grantee_id <> {me})",
    ]


# +++===+++ 2026-10-17 — Hasan Alizada — HAAL-040. Content rows (items and what hangs off them, e.g. attachments) carry
# container_kind / container_id: read = owner of the container or any active share; insert = owner or an edit share,
# and the row's author column must be the current user; update = owner or an edit share (soft delete, restore and
# edits included). Moving content to another container needs write access there too (WITH CHECK).
def content_policies(table: str, author_column: str) -> list[str]:
    me = "haalendar_current_user_id()"
    owns = "haalendar_owns_container(container_kind, container_id)"
    shared = "haalendar_share_permission(container_kind, container_id)"
    writable = f"({owns} OR {shared} = 'edit')"
    return [
        f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY",
        f"CREATE POLICY {table}_read ON {table} FOR SELECT USING ({owns} OR {shared} IS NOT NULL)",
        f"CREATE POLICY {table}_insert ON {table} FOR INSERT WITH CHECK ({writable} AND {author_column} = {me})",
        f"CREATE POLICY {table}_update ON {table} FOR UPDATE USING ({writable}) WITH CHECK ({writable})",
    ]


# +++===+++ 2026-10-22 — Hasan Alizada — HAAL-066. A subtype row of an item (e.g. `event`) carries the item's
# container_kind / container_id like an attachment, but has no author of its own: read = whoever reads the container,
# insert and update = owner or an edit share (the item row it belongs to was checked when it was written).
def content_child_policies(table: str) -> list[str]:
    owns = "haalendar_owns_container(container_kind, container_id)"
    shared = "haalendar_share_permission(container_kind, container_id)"
    writable = f"({owns} OR {shared} = 'edit')"
    return [
        f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY",
        f"CREATE POLICY {table}_read ON {table} FOR SELECT USING ({owns} OR {shared} IS NOT NULL)",
        f"CREATE POLICY {table}_insert ON {table} FOR INSERT WITH CHECK ({writable})",
        f"CREATE POLICY {table}_update ON {table} FOR UPDATE USING ({writable}) WITH CHECK ({writable})",
    ]


# +++===+++ 2026-10-18 — Hasan Alizada — HAAL-043. Rows that belong to one user only (e.g. their data exports): read,
# insert and update by the owner_id user; nobody else, administrators included.
def self_policies(table: str) -> list[str]:
    me = "haalendar_current_user_id()"
    return [
        f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY",
        f"CREATE POLICY {table}_read ON {table} FOR SELECT USING (owner_id = {me})",
        f"CREATE POLICY {table}_insert ON {table} FOR INSERT WITH CHECK (owner_id = {me})",
        f"CREATE POLICY {table}_update ON {table} FOR UPDATE USING (owner_id = {me}) WITH CHECK (owner_id = {me})",
    ]


# +++===+++ 2026-10-15 — Hasan Alizada — HAAL-167. A grantee may leave a shared container: the only change allowed to
# a grantee is revoking the own active share (permissive policies are OR-combined with share_update).
def share_leave_policy() -> list[str]:
    me = "haalendar_current_user_id()"
    return [
        f"CREATE POLICY share_leave ON share FOR UPDATE USING (grantee_id = {me} AND revoked_at IS NULL) "
        f"WITH CHECK (grantee_id = {me} AND revoked_at IS NOT NULL)",
    ]


# +++===+++ 2026-10-29 — Hasan Alizada — HAAL-100 (migration 0022). A note is its own container (domain model 5.7): its
# owner is the owner of the note item. The function gains that branch (written out: `item` has a column `kind` too).
OWNS_CONTAINER_FUNCTION_0022 = """
CREATE OR REPLACE FUNCTION haalendar_owns_container(kind text, container uuid) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
DECLARE me uuid := haalendar_current_user_id();
BEGIN
  IF me IS NULL THEN RETURN false; END IF;
  CASE kind
    WHEN 'calendar' THEN RETURN EXISTS (SELECT 1 FROM calendar c WHERE c.id = container AND c.owner_id = me);
    WHEN 'note' THEN RETURN EXISTS (
      SELECT 1 FROM item i WHERE i.id = container AND i.kind = 'note' AND i.owner_id = me);
    ELSE RETURN false;
  END CASE;
END
$$
"""


def item_policies_0022() -> list[str]:
    """The `item` policies of content_policies("item", "owner_id"), plus a note of the user's own that is its own
    container: while it is being inserted the container lookup cannot see it yet (insert and the row it returns)."""
    me = "haalendar_current_user_id()"
    owns = "haalendar_owns_container(container_kind, container_id)"
    shared = "haalendar_share_permission(container_kind, container_id)"
    writable = f"({owns} OR {shared} = 'edit')"
    own_note = f"(kind = 'note' AND container_kind = 'note' AND container_id = id AND owner_id = {me})"
    return [
        "DROP POLICY item_read ON item",
        "DROP POLICY item_insert ON item",
        f"CREATE POLICY item_read ON item FOR SELECT USING ({owns} OR {shared} IS NOT NULL OR {own_note})",
        f"CREATE POLICY item_insert ON item FOR INSERT WITH CHECK (({writable} OR {own_note}) AND owner_id = {me})",
    ]


# +++===+++ 2026-10-29 — Hasan Alizada — HAAL-110 (migration 0025). The board joins as a container table of its own.
OWNS_CONTAINER_FUNCTION_0025 = OWNS_CONTAINER_FUNCTION_0022.replace(
    "    WHEN 'note' THEN",
    "    WHEN 'board' THEN RETURN EXISTS (SELECT 1 FROM board b WHERE b.id = container AND b.owner_id = me);\n"
    "    WHEN 'note' THEN",
)


# +++===+++ 2026-11-16 21:24 +04 — Hasan Alizada — HAAL-102 (migration 0032, D-109). Personal labels for notes: a label
# of one user and its place on a note carry the user as container (`user`, the user's own id). The user owns that
# container; nobody can be given a share of it (share.container_kind does not allow it), so only that user reads and
# writes those rows, also on a note shared with them.
OWNS_CONTAINER_FUNCTION_0032 = OWNS_CONTAINER_FUNCTION_0025.replace(
    "    WHEN 'note' THEN",
    "    WHEN 'user' THEN RETURN container = me;\n    WHEN 'note' THEN",
)


# +++===+++ 2026-11-25 13:10 +04 — Hasan Alizada — HAAL-122 (migration 0039, D-125). An item converted to a note in place
# (FR-INT-02): the update of the item may make it the user's own note (the policy checks the new row; the container
# lookup still sees the earlier kind), and the owner keeps owning the note container while the item is another kind,
# so its note details (kept, never deleted) can be found again when it becomes a note once more.
OWNS_CONTAINER_FUNCTION_0039 = OWNS_CONTAINER_FUNCTION_0032.replace(
    "SELECT 1 FROM item i WHERE i.id = container AND i.kind = 'note' AND i.owner_id = me);",
    "SELECT 1 FROM item i WHERE i.id = container AND i.owner_id = me\n"
    "        AND (i.kind = 'note' OR EXISTS (SELECT 1 FROM note n WHERE n.id = i.id)));",
)


def item_update_policy_0039() -> list[str]:
    """The `item` update policy of content_policies("item", "owner_id"), whose new row may also be the user's own
    note that is its own container (a conversion to a note)."""
    me = "haalendar_current_user_id()"
    owns = "haalendar_owns_container(container_kind, container_id)"
    shared = "haalendar_share_permission(container_kind, container_id)"
    writable = f"({owns} OR {shared} = 'edit')"
    own_note = f"(kind = 'note' AND container_kind = 'note' AND container_id = id AND owner_id = {me})"
    return [
        "DROP POLICY item_update ON item",
        f"CREATE POLICY item_update ON item FOR UPDATE USING ({writable}) WITH CHECK ({writable} OR {own_note})",
    ]


# +++===+++ 2026-12-06 14:40 +04 — Hasan Alizada — HAAL-240 (D-154, migration 0046). The public feed knows only the
# secret of its address: this function answers for that exact hash with its active link's owner and calendar, as the
# session cookie is found before any user is known. It never lists links and says nothing about any other hash.
CALENDAR_FEED_FUNCTION_0046 = """
CREATE OR REPLACE FUNCTION haalendar_calendar_feed(hash text) RETURNS TABLE (owner_id uuid, calendar_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
  SELECT f.owner_id, f.calendar_id FROM calendar_feed f
  WHERE f.token_hash = hash AND f.revoked_at IS NULL
  LIMIT 1
$$
"""


# +++===+++ 2026-12-19 — Hasan Alizada — HAAL-269 (D-163). The subscribed calendars due for a refresh, before any user is
# known: ids only, of live calendars that are not archived; the worker then reads each as its owner.
SUBSCRIPTIONS_DUE_FUNCTION_0049 = """
CREATE OR REPLACE FUNCTION haalendar_subscriptions_due(at timestamptz, max_rows integer)
RETURNS TABLE (subscription_id uuid, owner_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public
AS $$
  SELECT s.id, s.owner_id FROM calendar_subscription s JOIN calendar c ON c.id = s.calendar_id
  WHERE s.next_at <= at AND c.deleted_at IS NULL AND c.archived_at IS NULL
  ORDER BY s.next_at
  LIMIT max_rows
$$
"""
