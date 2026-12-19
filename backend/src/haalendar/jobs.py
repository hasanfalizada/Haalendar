"""Background jobs on PostgreSQL with Procrastinate (ADR-0003, maintainer decision D-48).

+++===+++ 2026-10-18 — Hasan Alizada — HAAL-043. Each process builds its Procrastinate app with its own connection
(make_job_app): the API defers jobs (JobQueue), the worker process (`haalendar-worker`) runs them. Jobs connect as the
application role, so row-level security applies to everything they read. Today: building data export archives. The
queue keeps finished jobs (no deletion); only the worker registry is service data that the library cleans up itself
(haalendar.security.no_delete.SERVICE_TABLES).
+++===+++ 2026-10-28 — Hasan Alizada — HAAL-091. Reminders (D-79): a periodic task every minute checks and fires due
reminders (haalendar.planning.reminders.check_reminders) on its own queue, one run at a time.
+++===+++ 2026-12-02 — Hasan Alizada — HAAL-204. The worker outlives a lost database: when the database refuses
connections for a moment (the demo's reset, a restart of PostgreSQL), Procrastinate stops its worker; serve() starts it
again in the same process after a growing pause, instead of leaving the restart to Docker.
+++===+++ 2026-12-04 12:00 +04 — Hasan Alizada — HAAL-227. The update check (D-144): once a day and when the worker
starts, on its own queue (haalendar.updates.service.check).
"""

from __future__ import annotations

import asyncio
import contextlib
import signal
import sys
import time
import uuid
from typing import Any

import psycopg
from procrastinate import App, PsycopgConnector
from procrastinate.exceptions import AlreadyEnqueued, ConnectorException
from sqlalchemy.engine import make_url

from haalendar.config import Settings, load_settings
from haalendar.logging import configure_logging, get_logger

log = get_logger(__name__)

EXPORT_QUEUE = "exports"
BUILD_EXPORT = "build_export"
REMINDER_QUEUE = "reminders"
CHECK_REMINDERS = "check_reminders"
UPDATE_QUEUE = "updates"
CHECK_UPDATE = "check_update"
# +++===+++ 2026-12-19 — Hasan Alizada — HAAL-269 (D-163). Subscribed calendars: every minute the links due are read
# again, on their own queue, one run at a time (haalendar.planning.subscriptions.refresh_due).
SUBSCRIPTION_QUEUE = "subscriptions"
REFRESH_SUBSCRIPTIONS = "refresh_subscriptions"
WORKER_QUEUES = [EXPORT_QUEUE, REMINDER_QUEUE, UPDATE_QUEUE, SUBSCRIPTION_QUEUE]
# +++===+++ 2026-11-01 — Hasan Alizada — HAAL-150. A worker updates its heartbeat every 10 s (Procrastinate default).
HEARTBEAT_MAX_AGE_SECONDS = 60
# +++===+++ 2026-12-02 — Hasan Alizada — HAAL-204. Pauses before starting a stopped worker again; back to the first
# after a run that lasted a minute (a heartbeat is at most 60 s old, so a demo reset of a second goes unnoticed).
RESTART_DELAYS_SECONDS = (1.0, 2.0, 5.0, 10.0, 30.0)
STABLE_RUN_SECONDS = 60.0


def connector_for(settings: Settings, pool_size: int = 4) -> PsycopgConnector:
    """Connector on the application role."""
    url = make_url(settings.database_url.get_secret_value()).set(drivername="postgresql")
    return PsycopgConnector(
        conninfo=url.render_as_string(hide_password=False), min_size=1, max_size=pool_size
    )


def make_job_app(settings: Settings, pool_size: int = 4) -> App:
    """The Procrastinate app of this process with its task definitions."""
    app = App(connector=connector_for(settings, pool_size))

    @app.task(name=BUILD_EXPORT, queue=EXPORT_QUEUE, retry=2)
    async def build_export(export_id: str, owner_id: str) -> None:
        from haalendar.exports.service import build  # the export code is loaded only where jobs run

        await build(settings, uuid.UUID(export_id), uuid.UUID(owner_id))

    sessions: list[Any] = []  # one session factory per process, made on the first run

    @app.periodic(cron="* * * * *")
    @app.task(name=CHECK_REMINDERS, queue=REMINDER_QUEUE, queueing_lock=CHECK_REMINDERS)
    async def check_reminders(timestamp: int) -> None:
        from haalendar.db import create_engine, create_session_factory
        from haalendar.planning.reminders import check_reminders as run

        if not sessions:
            sessions.append(create_session_factory(create_engine(settings)))
        await run(sessions[0], settings=settings)

    @app.periodic(cron="* * * * *")
    @app.task(name=REFRESH_SUBSCRIPTIONS, queue=SUBSCRIPTION_QUEUE, queueing_lock=REFRESH_SUBSCRIPTIONS)
    async def refresh_subscriptions(timestamp: int) -> None:
        from haalendar.db import create_engine, create_session_factory
        from haalendar.planning.subscriptions import refresh_due

        if not sessions:
            sessions.append(create_session_factory(create_engine(settings)))
        await refresh_due(sessions[0], settings)

    # Once a day at a quiet hour (UTC); the worker also queues one check when it starts (serve).
    @app.periodic(cron="17 4 * * *")
    @app.task(name=CHECK_UPDATE, queue=UPDATE_QUEUE, queueing_lock=CHECK_UPDATE)
    async def check_update(timestamp: int = 0) -> None:
        from haalendar.db import create_engine, create_session_factory
        from haalendar.updates.service import check

        if not sessions:
            sessions.append(create_session_factory(create_engine(settings)))
        await check(sessions[0], settings)

    return app


class JobQueue:
    """The API side of the queue: the connection pool opens on the first deferred job (the API also starts while the
    database is unreachable — offline-first clients, readiness reports it) and closes with the app."""

    def __init__(self, settings: Settings) -> None:
        self.app = make_job_app(settings, pool_size=2)
        self._opened = False
        self._lock = asyncio.Lock()

    async def _ensure_open(self) -> None:
        async with self._lock:
            if not self._opened:
                await self.app.open_async()
                self._opened = True

    async def close(self) -> None:
        if self._opened:
            await self.app.connector.close_async()
            self._opened = False

    async def defer_export(self, export_id: uuid.UUID, owner_id: uuid.UUID) -> int:
        await self._ensure_open()
        job_id = await self.app.configure_task(BUILD_EXPORT, queueing_lock=f"export:{export_id}").defer_async(
            export_id=str(export_id), owner_id=str(owner_id)
        )
        log.info("export_job_deferred", export_id=str(export_id), job_id=job_id)
        return job_id


def worker_alive(settings: Settings) -> bool:
    """A worker has updated its heartbeat in the last minute (the compose health check of the worker service)."""
    url = make_url(settings.database_url.get_secret_value()).set(drivername="postgresql")
    with psycopg.connect(url.render_as_string(hide_password=False), connect_timeout=5) as conn:
        row = conn.execute(
            "SELECT count(*) FROM procrastinate_workers WHERE last_heartbeat > now() - make_interval(secs => %s)",
            (HEARTBEAT_MAX_AGE_SECONDS,),
        ).fetchone()
    return bool(row and row[0])


async def serve(
    settings: Settings, stop: asyncio.Event, delays: tuple[float, ...] = RESTART_DELAYS_SECONDS
) -> None:
    """Run queued jobs until `stop` is set; a worker that stops on its own (Procrastinate stops it when its database
    connection fails, e.g. while the demo's reset swaps the database) is started again after a pause from `delays`.
    Setting `stop` lets the current job finish first, as a stop signal to Procrastinate does."""
    app = make_job_app(settings)
    async with app.open_async():
        log.info("worker_started", queues=WORKER_QUEUES)
        await _queue_update_check(app, settings)
        attempt = 0
        while not stop.is_set():
            started = time.monotonic()
            worker = asyncio.create_task(
                app.run_worker_async(queues=WORKER_QUEUES, install_signal_handlers=False), name="worker"
            )
            stopping = asyncio.create_task(stop.wait(), name="stop requested")
            await asyncio.wait({worker, stopping}, return_when=asyncio.FIRST_COMPLETED)
            if stop.is_set():
                worker.cancel()  # Procrastinate turns the cancel into a graceful stop
                await asyncio.gather(worker, return_exceptions=True)
                break
            stopping.cancel()
            error = worker.exception()
            if time.monotonic() - started >= STABLE_RUN_SECONDS:
                attempt = 0
            delay = delays[min(attempt, len(delays) - 1)]
            attempt += 1
            log.warning(
                "worker_restarting",
                attempt=attempt,
                after_seconds=delay,
                error=repr(error) if error else None,
            )
            with contextlib.suppress(TimeoutError):
                await asyncio.wait_for(stop.wait(), timeout=delay)
    log.info("worker_stopped")


async def _queue_update_check(app: App, settings: Settings) -> None:
    """One update check when the worker starts, so a new installation or an upgrade does not wait for the night."""
    from haalendar.updates.service import enabled

    if not enabled(settings):
        return
    try:
        await app.configure_task(CHECK_UPDATE, queueing_lock=CHECK_UPDATE).defer_async()
    except (
        AlreadyEnqueued,
        ConnectorException,
    ) as error:  # queued already, or the database is away: the night run follows
        log.info("update_check_not_queued", error=type(error).__name__)


def run_worker() -> None:
    """Entry point `haalendar-worker`: run queued jobs until stopped (SIGINT/SIGTERM finish the current job first).
    `haalendar-worker check` exits 0 when a worker is alive (heartbeat), 1 otherwise (HAAL-150 health check)."""
    settings = load_settings()
    if sys.argv[1:] == ["check"]:
        sys.exit(0 if worker_alive(settings) else 1)
    configure_logging(settings)

    async def main() -> None:
        stop = asyncio.Event()
        loop = asyncio.get_running_loop()
        for signum in (signal.SIGINT, signal.SIGTERM):
            loop.add_signal_handler(signum, stop.set)
        await serve(settings, stop)

    asyncio.run(main())
