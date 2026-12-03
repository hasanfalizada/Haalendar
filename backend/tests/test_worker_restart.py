"""The worker outlives a database that refuses connections for a moment (marker `db`).

+++===+++ 2026-12-02 — Hasan Alizada — HAAL-204. The demo's reset closes the database to new connections and ends
every open one; Procrastinate then stops its worker. serve() starts it again in the same process.
"""

from __future__ import annotations

import asyncio
import time
from collections.abc import Callable

import psycopg
import pytest
from psycopg import sql as pgsql
from sqlalchemy.engine import make_url

from haalendar import jobs

from .account_helpers import sql
from .conftest import make_settings

pytestmark = pytest.mark.db


def _on_server(owner_db_url: str) -> str:
    return (
        make_url(owner_db_url)
        .set(drivername="postgresql", database="postgres")
        .render_as_string(hide_password=False)
    )


def _live_workers(db_url: str) -> list[int]:
    rows = sql(
        db_url, "SELECT id FROM procrastinate_workers WHERE last_heartbeat > now() - interval '1 minute'"
    )
    return [int(str(row[0])) for row in rows]


async def _until(check: Callable[[], bool], seconds: float = 30.0) -> None:
    deadline = time.monotonic() + seconds
    while not check():
        assert time.monotonic() < deadline, "timed out"
        await asyncio.sleep(0.2)


def test_the_worker_starts_again_after_the_database_refused_connections(
    clean_db: str, owner_db_url: str
) -> None:
    settings = make_settings(database_url=clean_db)
    database = pgsql.Identifier(make_url(clean_db).database or "")
    before = _live_workers(clean_db)

    async def scenario() -> None:
        stop = asyncio.Event()
        serving = asyncio.create_task(jobs.serve(settings, stop, delays=(0.5,)))
        await _until(lambda: len(_live_workers(clean_db)) > len(before))
        first = max(_live_workers(clean_db))

        # As the demo's reset does (haalendar.demo.reset.swap): no new connections, the open ones ended.
        with psycopg.connect(_on_server(owner_db_url), autocommit=True) as conn:
            conn.execute(pgsql.SQL("ALTER DATABASE {} ALLOW_CONNECTIONS false").format(database))
            try:
                conn.execute(
                    "SELECT pg_terminate_backend(pid) FROM pg_stat_activity "
                    "WHERE datname = %s AND pid <> pg_backend_pid()",
                    (make_url(clean_db).database,),
                )
                await asyncio.sleep(1.5)
            finally:
                conn.execute(pgsql.SQL("ALTER DATABASE {} ALLOW_CONNECTIONS true").format(database))

        await _until(lambda: any(worker > first for worker in _live_workers(clean_db)))
        assert not serving.done()  # the same process, not a restart from outside

        stop.set()
        await asyncio.wait_for(serving, timeout=30)

    asyncio.run(scenario())
