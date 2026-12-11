"""
CareerCore — FastAPI backend.

Entry point: python -m uvicorn backend.main:app --reload
API docs:   http://127.0.0.1:8000/docs
UI Web App: http://127.0.0.1:8000/
"""
from __future__ import annotations

import logging
import sys
from pathlib import Path

# Ensure repo root is on sys.path so all modules resolve correctly
_REPO_ROOT = Path(__file__).resolve().parent.parent
if str(_REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(_REPO_ROOT))

from fastapi import Depends, FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from backend.core.auth import get_current_user_id
from backend.routes import agent, auth, career, data, interview, jobs, matching, resume, roadmap

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

app = FastAPI(
    title="CareerCore API",
    description="AI Career Operating System — Backend API & Static Application",
    version="1.0.0",
)

# Standardized error envelope handler
@app.exception_handler(HTTPException)
async def custom_http_exception_handler(request: Request, exc: HTTPException):
    return JSONResponse(
        status_code=exc.status_code,
        content={
            "error": {
                "status_code": exc.status_code,
                "detail": exc.detail if isinstance(exc.detail, str) else exc.detail,
                "path": str(request.url.path),
            }
        },
    )

# Restrained CORS for same-origin and common local dev ports
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:8000",
        "http://127.0.0.1:8000",
        "http://localhost:5173",
        "http://127.0.0.1:5173",
    ],
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allow_headers=["*"],
)

# ── API Routes ─────────────────────────────────────────────────────────────
app.include_router(auth.router, prefix="/api/v1/auth", tags=["Auth"])
app.include_router(resume.router, prefix="/api/v1/resume", tags=["Resume"])
app.include_router(jobs.router, prefix="/api/v1/jobs", tags=["Jobs"])
app.include_router(matching.router, prefix="/api/v1/matching", tags=["Matching"])
app.include_router(career.router, prefix="/api/v1/career", tags=["Career"])
app.include_router(roadmap.router, prefix="/api/v1/roadmap", tags=["Roadmap"])
app.include_router(interview.router, prefix="/api/v1/interviews", tags=["Interview"])
app.include_router(agent.router, prefix="/api/v1/agent", tags=["Agent"])
app.include_router(data.router, prefix="/api/v1/data", tags=["Data & Privacy"])


@app.get("/health", tags=["Health"])
def health() -> dict:
    """Liveness check — instant status without any external API or storage calls."""
    return {
        "status": "healthy",
        "service": "CareerCore",
        "version": "1.0.0",
    }


@app.get("/ready", tags=["Health"])
def readiness(user_id: str = Depends(get_current_user_id)) -> dict:
    """
    Readiness check — verifies local storage accessibility and config status
    WITHOUT making paid external API calls.
    """
    from backend.core.config import get_settings
    from backend.rag.pipeline import has_resume

    settings = get_settings()
    storage_ok = settings.data_dir.exists() and settings.chroma_dir.exists()

    return {
        "status": "ready" if storage_ok else "unready",
        "storage": {
            "data_directory_ok": settings.data_dir.exists(),
            "chroma_directory_ok": settings.chroma_dir.exists(),
            "database_configured": settings.database_configured,
            "supabase_configured": settings.supabase_configured,
        },
        "providers_configured": {
            "groq": settings.groq_configured,
            "google_embeddings": settings.google_configured,
            "adzuna": settings.adzuna_configured,
            "supabase": settings.supabase_configured,
        },
        "resume_ingested": has_resume(user_id=user_id),
    }


@app.get("/api/v1/status", tags=["Health"])
def status(user_id: str = Depends(get_current_user_id)) -> dict:
    """Detailed configuration status without exposing secrets."""
    from backend.core.config import get_settings
    from backend.core.persistence import (
        get_storage_backend_label,
        list_interview_sessions,
        load_career_state,
        load_roadmap,
    )
    from backend.rag.pipeline import has_resume
    settings = get_settings()
    career_state = load_career_state(user_id=user_id)
    return {
        "user_id": user_id,
        "storage_backend": get_storage_backend_label(),
        "groq": {
            "configured": settings.groq_configured,
            "model": settings.groq_model if settings.groq_configured else None,
        },
        "embeddings": {
            "provider": "Google Gemini",
            "configured": settings.google_configured,
            "model": settings.embedding_model,
        },
        "adzuna": {"configured": settings.adzuna_configured},
        "supabase": {"configured": settings.supabase_configured},
        "resume_ingested": has_resume(user_id=user_id),
        "career_state_loaded": bool(career_state),
        "jobs_analyzed": career_state.get("jobs_analyzed", 0),
        "roadmap_missions": len(load_roadmap(user_id=user_id)),
        "interview_sessions": len(list_interview_sessions(user_id=user_id)),
    }


# ── Mount Built React Frontend (frontend/dist) ────────────────────────────
_FRONTEND_DIST_DIR = (_REPO_ROOT / "frontend" / "dist").resolve()

if _FRONTEND_DIST_DIR.exists():
    _ASSETS_DIR = _FRONTEND_DIST_DIR / "assets"
    if _ASSETS_DIR.exists():
        app.mount("/assets", StaticFiles(directory=_ASSETS_DIR), name="assets")

    @app.get("/")
    async def serve_index():
        return FileResponse(_FRONTEND_DIST_DIR / "index.html")

    # SPA catch-all fallback for non-API routes
    @app.get("/{full_path:path}")
    async def serve_spa(full_path: str):
        # Don't intercept API or docs routes
        if full_path.startswith("api/") or full_path in ("docs", "redoc", "openapi.json", "health", "ready"):
            raise HTTPException(status_code=404, detail="Not Found")
        file_path = (_FRONTEND_DIST_DIR / full_path).resolve()
        if file_path.is_relative_to(_FRONTEND_DIST_DIR) and file_path.is_file():
            return FileResponse(file_path)
        return FileResponse(_FRONTEND_DIST_DIR / "index.html")
