"""Jobs API routes."""
from __future__ import annotations

import logging
import uuid
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel

from backend.core.auth import get_current_user_id
from backend.core.persistence import delete_custom_job, load_custom_jobs, save_custom_job

logger = logging.getLogger(__name__)
router = APIRouter()


class FetchJobsRequest(BaseModel):
    query: str = "machine learning engineer"
    location: str = "India"
    source: str = "adzuna"  # adzuna | local


class CustomJobRequest(BaseModel):
    title: str
    company: str = "Custom Company"
    location: str = "Remote"
    description: str = ""
    required_skills: list[str] = []
    preferred_skills: list[str] = []
    experience_requirements: list[str] = []
    responsibilities: list[str] = []
    extract_with_llm: bool = False


@router.get("")
def list_jobs(
    q: Optional[str] = Query(None, description="Search term in title, company, or skills"),
    page: int = Query(1, ge=1, description="Page number"),
    page_size: int = Query(10, ge=1, le=50, description="Items per page"),
    user_id: str = Depends(get_current_user_id),
):
    """
    List locally stored job requirement files plus user's custom jobs with search and pagination.
    """
    try:
        from backend.services.job_loader import load_local_jobs
        jobs = load_custom_jobs(user_id=user_id) + load_local_jobs()

        # Filtering
        filtered = jobs
        if q and q.strip():
            query_str = q.strip().lower()
            filtered = [
                j for j in jobs
                if query_str in str(j.get("title", "")).lower()
                or query_str in str(j.get("company", "")).lower()
                or any(query_str in str(s).lower() for s in (j.get("required_skills") or []))
                or any(query_str in str(s).lower() for s in (j.get("preferred_skills") or []))
            ]

        total = len(filtered)
        start = (page - 1) * page_size
        end = start + page_size
        paginated_jobs = filtered[start:end]

        return {
            "total": total,
            "page": page,
            "page_size": page_size,
            "dataset_disclaimer": "This is a curated local dataset of 13 job specifications used for prototype analysis, not a live global market survey.",
            "jobs": [
                {
                    "job_id": j.get("job_id"),
                    "title": j.get("title"),
                    "company": j.get("company"),
                    "location": j.get("location"),
                    "source": j.get("source", "local"),
                    "required_skills": j.get("required_skills") or [],
                    "preferred_skills": j.get("preferred_skills") or [],
                    "experience_requirements": j.get("experience_requirements") or [],
                    "responsibilities": j.get("responsibilities") or [],
                }
                for j in paginated_jobs
            ],
        }
    except FileNotFoundError:
        return {"total": 0, "page": page, "page_size": page_size, "jobs": [], "message": "No job data directory found."}
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc))


@router.post("/custom")
def create_custom_job(
    request: CustomJobRequest,
    user_id: str = Depends(get_current_user_id),
):
    """Save a custom job description into the active user's workspace."""
    title = request.title.strip()
    if not title:
        raise HTTPException(status_code=422, detail="Job title is required.")

    req_skills = [s.strip() for s in request.required_skills if s and s.strip()]
    pref_skills = [s.strip() for s in request.preferred_skills if s and s.strip()]
    exp_reqs = [s.strip() for s in request.experience_requirements if s and s.strip()]
    resps = [s.strip() for s in request.responsibilities if s and s.strip()]

    job_id = f"custom_{uuid.uuid4().hex[:8]}"
    job_dict = {
        "job_id": job_id,
        "title": title,
        "company": request.company.strip() or "Custom Company",
        "location": request.location.strip() or "Remote",
        "description": request.description.strip(),
        "source": "custom",
        "required_skills": req_skills,
        "preferred_skills": pref_skills,
        "experience_requirements": exp_reqs,
        "responsibilities": resps,
    }

    if request.extract_with_llm and request.description.strip() and not req_skills:
        try:
            from backend.services.job_analyzer import analyze_job
            analysis = analyze_job(job_dict, use_cache=False, force_refresh=True)
            job_dict["required_skills"] = analysis.required_skills or []
            job_dict["preferred_skills"] = analysis.preferred_skills or []
            job_dict["experience_requirements"] = analysis.experience_requirements or []
            job_dict["responsibilities"] = analysis.responsibilities or []
        except Exception as exc:
            logger.warning("LLM job extraction skipped (%s)", exc)

    save_custom_job(job_dict, user_id=user_id)
    return {"status": "created", "job": job_dict}


@router.delete("/custom/{job_id}")
def remove_custom_job(
    job_id: str,
    user_id: str = Depends(get_current_user_id),
):
    """Delete a custom job owned by the active user."""
    if not delete_custom_job(job_id, user_id=user_id):
        raise HTTPException(status_code=404, detail=f"Custom job {job_id!r} not found.")
    return {"status": "deleted", "job_id": job_id}


@router.get("/{job_id}")
def get_job(job_id: str, user_id: str = Depends(get_current_user_id)):
    """Return a specific job by ID from custom or local storage."""
    try:
        from backend.services.job_loader import load_local_jobs
        jobs = load_custom_jobs(user_id=user_id) + load_local_jobs()
        for job in jobs:
            if str(job.get("job_id")) == job_id:
                return job
        raise HTTPException(status_code=404, detail=f"Job {job_id!r} not found.")
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc))


@router.post("/fetch")
def fetch_jobs(request: FetchJobsRequest):
    """Fetch new jobs from Adzuna API and save locally."""
    if request.source == "local":
        from backend.services.job_loader import load_local_jobs
        jobs = load_local_jobs()
        return {"status": "loaded_local", "count": len(jobs)}

    try:
        from backend.services.job_clients import fetch_jobs as adzuna_fetch, process_jobs
        url = "https://api.adzuna.com/v1/api/jobs/in/search/1"
        data = adzuna_fetch(url, query=request.query)
        saved_jobs = process_jobs(data)
        return {
            "status": "fetched",
            "source": "adzuna",
            "count": len(saved_jobs),
            "jobs": [{"job_id": j.job_id, "title": j.title, "company": j.company} for j in saved_jobs],
        }
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Job fetch failed: {exc}")


@router.post("/{job_id}/analyze")
def analyze_job_endpoint(job_id: str, force_refresh: bool = False):
    """Analyze a job posting using Groq LLM."""
    try:
        from backend.services.job_loader import load_local_jobs
        from backend.services.job_analyzer import analyze_job
        jobs = load_local_jobs()
        job = next((j for j in jobs if str(j.get("job_id")) == job_id), None)
        if not job:
            raise HTTPException(status_code=404, detail=f"Job {job_id!r} not found.")
        result = analyze_job(job, use_cache=True, force_refresh=force_refresh)
        return result.model_dump()
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Job analysis failed: {exc}")
