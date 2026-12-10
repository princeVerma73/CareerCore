import sys
from pathlib import Path

sys.path.append(str(Path(__file__).resolve().parent.parent))

from backend.rag.pipeline import ingest_resume, get_retriever


def main():
    resume_dir = Path("data/resumes")
    resume_files = [
        f for f in resume_dir.iterdir()
        if f.suffix.lower() in [".pdf", ".png", ".jpg", ".jpeg"]
    ] if resume_dir.exists() else []
    resume_path = resume_files[0] if resume_files else Path("data/resumes/resume.pdf")

    print(f"Ingesting resume from: {resume_path}")
    result = ingest_resume(str(resume_path))
    print("Ingestion result:", result)

    retriever = get_retriever()
    results = retriever.invoke("What technical skills does the candidate have?")

    for i, doc in enumerate(results):
        print("\n--- RESULT", i + 1, "---")
        print(doc.page_content)


if __name__ == "__main__":
    main()
