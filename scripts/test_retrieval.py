import sys
from pathlib import Path

sys.path.append(str(Path(__file__).resolve().parent.parent))

from backend.rag.pipeline import get_retriever


def main():
    print("Loading retriever...")
    retriever = get_retriever()

    query = (
        "What are the candidate's name, skills, "
        "experience, projects, education, and strengths?"
    )

    print("\nRetrieving resume chunks...\n")
    documents = retriever.invoke(query)
    print(f"Retrieved {len(documents)} documents")
    print("\n" + "=" * 60)

    for i, document in enumerate(documents, start=1):
        print(f"\nDOCUMENT {i}")
        print("-" * 60)
        print(document.page_content)
        print("\nMETADATA:")
        print(document.metadata)
        print("=" * 60)


if __name__ == "__main__":
    main()
