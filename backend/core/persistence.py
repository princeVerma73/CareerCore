"""
CareerCore — Persistent state storage (Supabase PostgreSQL + local fallback).

Stores per-user workspace state across 4 Supabase tables:
  - ``user_profiles`` (extracted resume profile_json, email, resume_filename)
  - ``user_match_history`` (career state / matches_json, readiness_score, roadmap_json)
  - ``interview_sessions`` (session_json keyed by session_id + user_id)
  - ``resume_chunks`` (handled via backend.rag.pipeline, purged here)

Automatically falls back to isolated per-user JSON files under
``data/users/<user_slug>/`` when ``DATABASE_URL`` / ``SUPABASE_URL`` is unset
or unreachable.
"""
from __future__ import annotations

import json
import logging
import shutil
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable, TypeVar

from backend.core.auth import DEFAULT_USER_ID, normalize_user_id, safe_user_slug
from backend.core.config import get_settings
from backend.core.db import (
    _pg_available,
    _rest_available,
    get_pg_connection,
    get_supabase_client,
    mark_rest_failure,
)

logger = logging.getLogger(__name__)
T = TypeVar("T")


# ──────────────────────────────────────────────────────────────────────────────
# Local disk helpers (per-user isolated workspace)
# ──────────────────────────────────────────────────────────────────────────────

def get_user_data_dir(user_id: str = DEFAULT_USER_ID) -> Path:
    """Return the local fallback directory for a given user_id."""
    settings = get_settings()
    slug = safe_user_slug(user_id)
    user_dir = settings.data_dir / "users" / slug
    user_dir.mkdir(parents=True, exist_ok=True)
    return user_dir


def get_user_resumes_dir(user_id: str = DEFAULT_USER_ID) -> Path:
    """Return the local uploaded-resumes directory for a given user_id."""
    resumes_dir = get_user_data_dir(user_id) / "resumes"
    resumes_dir.mkdir(parents=True, exist_ok=True)
    return resumes_dir


def _user_interviews_dir(user_id: str = DEFAULT_USER_ID) -> Path:
    d = get_user_data_dir(user_id) / "interviews"
    d.mkdir(parents=True, exist_ok=True)
    return d


def _atomic_write(path: Path, data: Any) -> None:
    """Write JSON atomically (write temp -> rename) to avoid corruption."""
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    try:
        tmp.write_text(json.dumps(data, indent=2, ensure_ascii=False), encoding="utf-8")
        shutil.move(str(tmp), str(path))
    except Exception:
        tmp.unlink(missing_ok=True)
        raise


def _read_json(path: Path, default: Any = None) -> Any:
    """Read JSON from path, returning default if file doesn't exist or is corrupt."""
    if not path.exists():
        return default
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except Exception as exc:
        logger.warning("Could not read %s: %s — returning default", path, exc)
        return default


def _run_with_fallback(
    pg_fn: Callable[[Any], T],
    rest_fn: Callable[[Any], T],
    local_fn: Callable[[], T],
) -> T:
    """Execute against Postgres, then Supabase REST, then local fallback."""
    if _pg_available():
        try:
            with get_pg_connection() as conn:
                return pg_fn(conn)
        except Exception as exc:
            logger.debug("Postgres operation fell back (%s)", exc)

    if _rest_available():
        try:
            client = get_supabase_client()
            if client is not None:
                return rest_fn(client)
        except Exception as exc:
            mark_rest_failure(exc)

    return local_fn()


def get_storage_backend_label() -> str:
    """Describe the active storage backend for diagnostics and summary endpoints."""
    from backend.core.db import active_backend_name

    name = active_backend_name()
    if name == "postgres":
        return "Supabase PostgreSQL + pgvector"
    if name == "supabase":
        return "Supabase REST + pgvector"
    return "Local Disk (JSON & ChromaDB)"


# ──────────────────────────────────────────────────────────────────────────────
# Career State & Roadmap (table: user_match_history)
# ──────────────────────────────────────────────────────────────────────────────

def _fetch_latest_history_pg(conn: Any, uid: str) -> dict | None:
    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT id::text, readiness_score, matches_json, roadmap_json
            FROM public.user_match_history
            WHERE user_id = %s
            ORDER BY created_at DESC
            LIMIT 1
            """,
            (uid,),
        )
        row = cur.fetchone()
    if not row:
        return None
    return {
        "id": row[0],
        "readiness_score": float(row[1]) if row[1] is not None else None,
        "matches_json": row[2] or {},
        "roadmap_json": row[3] or [],
    }


def load_career_state(user_id: str = DEFAULT_USER_ID) -> dict:
    """Load persisted career state dict for user_id, or return empty dict."""
    uid = normalize_user_id(user_id)

    def pg(conn: Any) -> dict:
        row = _fetch_latest_history_pg(conn, uid)
        data = row["matches_json"] if row else {}
        return data if isinstance(data, dict) else {}

    def rest(client: Any) -> dict:
        res = (
            client.table("user_match_history")
            .select("matches_json")
            .eq("user_id", uid)
            .order("created_at", desc=True)
            .limit(1)
            .execute()
        )
        data = (res.data[0].get("matches_json") if res.data else {}) or {}
        return data if isinstance(data, dict) else {}

    def local() -> dict:
        return _read_json(get_user_data_dir(uid) / "career_state.json", {})

    return _run_with_fallback(pg, rest, local)


def save_career_state(
    state_dict: dict,
    user_id: str = DEFAULT_USER_ID,
    readiness_score: float | None = None,
) -> None:
    """Persist career state snapshot to disk / user_match_history."""
    uid = normalize_user_id(user_id)
    payload = dict(state_dict)
    payload["last_updated"] = datetime.now(timezone.utc).isoformat()
    score = readiness_score if readiness_score is not None else payload.get("market_skill_coverage")

    def pg(conn: Any) -> None:
        latest = _fetch_latest_history_pg(conn, uid)
        existing_roadmap = latest["roadmap_json"] if latest else []
        with conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO public.user_match_history (user_id, readiness_score, matches_json, roadmap_json)
                VALUES (%s, %s, %s::jsonb, %s::jsonb)
                """,
                (uid, score, json.dumps(payload), json.dumps(existing_roadmap)),
            )

    def rest(client: Any) -> None:
        prev = (
            client.table("user_match_history")
            .select("roadmap_json")
            .eq("user_id", uid)
            .order("created_at", desc=True)
            .limit(1)
            .execute()
        )
        existing_roadmap = (prev.data[0].get("roadmap_json") if prev.data else []) or []
        client.table("user_match_history").insert({
            "user_id": uid,
            "readiness_score": score,
            "matches_json": payload,
            "roadmap_json": existing_roadmap,
        }).execute()

    def local() -> None:
        _atomic_write(get_user_data_dir(uid) / "career_state.json", payload)

    _run_with_fallback(pg, rest, local)
    logger.info("Career state saved for user_id=%s", uid)


def clear_career_state(user_id: str = DEFAULT_USER_ID) -> None:
    """Remove persisted career state for user_id."""
    uid = normalize_user_id(user_id)

    def pg(conn: Any) -> None:
        with conn.cursor() as cur:
            cur.execute(
                "UPDATE public.user_match_history SET matches_json = '{}'::jsonb, readiness_score = NULL WHERE user_id = %s",
                (uid,),
            )

    def rest(client: Any) -> None:
        client.table("user_match_history").update({
            "matches_json": {},
            "readiness_score": None,
        }).eq("user_id", uid).execute()

    def local() -> None:
        p = get_user_data_dir(uid) / "career_state.json"
        if p.exists():
            p.unlink()

    _run_with_fallback(pg, rest, local)


def load_roadmap(user_id: str = DEFAULT_USER_ID) -> list[dict]:
    """Load persisted roadmap missions list for user_id."""
    uid = normalize_user_id(user_id)

    def pg(conn: Any) -> list[dict]:
        row = _fetch_latest_history_pg(conn, uid)
        data = row["roadmap_json"] if row else []
        return data if isinstance(data, list) else []

    def rest(client: Any) -> list[dict]:
        res = (
            client.table("user_match_history")
            .select("roadmap_json")
            .eq("user_id", uid)
            .order("created_at", desc=True)
            .limit(1)
            .execute()
        )
        data = (res.data[0].get("roadmap_json") if res.data else []) or []
        return data if isinstance(data, list) else []

    def local() -> list[dict]:
        data = _read_json(get_user_data_dir(uid) / "roadmap.json", [])
        return data if isinstance(data, list) else []

    return _run_with_fallback(pg, rest, local)


def save_roadmap(missions: list[dict], user_id: str = DEFAULT_USER_ID) -> None:
    """Persist roadmap missions list for user_id."""
    uid = normalize_user_id(user_id)

    def pg(conn: Any) -> None:
        latest = _fetch_latest_history_pg(conn, uid)
        with conn.cursor() as cur:
            if latest:
                cur.execute(
                    """
                    UPDATE public.user_match_history
                    SET roadmap_json = %s::jsonb
                    WHERE id = %s::uuid AND user_id = %s
                    """,
                    (json.dumps(missions), latest["id"], uid),
                )
            else:
                cur.execute(
                    """
                    INSERT INTO public.user_match_history (user_id, matches_json, roadmap_json)
                    VALUES (%s, '{}'::jsonb, %s::jsonb)
                    """,
                    (uid, json.dumps(missions)),
                )

    def rest(client: Any) -> None:
        prev = (
            client.table("user_match_history")
            .select("id")
            .eq("user_id", uid)
            .order("created_at", desc=True)
            .limit(1)
            .execute()
        )
        if prev.data:
            row_id = prev.data[0]["id"]
            client.table("user_match_history").update({"roadmap_json": missions}).eq("id", row_id).eq("user_id", uid).execute()
        else:
            client.table("user_match_history").insert({
                "user_id": uid,
                "matches_json": {},
                "roadmap_json": missions,
            }).execute()

    def local() -> None:
        _atomic_write(get_user_data_dir(uid) / "roadmap.json", missions)

    _run_with_fallback(pg, rest, local)


def update_mission_status(
    mission_id: str,
    status: str,
    notes: str = "",
    user_id: str = DEFAULT_USER_ID,
) -> bool:
    """Update the status of a specific mission by ID for user_id."""
    missions = load_roadmap(user_id=user_id)
    for m in missions:
        if m.get("id") == mission_id:
            m["status"] = status
            if notes:
                m["notes"] = notes
            m["updated_at"] = datetime.now(timezone.utc).isoformat()
            save_roadmap(missions, user_id=user_id)
            return True
    return False


# ──────────────────────────────────────────────────────────────────────────────
# Interview Sessions (table: interview_sessions)
# ──────────────────────────────────────────────────────────────────────────────

def _session_path(session_id: str, user_id: str = DEFAULT_USER_ID) -> Path:
    return _user_interviews_dir(user_id) / f"{session_id}.json"


def load_interview_session(session_id: str, user_id: str = DEFAULT_USER_ID) -> dict | None:
    """Load an interview session by ID scoped to user_id."""
    uid = normalize_user_id(user_id)

    def pg(conn: Any) -> dict | None:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT session_json
                FROM public.interview_sessions
                WHERE session_id = %s AND user_id = %s
                """,
                (session_id, uid),
            )
            row = cur.fetchone()
        return row[0] if row else None

    def rest(client: Any) -> dict | None:
        res = (
            client.table("interview_sessions")
            .select("session_json")
            .eq("session_id", session_id)
            .eq("user_id", uid)
            .limit(1)
            .execute()
        )
        return res.data[0]["session_json"] if res.data else None

    def local() -> dict | None:
        return _read_json(_session_path(session_id, uid))

    return _run_with_fallback(pg, rest, local)


def save_interview_session(session: dict, user_id: str = DEFAULT_USER_ID) -> None:
    """Save an interview session scoped to user_id."""
    uid = normalize_user_id(user_id)
    session_id = session.get("session_id") or session.get("id")
    if not session_id:
        raise ValueError("Interview session must have a 'session_id' field")
    payload = dict(session)
    payload["user_id"] = uid
    payload["updated_at"] = datetime.now(timezone.utc).isoformat()

    def pg(conn: Any) -> None:
        with conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO public.interview_sessions (session_id, user_id, session_json, updated_at)
                VALUES (%s, %s, %s::jsonb, NOW())
                ON CONFLICT (session_id) DO UPDATE
                SET session_json = EXCLUDED.session_json,
                    updated_at = NOW()
                WHERE public.interview_sessions.user_id = EXCLUDED.user_id
                """,
                (session_id, uid, json.dumps(payload)),
            )

    def rest(client: Any) -> None:
        existing = (
            client.table("interview_sessions")
            .select("session_id, user_id")
            .eq("session_id", session_id)
            .limit(1)
            .execute()
        )
        if existing.data:
            if existing.data[0].get("user_id") != uid:
                raise PermissionError("Cannot overwrite another user's interview session.")
            client.table("interview_sessions").update({
                "session_json": payload,
                "updated_at": payload["updated_at"],
            }).eq("session_id", session_id).eq("user_id", uid).execute()
        else:
            client.table("interview_sessions").insert({
                "session_id": session_id,
                "user_id": uid,
                "session_json": payload,
                "updated_at": payload["updated_at"],
            }).execute()

    def local() -> None:
        _atomic_write(_session_path(session_id, uid), payload)

    _run_with_fallback(pg, rest, local)


def list_interview_sessions(user_id: str = DEFAULT_USER_ID) -> list[dict]:
    """Return all saved interview sessions for user_id, newest first."""
    uid = normalize_user_id(user_id)

    def pg(conn: Any) -> list[dict]:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT session_json
                FROM public.interview_sessions
                WHERE user_id = %s
                ORDER BY updated_at DESC
                """,
                (uid,),
            )
            return [r[0] for r in cur.fetchall() if r[0]]

    def rest(client: Any) -> list[dict]:
        res = (
            client.table("interview_sessions")
            .select("session_json")
            .eq("user_id", uid)
            .order("updated_at", desc=True)
            .execute()
        )
        return [r["session_json"] for r in (res.data or []) if r.get("session_json")]

    def local() -> list[dict]:
        sessions = []
        for f in sorted(_user_interviews_dir(uid).glob("*.json"), reverse=True):
            data = _read_json(f)
            if data:
                sessions.append(data)
        return sessions

    return _run_with_fallback(pg, rest, local)


def delete_interview_session(session_id: str, user_id: str = DEFAULT_USER_ID) -> bool:
    """Delete a session owned by user_id. Returns True if found and deleted."""
    uid = normalize_user_id(user_id)

    def pg(conn: Any) -> bool:
        with conn.cursor() as cur:
            cur.execute(
                "DELETE FROM public.interview_sessions WHERE session_id = %s AND user_id = %s",
                (session_id, uid),
            )
            return cur.rowcount > 0

    def rest(client: Any) -> bool:
        res = (
            client.table("interview_sessions")
            .delete()
            .eq("session_id", session_id)
            .eq("user_id", uid)
            .execute()
        )
        return bool(res.data)

    def local() -> bool:
        path = _session_path(session_id, uid)
        if path.exists():
            path.unlink()
            return True
        return False

    return _run_with_fallback(pg, rest, local)


# ──────────────────────────────────────────────────────────────────────────────
# Resume metadata cache (table: user_profiles)
# ──────────────────────────────────────────────────────────────────────────────

def _resume_meta_path(user_id: str = DEFAULT_USER_ID) -> Path:
    return get_user_data_dir(user_id) / "resume_meta.json"


def load_resume_meta(user_id: str = DEFAULT_USER_ID) -> dict:
    """Load cached resume analysis result for user_id."""
    uid = normalize_user_id(user_id)

    def pg(conn: Any) -> dict:
        with conn.cursor() as cur:
            cur.execute(
                "SELECT profile_json, resume_filename FROM public.user_profiles WHERE user_id = %s",
                (uid,),
            )
            row = cur.fetchone()
        if not row or not row[0]:
            return {}
        profile = dict(row[0])
        if row[1] and "resume_filename" not in profile:
            profile["resume_filename"] = row[1]
        return profile

    def rest(client: Any) -> dict:
        res = (
            client.table("user_profiles")
            .select("profile_json, resume_filename")
            .eq("user_id", uid)
            .limit(1)
            .execute()
        )
        if not res.data:
            return {}
        profile = dict(res.data[0].get("profile_json") or {})
        if not profile:
            return {}
        if res.data[0].get("resume_filename") and "resume_filename" not in profile:
            profile["resume_filename"] = res.data[0]["resume_filename"]
        return profile

    def local() -> dict:
        return _read_json(_resume_meta_path(uid), {})

    return _run_with_fallback(pg, rest, local)


def save_resume_meta(
    analysis_dict: dict,
    user_id: str = DEFAULT_USER_ID,
    *,
    email: str | None = None,
    resume_filename: str | None = None,
) -> None:
    """Cache resume analysis result in user_profiles for user_id."""
    uid = normalize_user_id(user_id)
    payload = dict(analysis_dict)
    payload["cached_at"] = datetime.now(timezone.utc).isoformat()
    resolved_email = email or (uid if "@" in uid else None)
    resolved_filename = resume_filename or payload.get("resume_filename")

    def pg(conn: Any) -> None:
        with conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO public.user_profiles (user_id, email, resume_filename, profile_json, updated_at)
                VALUES (%s, %s, %s, %s::jsonb, NOW())
                ON CONFLICT (user_id) DO UPDATE
                SET email = COALESCE(EXCLUDED.email, public.user_profiles.email),
                    resume_filename = COALESCE(EXCLUDED.resume_filename, public.user_profiles.resume_filename),
                    profile_json = EXCLUDED.profile_json,
                    updated_at = NOW()
                """,
                (uid, resolved_email, resolved_filename, json.dumps(payload)),
            )

    def rest(client: Any) -> None:
        row: dict[str, Any] = {
            "user_id": uid,
            "profile_json": payload,
            "updated_at": payload["cached_at"],
        }
        if resolved_email is not None:
            row["email"] = resolved_email
        if resolved_filename is not None:
            row["resume_filename"] = resolved_filename
        client.table("user_profiles").upsert(row, on_conflict="user_id").execute()

    def local() -> None:
        _atomic_write(_resume_meta_path(uid), payload)

    _run_with_fallback(pg, rest, local)


def clear_resume_meta(user_id: str = DEFAULT_USER_ID) -> None:
    """Remove cached resume analysis for user_id."""
    uid = normalize_user_id(user_id)

    def pg(conn: Any) -> None:
        with conn.cursor() as cur:
            cur.execute("DELETE FROM public.user_profiles WHERE user_id = %s", (uid,))

    def rest(client: Any) -> None:
        client.table("user_profiles").delete().eq("user_id", uid).execute()

    def local() -> None:
        p = _resume_meta_path(uid)
        if p.exists():
            p.unlink()

    _run_with_fallback(pg, rest, local)


# ──────────────────────────────────────────────────────────────────────────────
# Full User Purge (across all 4 tables + local workspace)
# ──────────────────────────────────────────────────────────────────────────────

def purge_user_rows(user_id: str = DEFAULT_USER_ID) -> list[str]:
    """
    Delete all rows belonging strictly to ``user_id`` across:
    ``user_profiles``, ``user_match_history``, ``interview_sessions``,
    and ``resume_chunks``, plus any local workspace files.

    Returns a list of error strings (empty if clean).
    """
    uid = normalize_user_id(user_id)
    errors: list[str] = []

    # Cloud database tables (Postgres or Supabase REST)
    if _pg_available():
        try:
            with get_pg_connection() as conn:
                with conn.cursor() as cur:
                    for table in (
                        "resume_chunks",
                        "interview_sessions",
                        "user_match_history",
                        "user_profiles",
                    ):
                        cur.execute(f"DELETE FROM public.{table} WHERE user_id = %s", (uid,))
        except Exception as exc:
            logger.debug("Postgres purge skipped/failed (%s)", exc)

    if _rest_available():
        try:
            client = get_supabase_client()
            if client is not None:
                for table in (
                    "resume_chunks",
                    "interview_sessions",
                    "user_match_history",
                    "user_profiles",
                ):
                    client.table(table).delete().eq("user_id", uid).execute()
        except Exception as exc:
            mark_rest_failure(exc)

    # Always clean local workspace files & Chroma chunks for this user_id
    try:
        from backend.rag.pipeline import clear_user_resume_chunks
        clear_user_resume_chunks(user_id=uid)
    except Exception as exc:
        errors.append(f"Vector store: {exc}")

    try:
        resumes_dir = get_user_resumes_dir(uid)
        for f in resumes_dir.glob("*"):
            if f.is_file():
                f.unlink(missing_ok=True)
    except Exception as exc:
        errors.append(f"Resume files: {exc}")

    try:
        p = _resume_meta_path(uid)
        if p.exists():
            p.unlink()
    except Exception as exc:
        errors.append(f"Resume meta: {exc}")

    try:
        cs_path = get_user_data_dir(uid) / "career_state.json"
        if cs_path.exists():
            cs_path.unlink()
    except Exception as exc:
        errors.append(f"Career state: {exc}")

    try:
        rm_path = get_user_data_dir(uid) / "roadmap.json"
        if rm_path.exists():
            rm_path.unlink()
    except Exception as exc:
        errors.append(f"Roadmap: {exc}")

    try:
        for f in _user_interviews_dir(uid).glob("*.json"):
            f.unlink(missing_ok=True)
    except Exception as exc:
        errors.append(f"Interviews: {exc}")

    try:
        cj = get_user_data_dir(uid) / "custom_jobs.json"
        if cj.exists():
            cj.unlink()
    except Exception as exc:
        errors.append(f"Custom jobs: {exc}")

    return errors


# ──────────────────────────────────────────────────────────────────────────────
# Per-user Custom Jobs
# ──────────────────────────────────────────────────────────────────────────────

def load_custom_jobs(user_id: str = DEFAULT_USER_ID) -> list[dict]:
    """Load custom job descriptions created by ``user_id``."""
    uid = normalize_user_id(user_id)
    data = _read_json(get_user_data_dir(uid) / "custom_jobs.json", [])
    return data if isinstance(data, list) else []


def save_custom_job(job_dict: dict, user_id: str = DEFAULT_USER_ID) -> dict:
    """Append or update a custom job description for ``user_id``."""
    uid = normalize_user_id(user_id)
    jobs = load_custom_jobs(uid)
    jobs = [j for j in jobs if str(j.get("job_id")) != str(job_dict.get("job_id"))]
    jobs.insert(0, job_dict)
    _atomic_write(get_user_data_dir(uid) / "custom_jobs.json", jobs)
    return job_dict


def delete_custom_job(job_id: str, user_id: str = DEFAULT_USER_ID) -> bool:
    """Delete a custom job owned by ``user_id``."""
    uid = normalize_user_id(user_id)
    jobs = load_custom_jobs(uid)
    remaining = [j for j in jobs if str(j.get("job_id")) != str(job_id)]
    if len(remaining) == len(jobs):
        return False
    _atomic_write(get_user_data_dir(uid) / "custom_jobs.json", remaining)
    return True
