"""Health probes (contract: healthLive, healthReady).

+++===+++ 2026-10-14 — Hasan Alizada — HAAL-016.
"""

from __future__ import annotations

import importlib
import json
import re
import tomllib
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

import haalendar
from haalendar import __version__
from haalendar.db import migration_head


def test_live_returns_ok_and_version(client: TestClient) -> None:
    response = client.get("/api/v1/health/live")
    assert response.status_code == 200
    assert response.json() == {"status": "ok", "version": __version__}


def test_ready_reports_unreachable_database_as_503(client: TestClient) -> None:
    response = client.get("/api/v1/health/ready")
    assert response.status_code == 503
    body = response.json()
    assert body["status"] == "not_ready"
    assert body["checks"]["database"] is False
    assert body["checks"]["migrations"] is False
    assert body["checks"]["expected_revision"] == migration_head()
    # No internal error text or connection string is exposed.
    assert "postgresql" not in response.text
    assert "pw@" not in response.text


def test_migration_head_is_latest() -> None:
    # +++===+++ 2026-10-28 — Hasan Alizada — HAAL-091: reminders (0017), Web Push (0018).
    # +++===+++ 2026-10-29 — Hasan Alizada — HAAL-092: extended recurrence (0019).
    # +++===+++ 2026-10-29 — Hasan Alizada — HAAL-100: notes (0022).
    # +++===+++ 2026-10-29 — Hasan Alizada — HAAL-101: checklist items (0023).
    # +++===+++ 2026-10-29 — Hasan Alizada — HAAL-105: reminders on notes (0024).
    # +++===+++ 2026-10-29 — Hasan Alizada — HAAL-110: Kanban boards (0025).
    # +++===+++ 2026-10-29 — Hasan Alizada — HAAL-111: board columns (0026).
    # +++===+++ 2026-10-29 — Hasan Alizada — HAAL-112: cards and labels (0027).
    # +++===+++ 2026-10-30 — Hasan Alizada — HAAL-116: reminders on cards (0028).
    # +++===+++ 2026-10-30 — Hasan Alizada — HAAL-119: card assignees (0029).
    # +++===+++ 2026-10-30 — Hasan Alizada — HAAL-120: links (0030).
    # +++===+++ 2026-11-07 — Hasan Alizada — HAAL-145 (F7): shared notes named in the notification (0031).
    # +++===+++ 2026-11-16 21:24 +04 — Hasan Alizada — HAAL-102: personal labels for notes (0032).
    # +++===+++ 2026-11-18 14:33 +04 — Hasan Alizada — HAAL-103: grid or list of notes (0033).
    # +++===+++ 2026-11-18 16:37 +04 — Hasan Alizada — HAAL-185: the order of a day's events (0034).
    # +++===+++ 2026-11-23 17:40 +04 — Hasan Alizada — HAAL-104: the due date of a note (0035).
    # +++===+++ 2026-11-23 22:58 +04 — Hasan Alizada — HAAL-121: layers of the calendar (0036).
    # +++===+++ 2026-11-24 17:41 +04 — Hasan Alizada — HAAL-114: card comments (0037).
    # +++===+++ 2026-11-25 11:40 +04 — Hasan Alizada — HAAL-195: the day view as a list or as hours (0038).
    # +++===+++ 2026-11-25 13:10 +04 — Hasan Alizada — HAAL-122: converting items in place (0039).
    # +++===+++ 2026-11-28 — Hasan Alizada — HAAL-198: a subscription revoked when the push key is replaced (0040).
    # +++===+++ 2026-12-03 — Hasan Alizada — HAAL-210: the overdue counter as a setting (0041).
    # +++===+++ 2026-12-03 — Hasan Alizada — HAAL-211: the scale of the hour grid (0042).
    # +++===+++ 2026-12-03 — Hasan Alizada — HAAL-218: a sound when a reminder comes (0043).
    # +++===+++ 2026-12-03 — Hasan Alizada — HAAL-220: the colour theme of the app (0044).
    # +++===+++ 2026-12-04 — Hasan Alizada — HAAL-227: the update check (0045).
    # +++===+++ 2026-12-06 — Hasan Alizada — HAAL-240: subscription links of calendars (0046).
    # +++===+++ 2026-12-13 — Hasan Alizada — HAAL-255: the start page (0047).
    assert migration_head() == "0048"


def test_the_version_of_an_image_is_the_version_of_its_release(monkeypatch: pytest.MonkeyPatch) -> None:
    """+++===+++ 2026-11-09 — Hasan Alizada — HAAL-154. Seen on the demo stand: the image 1.0.0-rc.3 answered 0.1.0."""
    monkeypatch.setenv("HAALENDAR_VERSION", "9.8.7-rc.6")
    assert importlib.reload(haalendar).__version__ == "9.8.7-rc.6"
    monkeypatch.undo()
    importlib.reload(haalendar)
    dockerfile = (Path(__file__).resolve().parents[2] / "Dockerfile").read_text()
    assert 'HAALENDAR_VERSION="${VERSION}"' in dockerfile


def _found(pattern: str, path: Path) -> str:
    match = re.search(pattern, path.read_text(), re.MULTILINE)
    assert match, f"{pattern} not found in {path.name}"
    return match[1]


def test_one_version_everywhere(monkeypatch: pytest.MonkeyPatch) -> None:
    """+++===+++ 2026-11-11 — Hasan Alizada — HAAL-156. A release sets its number in four files; this keeps them together.

    The backend, the web app, the API contract and the lock file name the same version. The Dockerfile names none: an
    image built without a version (a development build) falls back to these files, a release gets its tag from CI.
    """
    root = Path(__file__).resolve().parents[2]
    monkeypatch.delenv("HAALENDAR_VERSION", raising=False)
    version = importlib.reload(haalendar).__version__
    assert re.fullmatch(r"\d+\.\d+\.\d+", version)
    assert tomllib.loads((root / "backend" / "pyproject.toml").read_text())["project"]["version"] == version
    assert json.loads((root / "frontend" / "package.json").read_text())["version"] == version
    assert _found(r"^  version: (\S+)$", root / "api" / "openapi.yaml") == version
    locked = [
        p
        for p in tomllib.loads((root / "uv.lock").read_text())["package"]
        if p["name"] == "haalendar-backend"
    ]
    assert [p["version"] for p in locked] == [version]
    assert _found(r"^ARG VERSION=(.*)$", root / "Dockerfile") == ""
