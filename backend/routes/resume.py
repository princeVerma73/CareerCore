"""Resume API routes."""
from __future__ import annotations

import logging
import shutil
import uuid
from pathlib import Path

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from fastapi.responses import JSONResponse
from pydantic import BaseModel

from backend.core.auth import get_current_user_id
from backend.core.persistence import (
    clear_resume_meta,
    get_user_resumes_dir,
    load_resume_meta,
    save_resume_meta,
)

logger = logging.getLogger(__name__)
router = APIRouter()

_MAX_FILE_SIZE = 10 * 1024 * 1024  # 10 MB
_ALLOWED_EXTENSIONS = {".pdf", ".png", ".jpg", ".jpeg"}


class AnalyzeRequest(BaseModel):
    force_refresh: bool = False


@router.post("/upload")
async def upload_resume(
    file: UploadFile = File(...),
    user_id: str = Depends(get_current_user_id),
):
    """Upload a resume file for the active user_id. Accepted: PDF, PNG, JPG."""

    # Validate extension
    suffix = Path(file.filename or "").suffix.lower()
    if suffix not in _ALLOWED_EXTENSIONS:
        raise HTTPException(
            status_code=422,
            detail=f"Unsupported file type '{suffix}'. Accepted: {', '.join(_ALLOWED_EXTENSIONS)}"
        )

    # Read and check size
    contents = await file.read()
    if len(contents) == 0:
        raise HTTPException(status_code=422, detail="Uploaded file is empty.")
    if len(contents) > _MAX_FILE_SIZE:
        raise HTTPException(
            status_code=413,
            detail=f"File too large ({len(contents) // 1024} KB). Max: {_MAX_FILE_SIZE // 1024 // 1024} MB."
        )

    # Save to per-user uploads directory with sanitized name
    upload_id = str(uuid.uuid4())[:8]
    safe_name = f"resume_{upload_id}{suffix}"
    resumes_dir = get_user_resumes_dir(user_id)
    dest = resumes_dir / safe_name

    dest.write_bytes(contents)
    logger.info("Resume uploaded for user_id=%s: %s (%d bytes)", user_id, dest, len(contents))

    # Ingest into vector store scoped to user_id
    try:
        from backend.rag.pipeline import ingest_resume
        ingest_result = ingest_resume(str(dest), clear_existing=True, user_id=user_id)
    except Exception as exc:
        dest.unlink(missing_ok=True)
        raise HTTPException(status_code=500, detail=f"Ingestion failed: {exc}")

    # Clear cached analysis so the new resume gets re-analyzed
    clear_resume_meta(user_id=user_id)

    return {
        "status": "ingested",
        "user_id": user_id,
        "filename": safe_name,
        "file_size_bytes": len(contents),
        **ingest_result,
    }


@router.get("/profile")
def get_resume_profile(user_id: str = Depends(get_current_user_id)):
    """Return the cached resume analysis for user_id, or empty if none available."""
    meta = load_resume_meta(user_id=user_id)
    if not meta:
        return {"status": "no_resume", "message": "No resume has been uploaded and analyzed yet."}
    return {"status": "ok", "profile": meta}


@router.post("/analyze")
def analyze_resume_endpoint(
    request: AnalyzeRequest = None,
    user_id: str = Depends(get_current_user_id),
):
    """
    Analyze the uploaded resume using Groq and return structured profile.
    Uses cached result unless force_refresh=True.
    """
    if request is None:
        request = AnalyzeRequest()

    if not request.force_refresh:
        cached = load_resume_meta(user_id=user_id)
        if cached and not cached.get("error"):
            return {"status": "cached", "profile": cached}

    # Check resume is ingested
    from backend.rag.pipeline import has_resume
    if not has_resume(user_id=user_id):
        raise HTTPException(
            status_code=400,
            detail="No resume ingested. Upload a resume first via POST /api/v1/resume/upload"
        )

    try:
        from backend.services.resume_analyzer import analyze_resume
        result = analyze_resume(user_id=user_id)
        result_dict = result.model_dump()
        resumes_dir = get_user_resumes_dir(user_id)
        latest_files = sorted(
            (f for f in resumes_dir.glob("*") if f.is_file()),
            key=lambda p: p.stat().st_mtime,
            reverse=True,
        )
        resume_filename = latest_files[0].name if latest_files else None
        save_resume_meta(result_dict, user_id=user_id, resume_filename=resume_filename)
        return {"status": "analyzed", "profile": result_dict}
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Analysis failed: {exc}")
