import sys
from pathlib import Path

sys.path.append(str(Path(__file__).resolve().parent.parent))

from backend.services.job_clients import fetch_jobs, process_jobs


API_URL = "https://api.adzuna.com/v1/api/jobs/in/search/1"


def main():
    print("Fetching jobs...")
    data = fetch_jobs(API_URL, query="machine learning engineer")
    print("Jobs received:", len(data.get("results", [])))
    jobs = process_jobs(data)
    print("\nSuccessfully saved:", len(jobs))


if __name__ == "__main__":
    main()
