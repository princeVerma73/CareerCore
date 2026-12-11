"""
CareerCore — Supabase (PostgreSQL + pgvector & REST) connection helper.

Provides a lightweight connection layer for ``psycopg`` (direct PostgreSQL +
pgvector) and ``supabase-py`` (Supabase Auth & PostgREST fallback), with
automatic local fallback when ``DATABASE_URL`` / ``SUPABASE_URL`` is unset or
unreachable.
"""
from __future__ import annotations

import logging
import time
from contextlib import contextmanager
from typing import Any, Iterator

from backend.core.config import get_settings

logger = logging.getLogger(__name__)

# Short cooldown after a failed network attempt so requests fall back immediately
# instead of blocking repeatedly on an unreachable host.
_RETRY_COOLDOWN_SECONDS = 60.0
_last_pg_failure_at: float = 0.0
_last_rest_failure_at: float = 0.0
_schema_initialized: bool = False


def reset_db_circuit_breaker() -> None:
    """Reset cached connection failure state (primarily for tests)."""
    global _last_pg_failure_at, _last_rest_failure_at, _schema_initialized
    _last_pg_failure_at = 0.0
    _last_rest_failure_at = 0.0
    _schema_initialized = False


def _pg_available() -> bool:
    settings = get_settings()
    if not settings.database_configured:
        return False
    if _last_pg_failure_at and (time.monotonic() - _last_pg_failure_at) < _RETRY_COOLDOWN_SECONDS:
        return False
    return True


def _rest_available() -> bool:
    settings = get_settings()
    if not settings.supabase_configured:
        return False
    if _last_rest_failure_at and (time.monotonic() - _last_rest_failure_at) < _RETRY_COOLDOWN_SECONDS:
        return False
    return True


@contextmanager
def get_pg_connection() -> Iterator[Any]:
    """
    Yield an open ``psycopg`` connection with autocommit disabled (commits on exit).

    Raises ``RuntimeError`` if ``DATABASE_URL`` is unset or unreachable.
    """
    global _last_pg_failure_at, _schema_initialized

    if not _pg_available():
        raise RuntimeError("PostgreSQL connection unavailable.")

    import psycopg

    settings = get_settings()
    try:
        conn = psycopg.connect(settings.database_url, connect_timeout=3)
    except Exception as exc:
        _last_pg_failure_at = time.monotonic()
        logger.warning("PostgreSQL unreachable (%s); falling back.", exc)
        raise RuntimeError(f"PostgreSQL unreachable: {exc}") from exc

    try:
        if not _schema_initialized:
            _ensure_pg_schema(conn)
            _schema_initialized = True
        yield conn
        conn.commit()
    except Exception:
        try:
            conn.rollback()
        except Exception:
            pass
        raise
    finally:
        conn.close()


def _ensure_pg_schema(conn: Any) -> None:
    """Idempotently ensure required tables and pgvector extension exist."""
    ddl = """
    CREATE EXTENSION IF NOT EXISTS vector;

    CREATE TABLE IF NOT EXISTS public.user_profiles (
        user_id TEXT PRIMARY KEY,
        email TEXT,
        resume_filename TEXT,
        profile_json JSONB NOT NULL DEFAULT '{}'::jsonb,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS public.user_match_history (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id TEXT NOT NULL,
        readiness_score NUMERIC,
        matches_json JSONB NOT NULL DEFAULT '{}'::jsonb,
        roadmap_json JSONB NOT NULL DEFAULT '[]'::jsonb,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS idx_user_match_history_user_created
        ON public.user_match_history (user_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS public.interview_sessions (
        session_id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        session_json JSONB NOT NULL DEFAULT '{}'::jsonb,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS idx_interview_sessions_user_updated
        ON public.interview_sessions (user_id, updated_at DESC);

    CREATE TABLE IF NOT EXISTS public.resume_chunks (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id TEXT NOT NULL,
        chunk_index INTEGER NOT NULL,
        content TEXT NOT NULL,
        embedding VECTOR(768),
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS idx_resume_chunks_user_idx
        ON public.resume_chunks (user_id, chunk_index);
    """
    with conn.cursor() as cur:
        cur.execute(ddl)
    conn.commit()


def get_supabase_client(*, use_anon_key: bool = False) -> Any | None:
    """Return a configured ``supabase.Client`` or ``None`` if not configured."""
    settings = get_settings()
    if not settings.supabase_configured:
        return None
    key = settings.supabase_anon_key if use_anon_key else (settings.supabase_service_role_key or settings.supabase_anon_key)
    if not key:
        return None
    from supabase import create_client
    return create_client(settings.supabase_url, key)


def mark_rest_failure(exc: Exception) -> None:
    """Record a Supabase REST failure to enable fast local fallback."""
    global _last_rest_failure_at
    _last_rest_failure_at = time.monotonic()
    logger.warning("Supabase REST unavailable (%s); falling back to local storage.", exc)


def is_postgres_active() -> bool:
    """Return True if direct PostgreSQL connection succeeds right now."""
    if not _pg_available():
        return False
    try:
        with get_pg_connection():
            return True
    except Exception:
        return False


def is_supabase_rest_active() -> bool:
    """Return True if Supabase PostgREST tables are accessible right now."""
    if not _rest_available():
        return False
    try:
        client = get_supabase_client()
        if client is None:
            return False
        client.table("user_profiles").select("user_id").limit(1).execute()
        return True
    except Exception as exc:
        mark_rest_failure(exc)
        return False


def active_backend_name() -> str:
    """Return the active storage backend: 'postgres', 'supabase', or 'local'."""
    if _pg_available() and is_postgres_active():
        return "postgres"
    if _rest_available() and is_supabase_rest_active():
        return "supabase"
    return "local"
