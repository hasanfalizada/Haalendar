#!/bin/sh
# +++===+++ 2026-11-01 — Hasan Alizada — HAAL-150. One image, one role per container (ADR-0004):
#   api          the HTTP API, the live stream and the web app (default)
#   worker       background jobs: reminders, data exports
#   check-worker health check of the worker (a heartbeat in the last minute)
#   migrate      the application database role (haalendar-db-bootstrap), then the migrations, then the secrets
#                after a change of HAALENDAR_SECRET_KEY (haalendar-rotate-secrets, HAAL-198); exits when done
#   demo         +++===+++ 2026-11-09 — Hasan Alizada — HAAL-154. The resets of the public demo (compose.demo.yaml)
# Anything else runs as a command (e.g. `docker compose run --rm app sh`).
set -eu
case "${1:-api}" in
  api) exec haalendar-api ;;
  worker) exec haalendar-worker ;;
  check-worker) exec haalendar-worker check ;;
  demo) exec haalendar-demo ;;
  migrate)
    haalendar-db-bootstrap
    cd /app/backend
    alembic upgrade head
    # HAAL-198 (D-131): the secrets in the database follow a change of HAALENDAR_SECRET_KEY.
    exec haalendar-rotate-secrets
    ;;
  *) exec "$@" ;;
esac
