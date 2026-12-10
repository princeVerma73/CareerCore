"""
CareerCore — External Job API Clients & Storage (Adzuna & Jooble).
"""
from __future__ import annotations

import json
import os
from pathlib import Path

import requests
from dotenv import load_dotenv

from backend.core.config import get_settings
from backend.schemas.job import JobPosting

_REPO_ROOT = Path(__file__).resolve().parent.parent.parent
load_dotenv(_REPO_ROOT / ".env")

ADZUNA_URL = "https://api.adzuna.com/v1/api/jobs/in/search/1"


def save_job(job: JobPosting) -> Path:
    """Save a fetched JobPosting JSON under data/raw_jobs/<title>/."""
    settings = get_settings()
    folder_name = (
        job.title
        .lower()
        .replace(" ", "_")
        .replace("/", "_")
        .replace("\\", "_")
    )

    folder = settings.data_dir / "raw_jobs" / folder_name
    folder.mkdir(parents=True, exist_ok=True)

    file_path = folder / f"{job.job_id}.json"

    with open(file_path, "w", encoding="utf-8") as file:
        json.dump(
            job.model_dump(),
            file,
            indent=4,
            ensure_ascii=False,
        )

    return file_path


def fetch_jobs(
    api_url: str = ADZUNA_URL,
    query: str = "machine learning engineer",
):
    """Fetch raw job search results from the Adzuna API."""
    app_id = os.getenv("ADZUNA_APP_ID")
    app_key = os.getenv("ADZUNA_APP_KEY")

    if not app_id or not app_key:
        raise ValueError("ADZUNA_APP_ID or ADZUNA_APP_KEY missing in .env")

    params = {
        "app_id": app_id,
        "app_key": app_key,
        "what": query,
        "results_per_page": 10,
    }

    response = requests.get(api_url, params=params, timeout=30)
    response.raise_for_status()
    return response.json()


def process_jobs(data: dict) -> list[JobPosting]:
    """Convert raw Adzuna API items into JobPosting models and save them."""
    jobs = []

    for item in data.get("results", []):
        company = item.get("company") or {}
        location = item.get("location") or {}

        job = JobPosting(
            job_id=str(item.get("id")),
            title=item.get("title", "Unknown"),
            company=company.get("display_name"),
            location=location.get("display_name"),
            description=item.get("description"),
            url=item.get("redirect_url"),
            posted_date=item.get("created"),
            source="adzuna",
            raw_data=item,
        )

        save_job(job)
        jobs.append(job)

    return jobs


def fetch_and_store_jobs(query: str = "machine learning engineer") -> list[JobPosting]:
    """Fetch jobs from Adzuna and store them locally."""
    data = fetch_jobs(api_url=ADZUNA_URL, query=query)
    return process_jobs(data)


def fetch_jooble_jobs(
    query: str = "machine learning engineer",
    location: str = "India",
):
    """Fetch raw job search results from the Jooble API."""
    api_key = os.getenv("JOOBLE_API_KEY")

    if not api_key:
        raise ValueError("JOOBLE_API_KEY not found in CareerCore/.env")

    url = f"https://jooble.org/api/{api_key}"
    payload = {
        "keywords": query,
        "location": location,
        "page": 1,
        "searchMode": 1,
    }

    response = requests.post(url, json=payload, timeout=30)
    response.raise_for_status()
    return response.json()
