"""Data privacy and management routes (strictly scoped by active user_id)."""
from __future__ import annotations

import logging
from fastapi import APIRouter, Depends, HTTPException

from backend.core.auth import get_current_user_id
from backend.core.persistence import (
    get_storage_backend_label,
    get_user_resumes_dir,
    list_interview_sessions,
    load_career_state,
    load_resume_meta,
    load_roadmap,
    purge_user_rows,
)
from backend.rag.pipeline import has_resume

logger = logging.getLogger(__name__)
router = APIRouter()


@router.get("/summary")
def get_stored_data_summary(user_id: str = Depends(get_current_user_id)):
    """Return overview of all data currently stored for the active user_id."""
    resume_meta = load_resume_meta(user_id=user_id)
    career_state = load_career_state(user_id=user_id)
    roadmap = load_roadmap(user_id=user_id)
    interviews = list_interview_sessions(user_id=user_id)
    indexed_chunks = has_resume(user_id=user_id)

    resumes_dir = get_user_resumes_dir(user_id)
    resume_files = []
    if resumes_dir.exists():
        for f in resumes_dir.glob("*"):
            if f.is_file():
                resume_files.append({"name": f.name, "size_bytes": f.stat().st_size})
    if not resume_files and resume_meta.get("resume_filename"):
        resume_files.append({"name": resume_meta["resume_filename"], "size_bytes": 0})

    return {
        "status": "ok",
        "user_id": user_id,
        "storage_location": get_storage_backend_label(),
        "has_resume": bool(resume_meta) or indexed_chunks,
        "candidate_name": resume_meta.get("name") or career_state.get("candidate_name") or None,
        "resume_files_count": len(resume_files),
        "resume_files": resume_files,
        "career_state_present": bool(career_state),
        "career_state_updated": career_state.get("last_updated"),
        "roadmap_missions_count": len(roadmap),
        "interview_sessions_count": len(interviews),
        "privacy_notice": (
            f"Workspace '{user_id}' data is strictly isolated by user_id across "
            "user_profiles, user_match_history, interview_sessions, and resume_chunks."
        ),
    }


@router.delete("/purge")
def purge_all_candidate_data(user_id: str = Depends(get_current_user_id)):
    """
    Permanently delete all data belonging ONLY to the active user_id across:
    - resume_chunks (pgvector / Chroma)
    - user_profiles
    - user_match_history (career state & roadmap)
    - interview_sessions
    - uploaded resume files on disk
    """
    errors = purge_user_rows(user_id=user_id)

    if errors:
        raise HTTPException(
            status_code=500,
            detail={"message": "Partial purge completed with errors", "errors": errors},
        )

    return {
        "status": "purged",
        "user_id": user_id,
        "message": f"All stored records for user '{user_id}' have been permanently deleted.",
    }
