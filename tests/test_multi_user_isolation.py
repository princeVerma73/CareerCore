"""
Tests for skill alias normalization integration and multi-user workspace isolation.
"""
from __future__ import annotations

from contextlib import contextmanager
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from backend.core import db as db_module
from backend.core import persistence
from backend.core.config import get_settings
from backend.main import app
from backend.services.matcher import calculate_skill_match
from backend.services.skill_gap import calculate_skill_gap


@pytest.fixture()
def isolated_local_env(monkeypatch, tmp_path):
    """Force offline local fallback rooted in tmp_path so tests are fast and clean."""
    for var in (
        "DATABASE_URL",
        "SUPABASE_URL",
        "SUPABASE_ANON_KEY",
        "SUPABASE_SERVICE_ROLE_KEY",
    ):
        monkeypatch.setenv(var, "")

    get_settings.cache_clear()
    db_module.reset_db_circuit_breaker()

    settings = get_settings()
    data_dir = tmp_path / "data"
    chroma_dir = tmp_path / "chroma_db"
    data_dir.mkdir(parents=True, exist_ok=True)
    chroma_dir.mkdir(parents=True, exist_ok=True)

    monkeypatch.setattr(type(settings), "data_dir", property(lambda self: data_dir))
    monkeypatch.setattr(type(settings), "chroma_dir", property(lambda self: chroma_dir))

    yield tmp_path

    get_settings.cache_clear()
    db_module.reset_db_circuit_breaker()


def test_skill_normalizer_integrated_in_gap_and_matcher():
    """Aliases like sklearn and postgres normalize before comparing skills."""
    gap = calculate_skill_gap(
        candidate_skills=["sklearn", "postgres", "k8s"],
        required_skills=["Scikit-learn", "PostgreSQL"],
        preferred_skills=["Kubernetes"],
    )
    assert gap["required_skill_coverage"] == 100.0
    assert gap["preferred_skill_coverage"] == 100.0
    assert gap["matched_required"] == ["PostgreSQL", "Scikit-learn"]
    assert gap["missing_required"] == []
    assert gap["matched_preferred"] == ["Kubernetes"]

    score, matched, missing = calculate_skill_match(
        candidate_skills=["sklearn", "postgres"],
        required_skills=["Scikit-learn", "PostgreSQL"],
        preferred_skills=["k8s"],
    )
    assert score == 80.0
    assert matched == ["PostgreSQL", "Scikit-learn"]
    assert missing == []


def test_default_user_header_fallback(isolated_local_env):
    """Omitting X-User-ID defaults to 'default_user' without breaking existing routes."""
    client = TestClient(app)
    res = client.get("/api/v1/data/summary")
    assert res.status_code == 200
    data = res.json()
    assert data["user_id"] == "default_user"
    assert data["storage_location"] == "Local Disk (JSON & ChromaDB)"


def test_user_a_and_user_b_cannot_read_or_purge_each_others_data(isolated_local_env):
    """Verify strict multi-user isolation across profile, matching, roadmap, interviews, and purge."""
    client = TestClient(app)
    headers_a = {"X-User-ID": "user_a"}
    headers_b = {"X-User-ID": "user_b"}

    # Seed User A & User B extracted profiles + uploaded dummy files
    persistence.save_resume_meta(
        {
            "name": "Alice",
            "skills": ["Python", "sklearn", "postgres"],
            "experience": ["ML Intern"],
            "projects": ["Built RAG pipeline"],
            "education": ["B.Tech CS"],
            "strengths": ["Python"],
        },
        user_id="user_a",
        resume_filename="alice_cv.pdf",
    )
    (persistence.get_user_resumes_dir("user_a") / "alice_cv.pdf").write_bytes(b"%PDF-alice")

    persistence.save_resume_meta(
        {
            "name": "Bob",
            "skills": ["Java", "SQL"],
            "experience": ["Backend Intern"],
            "projects": ["REST API service"],
            "education": ["B.Sc IT"],
            "strengths": ["SQL"],
        },
        user_id="user_b",
        resume_filename="bob_cv.pdf",
    )
    (persistence.get_user_resumes_dir("user_b") / "bob_cv.pdf").write_bytes(b"%PDF-bob")

    # Run matching & roadmap for both users
    res_match_a = client.post("/api/v1/matching/run", json={"target_roles": ["ML Engineer"]}, headers=headers_a)
    assert res_match_a.status_code == 200
    res_match_b = client.post("/api/v1/matching/run", json={"target_roles": ["Backend Engineer"]}, headers=headers_b)
    assert res_match_b.status_code == 200

    res_road_a = client.post(
        "/api/v1/roadmap/generate",
        json={"max_missions": 3, "enrich_with_llm": False},
        headers=headers_a,
    )
    assert res_road_a.status_code == 200
    assert res_road_a.json()["count"] > 0

    # Save separate interview sessions
    persistence.save_interview_session(
        {"session_id": "sess_a_1", "target_role": "ML Engineer", "status": "active", "turns": []},
        user_id="user_a",
    )
    persistence.save_interview_session(
        {"session_id": "sess_b_1", "target_role": "Backend Engineer", "status": "active", "turns": []},
        user_id="user_b",
    )

    # User A and User B see only their own profiles, interviews, and summaries
    prof_a = client.get("/api/v1/resume/profile", headers=headers_a).json()
    prof_b = client.get("/api/v1/resume/profile", headers=headers_b).json()
    assert prof_a["profile"]["name"] == "Alice"
    assert prof_b["profile"]["name"] == "Bob"

    # Cross-user interview access is blocked (404)
    assert client.get("/api/v1/interviews/sess_a_1/results", headers=headers_b).status_code == 404
    assert client.get("/api/v1/interviews/sess_b_1/results", headers=headers_a).status_code == 404

    sum_a = client.get("/api/v1/data/summary", headers=headers_a).json()
    sum_b = client.get("/api/v1/data/summary", headers=headers_b).json()
    assert sum_a["candidate_name"] == "Alice"
    assert sum_a["roadmap_missions_count"] > 0
    assert sum_a["interview_sessions_count"] == 1
    assert sum_b["candidate_name"] == "Bob"
    assert sum_b["roadmap_missions_count"] == 0
    assert sum_b["interview_sessions_count"] == 1

    # Purge User A -> User A is wiped, User B is untouched
    purge_a = client.delete("/api/v1/data/purge", headers=headers_a)
    assert purge_a.status_code == 200
    assert purge_a.json()["user_id"] == "user_a"

    sum_a_after = client.get("/api/v1/data/summary", headers=headers_a).json()
    assert sum_a_after["has_resume"] is False
    assert sum_a_after["candidate_name"] is None
    assert sum_a_after["resume_files_count"] == 0
    assert sum_a_after["career_state_present"] is False
    assert sum_a_after["roadmap_missions_count"] == 0
    assert sum_a_after["interview_sessions_count"] == 0

    sum_b_after = client.get("/api/v1/data/summary", headers=headers_b).json()
    assert sum_b_after["has_resume"] is True
    assert sum_b_after["candidate_name"] == "Bob"
    assert sum_b_after["resume_files_count"] == 1
    assert sum_b_after["career_state_present"] is True
    assert sum_b_after["interview_sessions_count"] == 1
    assert client.get("/api/v1/interviews/sess_b_1/results", headers=headers_b).status_code == 200


def test_postgres_purge_scopes_delete_across_all_4_tables(monkeypatch, isolated_local_env):
    """Verify PostgreSQL purge issues DELETE WHERE user_id = %s on all 4 tables without touching other users."""
    executed: list[tuple[str, tuple]] = []

    class FakeCursor:
        rowcount = 1

        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

        def execute(self, sql, params=None):
            executed.append((sql.strip(), params))

        def fetchone(self):
            return None

        def fetchall(self):
            return []

    class FakeConn:
        def cursor(self):
            return FakeCursor()

    @contextmanager
    def fake_pg_conn():
        yield FakeConn()

    monkeypatch.setattr(persistence, "_pg_available", lambda: True)
    monkeypatch.setattr(persistence, "get_pg_connection", fake_pg_conn)

    errors = persistence.purge_user_rows(user_id="user_a")
    assert errors == []

    deleted_tables = {
        sql.split("FROM public.")[1].split(" WHERE")[0]
        for sql, params in executed
        if sql.startswith("DELETE FROM public.") and params == ("user_a",)
    }
    assert deleted_tables == {
        "user_profiles",
        "user_match_history",
        "interview_sessions",
        "resume_chunks",
    }
