# CareerCore — Deep-Dive Guide, Architecture, Tech Trade-offs & FDE Completion Plan

> **Goal:** Understand every piece of CareerCore intuitively, fix the real integration gaps, run quantitative evaluations on real resumes and job postings by **Dec 15–16, 2026**, and walk into your **Dec 19, 2026 FDE interview** with a rock-solid, end-to-end project you built, tested, and measured yourself.

---

## 1. What Is CareerCore? (Simple Intuition)

Imagine a job seeker who uploads their resume and asks:
1. *"Which jobs actually fit me right now, and why?"*
2. *"What exact skills am I missing across the job market, not just one random JD?"*
3. *"What should I study next, in what order, and what project proves I learned it?"*
4. *"Can you grill me in a realistic mock interview that probes my weak spots?"*

Most AI wrappers just paste the resume + job description into ChatGPT and ask *"Rate me out of 100."* That is **bad engineering** because LLMs hallucinate scores—ask twice and you get `72%` then `84%` with zero proof.

**CareerCore solves this with a Hybrid Architecture (Deterministic Math + LLM Language Intelligence):**
- **LLMs do what they are good at (language):** reading messy PDFs/images into clean JSON (`ResumeAnalysis`, `JobAnalysis`), generating personalized coding exercises, asking adaptive interview follow-up questions, and explaining results in plain English.
- **Deterministic Python does what math is good at (scoring & counting):** normalizing skill aliases (`k8s` -> `Kubernetes`), computing set intersections (`matched` vs `missing`), counting market skill frequency across job postings, and calculating transparent weighted readiness scores.

---

## 2. Clean-Repo & Identity Audit (Ashish / GitHub Check)

Before diving into code, a full scan was run across `c:\INTERNSHIP\CareerCore` (including hidden files and `.git`):
- **`.git` folder:** Not present (this folder is not currently initialized as a Git repository).
- **Name / GitHub ID scan:** Zero occurrences of `"Ashish"`, personal emails, or GitHub profile URLs exist in any code, config, JSON, or frontend file.
- **Test fixture note:** Sample placeholder names like `"Prince Kumar"` (`tests/test_session_10_verification.py`, `tests/test_career_state.py`) and `"Indian Institute of Information Technology Bhagalpur"` (`evaluation/test_cases.py`) appear only as synthetic test data—replace those with your own anonymized fixtures or real eval dataset when you build out `evaluation/`.
- **Before pushing to your new GitHub repo:** Run `git config --global user.name` and `git config --global user.email` to verify your own Git identity is active before running `git init`.

---

## 3. High-Level System Architecture

CareerCore runs as a **single unified web server** (`uvicorn api.main:app`) on `http://127.0.0.1:8000`. FastAPI serves both the **REST API (`/api/v1/*`)** and the **Frontend Single-Page App (`frontend/index.html`)**.

```mermaid
flowchart TD
    User["User Browser\n(Vanilla ES6 SPA - frontend/)"] -->|"HTTP / JSON\nfetch() via api.js"| API["FastAPI Server\n(api/main.py + 8 routers)"]

    subgraph Ingestion_and_Extraction ["1. Resume Ingestion & Extraction"]
        API -->|"/api/v1/resume/upload"| Loader["loaders.py\nPyMuPDF + Tesseract OCR"]
        Loader --> Splitter["splitter.py\n800 chars, 100 overlap"]
        Splitter --> Embed["embeddings.py\nGoogle gemini-embedding-001"]
        Embed --> Chroma[("ChromaDB\nchroma_db/")]
        API -->|"/api/v1/resume/analyze"| Analyzer["career/resume_analyzer.py\nRAG + Groq Structured Output"]
        Chroma --> Analyzer
    end

    subgraph Deterministic_Core ["2. Deterministic Matching & Scoring"]
        Jobs["jobs/local_job_loader.py\n13 Curated Job JSONs"] --> StateEngine["career/state.py\nSkill Gaps + Market Freq"]
        Analyzer --> StateEngine
        StateEngine --> Readiness["intelligence/readiness.py\n5-Dim Weighted Formula"]
        Matcher["matching/matcher.py\nSkill + Exp + Semantic Cosine"]
    end

    subgraph AI_Coaching ["3. Groq Coaching & Simulation"]
        StateEngine --> Roadmap["intelligence/roadmap.py\nPriority Math + Groq Exercises"]
        StateEngine --> Agent["agents/career_agent.py\nGrounded Advisor Chat"]
        Interview["intelligence/interview.py\n5-Dim Rubric + Adaptive Follow-up"]
    end

    subgraph Storage ["4. Local Atomic Persistence (core/persistence.py)"]
        ResumeMeta[("data/resume_meta.json")]
        CareerStateJSON[("data/career_state.json")]
        RoadmapJSON[("data/roadmap.json")]
        InterviewJSON[("data/interviews/*.json")]
        JobCache[("data/job_analysis_cache/*.json")]
    end

    Analyzer --> ResumeMeta
    StateEngine --> CareerStateJSON
    Roadmap --> RoadmapJSON
    Interview --> InterviewJSON
```

### How the Frontend Works (Zero-Framework SPA)
- `frontend/index.html` loads `css/tokens.css`, `base.css`, `components.css`, `pages.css`, and initializes `js/router.js`.
- `js/router.js` uses **hash routing** (`#/dashboard`, `#/resume`, `#/jobs`, `#/readiness`, `#/roadmap`, `#/interview`, `#/agent`, `#/privacy`).
- `js/api.js` wraps `fetch()` with `AbortController` timeouts (5s–60s) and unwraps FastAPI's standardized error envelope `{"error": {"status_code", "detail", "path"}}`.
- `js/utils/dom.js` builds DOM nodes via `el(tag, attrs, ...children)` using `createTextNode` instead of `innerHTML`, which prevents XSS from LLM-generated text.

---

## 4. End-to-End Workflows (How & When Everything Runs)

### Workflow A: Resume Upload -> Vector Indexing -> Profile Extraction

```mermaid
sequenceDiagram
    actor U as User
    participant FE as frontend/js/pages/resume.js
    participant API as api/routes/resume.py
    participant ING as ingestion/pipeline.py
    participant CH as ChromaDB (chroma_db/)
    participant LLM as Groq (llama-3.3-70b-versatile)
    participant DISK as core/persistence.py

    U->>FE: Upload PDF / PNG / JPG (<= 10 MB)
    FE->>API: POST /api/v1/resume/upload
    API->>ING: ingest_resume(file, clear_existing=True)
    ING->>ING: load_resume(): PyMuPDF text; if < 40 chars/page -> Tesseract OCR
    ING->>ING: split_documents(): 800 char chunks, 100 overlap
    ING->>CH: Delete old chunks, embed with Gemini & store in resume_collection
    API->>DISK: clear_resume_meta()
    API-->>FE: {status: "ingested", chunks_stored, pages}

    FE->>API: POST /api/v1/resume/analyze (force_refresh=true)
    API->>CH: retrieve_resume_chunks(k=6)
    API->>LLM: get_structured_llm(ResumeAnalysis) + retry(3x)
    LLM-->>API: Pydantic ResumeAnalysis (name, skills, exp, projects, edu, strengths)
    API->>DISK: save_resume_meta() -> data/resume_meta.json
    API-->>FE: Display extracted profile
```

**Why clear existing chunks on upload?**
CareerCore runs in single-user mode (`clear_existing=True`). If a second resume were appended to the same Chroma collection, RAG chunks from two different people would mix together and corrupt the profile!

---

### Workflow B: Market Matching, Readiness & Roadmap Generation

```mermaid
flowchart LR
    A["data/resume_meta.json\n(Candidate Skills, Projects, Exp)"] --> C["career/state.py\nbuild_career_state()"]
    B["data/job_requirements/\n13 Curated Job JSONs"] --> C
    C --> D["Per-Job Skill Gaps\n(matched/missing req & pref)"]
    C --> E["Market Aggregation\n(job_count & demand_pct per skill)"]
    E -->|"demand_pct >= 40% AND missing"| F["recurring_skill_gaps"]
    D --> G["intelligence/readiness.py\n40% Req + 15% Pref + 15% Proj\n+ 15% Exp + 15% Interview"]
    F --> H["intelligence/roadmap.py\nPriority = (freq/total)*50 + 30(req)/15(pref)"]
    H -->|"Optional Groq enrichment"| I["LearningMission cards\nWHY, TARGET, OBJ1-3, EXERCISE, HOURS"]
```

**When each piece runs:**
1. **User clicks "Run Compatibility Matcher"** (`POST /api/v1/matching/run`): Loads `resume_meta.json` + the 13 local job JSONs, builds `CareerState`, and atomically writes `data/career_state.json`.
2. **User opens Skill Gap & Readiness** (`GET /api/v1/career/readiness`): Reads `career_state.json` + all `data/interviews/*.json` and computes the 5-dimension readiness score per job in pure Python (zero LLM calls).
3. **User clicks "Generate / Refresh Missions"** (`POST /api/v1/roadmap/generate`): Filters `recurring_skill_gaps` the candidate doesn't have, ranks them deterministically by market demand, enriches each with Groq, and persists `data/roadmap.json`.

---

### Workflow C: Adaptive AI Interview State Machine

```mermaid
stateDiagram-v2
    [*] --> Active: POST /api/v1/interviews\n(Groq generates Q1 from role, type, difficulty, skills)
    Active --> Evaluating: POST /api/v1/interviews/{id}/answer
    Evaluating --> Active: current_turn < max_questions\n(Groq evaluates Q_n on 5-dim rubric -> generates adaptive Q_n+1 probing gaps)
    Evaluating --> Completed: current_turn >= max_questions\n(Groq generates overall_strengths, improvement_areas, next_steps, session_score)
    Completed --> [*]: GET /api/v1/interviews/{id}/results
```

Every turn is saved atomically to `data/interviews/<session_id>.json`, so even if the server restarts mid-interview, the candidate never loses progress.

---

## 5. Honest Codebase Audit: What Works vs. What's Empty vs. Real Bugs

As an FDE, you must know **every crack in the system** before demoing or putting it on your resume.

### A. What Already Works Well
- **`core/`**: Clean Pydantic `BaseSettings` (`config.py`), centralized `ChatGroq` factory with 3x retry skipping 401/403 (`llm.py`), atomic `.tmp -> shutil.move` JSON persistence (`persistence.py`).
- **`api/`**: Clean FastAPI routing, custom `HTTPException` error envelope, `/health` (fast liveness), `/ready` (local storage check without paid API calls), `/api/v1/data/purge` (wipes Chroma + files + JSONs).
- **`ingestion/loaders.py`**: Smart PDF handling (PyMuPDF digital text first; falls back to 2x rendered Tesseract OCR only when a page has `< 40` characters).
- **`career/state.py` & `intelligence/readiness.py`**: Transparent, repeatable calculations with explicit `None` handling (when preferred skills or experience requirements are missing, it returns `None` or neutral `50.0` instead of a fake `100%`).
- **`frontend/`**: Polished dark-theme SPA with zero build step (`npm` not needed), XSS-safe DOM creation, loading spinners, toast alerts, and confirmation modals.
- **`tests/test_session_10_verification.py`**: All **16 offline unit/integration tests pass** right now.

### B. Empty (`0-byte`) Planned Modules
A large set of scaffold files were created early on and left empty (`0` bytes):
- `agents/`: `interview_agent.py`, `research_agent.py`, `tools.py`
- `chains/`: all 8 files (`interview_chain.py`, `job_chain.py`, `matching_chain.py`, `parallel.py`, `resume_chain.py`, `roadmap_chain.py`, `router.py`, `skill_gap_chain.py`)
- `config/`: `prompts.py`, `settings.py`
- `evaluation/`: `dataset.py`, `generation_eval.py`, `retrieval_eval.py` (only `test_cases.py` has 8 static cases)
- `intelligence/`: `career_simulator.py`, `career_state.py`, `evidence_engine.py`, `matching_engine.py`, `skill_engine.py`
- `knowledge/`: all 4 files (`career_knowledge.py`, `knowledge_graph.py`, `skill_taxonomy.py`, `vector_store.py`)
- `retrieval/`: `contextual_compression.py`, `mmr.py`, `multi_query.py`, `reranker.py`, `semantic.py`
- `schemas/`: `evaluation.py`, `interview.py`, `skill.py`
- `tests/`: `test_chains.py`, `test_ingestion.py`, `test_matching.py`, `test_retrieval.py`

> **FDE Decision:** Do NOT try to fill all 30+ empty files in 5 days! Either implement what drives real value (`evaluation/*`, missing tests) or clean up dead empty scaffolds so your repo looks intentional and production-grade during code review.

### C. 9 Real Bugs & Disconnected Features Found in the Code

| # | Bug / Gap | Exact Location | Why It Hurts User / Interview Demo |
|---|---|---|---|
| 1 | **Two disconnected skill normalizers** | `matching/skill_gap.py` vs `intelligence/skill_normalizer.py` | `career/state.py` imports `normalize_skill` from `matching/skill_gap.py` (which only does `.lower().strip()`), ignoring `intelligence/skill_normalizer.py`'s alias table (`k8s -> Kubernetes`, `sklearn -> Scikit-learn`, `ml -> Machine Learning`). So valid skills fail to match! |
| 2 | **Readiness drops `experience_requirements`** | `intelligence/readiness.py#L260-L269` | `compute_multi_role_readiness()` calls `compute_readiness()` without passing `experience_requirements` from the job JSON. Result: **Experience Match is hardcoded to `50.0%` for every job!** |
| 3 | **Semantic + Experience matcher isn't wired to API/UI** | `matching/matcher.py` vs `api/routes/matching.py` | `matching/matcher.py` computes `semantic_score` (Gemini embeddings cosine similarity) and `experience_score`, but `POST /api/v1/matching/run` only runs `build_career_state` (keyword skill gap only). |
| 4 | **RAG top-k=6 can truncate long resumes** | `career/resume_analyzer.py#L57` | Retrieving `k=6` chunks from Chroma for extraction can drop sections of a 2+ page resume. `get_resume_text()` in `ingestion/pipeline.py` already exists and gives full resume text when needed. |
| 5 | **Brittle string parsing in Roadmap & Interview** | `intelligence/roadmap.py#L120`, `intelligence/interview.py#L206` | Instead of using `get_structured_llm(PydanticModel)` (already built in `core/llm.py`), they parse `WHY:` or `TECHNICAL:` line-by-line. If Groq adds markdown (`**TECHNICAL:** 8/10`), parsing silently falls back to `0`! |
| 6 | **Live Adzuna/Jooble jobs don't feed matching** | `jobs/storage.py` vs `jobs/local_job_loader.py` | Adzuna saves to `data/raw_jobs/`, while matching only reads `data/job_requirements/`. Also `frontend/js/pages/jobs.js` has no button to trigger live fetch or inspect a job's full JD. |
| 7 | **Stale `Dockerfile` & legacy files** | `Dockerfile`, `intelligence/job_analyzer.py`, `intelligence/resume_analyzer.py` | `Dockerfile` still points to `streamlit run app/app.py` on port `8501` instead of `uvicorn api.main:app` on port `8000`. Legacy `intelligence/job_analyzer.py` references `gemini-3.6-flash`. |
| 8 | **Root `test_*.py` break `pytest` discovery** | `test_job_pipeline.py`, `test_resume_pipeline.py` | Both execute live API/file calls at module import time (no `if __name__ == "__main__":`), crashing `pytest` if run without path args. Also dependencies aren't installed yet in a `.venv`. |
| 9 | **Zero quantitative evals yet** | `evaluation/` | `dataset.py`, `retrieval_eval.py`, `generation_eval.py` are empty—meaning no measured Recall@K, Extraction F1, or Agent Faithfulness numbers for your resume! |

---

## 6. Tech Stack Deep Dive & Comparisons (Why This vs. Alternatives?)

In an FDE interview, they won't just ask *"What did you use?"*—they will ask **"Why did you choose X over Y, and when would you switch?"**

| Layer | CareerCore Choice | Alternatives | Why CareerCore Choice Makes Sense | When to Switch (Trade-off) |
|---|---|---|---|---|
| **Backend API** | **FastAPI + Uvicorn** | Flask, Django, Node/Express | Native Pydantic v2 validation (same schemas used for LLM structured outputs!), automatic `/docs` OpenAPI, async file uploads, fast Python ML ecosystem integration. | Switch to **Django** if you need built-in multi-tenant admin/ORM/auth out of the box; **Express/Next.js** if team is pure JS. |
| **Frontend** | **Vanilla ES6 Modules + CSS Tokens** | React/Next.js, Streamlit | **Vs Streamlit:** Streamlit reruns the whole script on every click, feels sluggish for multi-turn chat/interviews, and is hard to style cleanly. **Vs React:** Zero build step (`node_modules`), zero hydration complexity, served straight from FastAPI. | Switch to **React/Next.js** when UI state grows complex (drag-and-drop kanban, complex charts, team collaboration). |
| **Chat/Reasoning LLM** | **Groq (`llama-3.3-70b-versatile`)** | OpenAI GPT-4o, Gemini Flash, Local Ollama | **Speed + Cost:** Groq's LPU inference runs at hundreds of tokens/sec, making multi-turn adaptive interviews feel real-time, with generous free/low-cost tier and tool/structured-output support. | Switch to **GPT-4o / Claude** for highest-stakes reasoning accuracy; **Ollama/vLLM** for strict air-gapped enterprise privacy. |
| **Embeddings** | **Google `gemini-embedding-001`** | OpenAI `text-embedding-3-small`, Local `BAAI/bge-small` (HuggingFace) | Avoids installing heavy PyTorch + sentence-transformers weights locally (keeps Docker image tiny and fast on CPU machines) while providing high-dimensional semantic vectors. | Switch to **local `bge-small` / `all-MiniLM`** if zero external API latency/cost or offline privacy is required. |
| **Vector Store** | **ChromaDB (local persistent)** | FAISS, Qdrant, Pinecone, pgvector | Zero separate database server needed—persists directly to `chroma_db/` on disk, supports metadata filtering and easy `.delete(ids=...)` for the GDPR-style Purge button (FAISS lacks native easy ID deletion/metadata filtering). | Switch to **Qdrant or pgvector (Postgres)** when moving from single-user local mode to multi-tenant cloud production. |
| **App State Storage** | **Atomic JSON files (`core/persistence.py`)** | SQLite, PostgreSQL, Redis | Zero schema migrations during fast prototyping; human-readable files (`data/career_state.json`) make debugging and one-click data purge trivial; `.tmp -> shutil.move` prevents half-written corrupt JSON. | Switch to **SQLite** (first step) or **PostgreSQL** as soon as you need concurrent multi-user writes or relational queries across users. |
| **Document Parsing** | **PyMuPDF + Tesseract OCR** | `pypdf`, `pdfplumber`, LlamaParse/Unstructured | `pymupdf` is C-backed and ~10x faster than `pypdf`; hybrid fallback (`< 40 chars/page` -> OCR) avoids slow OCR on normal digital PDFs while still rescuing scanned/image resumes. | Switch to **Vision LLM / Docling / Unstructured** for complex multi-column tables or layout-heavy academic CVs. |
| **Scoring Engine** | **Deterministic Python Rules + Alias Dict** | Pure LLM Scoring ("Rate 1–100") | **100% reproducible, explainable, auditable, $0 cost, <5ms latency.** You can tell a user *exactly* why they got `62.5%` (40% req + 15% pref + ...). | Augment (don't replace) with **semantic embedding similarity** for fuzzy skill wording that aliases miss. |

---

## 7. How to Approach This as a Forward Deployed Engineer (FDE)

An FDE sits at the intersection of **Product, Engineering, and Real Customer Data**:
1. **End-to-End Reliability Over Fancy Empty Folders:** A customer does not care that you planned a `knowledge_graph.py` if `Upload -> Analyze -> Match -> Readiness -> Interview` has a subtle bug (like `experience_alignment` always returning `50%`). Fix the real user loop first.
2. **Ground Truth & Measurable Evals:** Never say *"the AI works well."* Say *"Tested on 10 real resumes × 13 job specs: skill extraction achieved X% recall, retrieval hit Y% Recall@5, and hybrid matching ranked domain-matched JDs in the top-3 Z% of cases."*
3. **Graceful Degradation & Guardrails:** What if Tesseract isn't installed? What if Groq rate-limits (429) or returns bad formatting? What if a resume has 0 skills? Handle edge cases visibly and cleanly.
4. **Honesty & Disclaimers:** CareerCore already nails this in `readiness.py` and `jobs.py` (stating scores are analytical estimates, not hiring probabilities, and disclosing the 13-job sample). Keep that rigor in everything you add.

---

## 8. 5-Day Completion & Evaluation Plan (Dec 11 – Dec 16, 2026)

Your interview is **Dec 19**. Finishing engineering + evals by **Dec 15–16** leaves Dec 17–18 purely for mock walkthroughs, resume polishing, and rest.

```mermaid
flowchart LR
    D1["Day 1 (Dec 11)\nEnv Setup + Fix Core Math Bugs"] --> D2["Day 2 (Dec 12)\nStructured LLM + Full Resume + Semantic Match"]
    D2 --> D3["Day 3 (Dec 13)\nReal-Data Ingestion + Live Jobs + UI Polish"]
    D3 --> D4["Day 4 (Dec 14)\nBuild Evaluation Harness & Run Real Evals"]
    D4 --> D5["Day 5 (Dec 15-16)\nCleanup, Docker, Tests, Resume & Demo Prep"]
```

### Day 1 (Dec 11): Environment Setup & Fix Deterministic Core Bugs
- **Create `.venv` and `.env`:**
  - `python -m venv .venv`, activate it, `pip install -r requirements.txt`.
  - Add valid `GROQ_API_KEY` and `GOOGLE_API_KEY` (and optional `ADZUNA_APP_ID` / `ADZUNA_APP_KEY`) to `.env`.
  - Verify `python -m uvicorn api.main:app --reload` boots and `/ready` shows all providers green.
- **Unify Skill Normalization (Bug #1):**
  - Update `matching/skill_gap.py` to delegate `normalize_skill()` to `intelligence/skill_normalizer.py` (returning lowercased canonical form for set comparison, and canonical display names for UI output).
  - Verify `"k8s"`, `"Kubernetes"`, `"sklearn"`, `"Scikit-learn"`, `"GenAI"`, `"Generative AI"` all match cleanly.
- **Fix Readiness `experience_requirements` Bug (Bug #2):**
  - Pass `experience_requirements` for each `job_id` from loaded jobs inside `compute_multi_role_readiness()` in `intelligence/readiness.py`.
- **Fix Pytest Discovery (Bug #8):**
  - Wrap or move root `test_*.py` scripts into `scripts/` (or guard with `if __name__ == "__main__":`) so `python -m pytest` runs cleanly from root.

### Day 2 (Dec 12): Harden LLM Pipelines & Semantic Matching
- **Fix Resume Truncation Risk (Bug #4):**
  - In `career/resume_analyzer.py`, retrieve full text via `get_resume_text()` when resume length fits context (e.g., `< 12,000` chars), falling back to RAG chunks only for huge multi-page documents.
- **Replace Fragile String Parsing with Structured Output (Bug #5):**
  - Add Pydantic schemas in `schemas/interview.py` (`TurnEvaluation`, `InterviewSummary`) and `roadmap.py` (`MissionEnrichment`).
  - Use `get_structured_llm(...)` from `core/llm.py` instead of `line.startswith("TECHNICAL:")`. Keep regex/line parsing only as a fallback.
- **Wire Hybrid Semantic Matching (Bug #3):**
  - Connect `matching/matcher.py` (`semantic_score` + `overall_score`) into `api/routes/matching.py` (caching job embeddings so you don't re-embed 13 JDs on every click!) and display `semantic_score` + `overall_score` on `frontend/js/pages/jobs.js`.

### Day 3 (Dec 13): Real Data, Live Job Bridge & Repo Hygiene
- **Test with 3–5 Real Resumes (including yours!):**
  - Test digital PDF, multi-column PDF, and image/scanned PDF (verify Tesseract OCR works on Windows).
  - Inspect `data/resume_meta.json` and `data/career_state.json` after each run—catch missing skills and add missing aliases to `intelligence/skill_normalizer.py` (e.g., `Hugging Face`, `HuggingFace`, `Vector DBs`, `ChromaDB`, `FastAPI`).
- **Bridge Live Jobs (Optional Adzuna/Jooble) + UI Details (Bug #6):**
  - Add an option in `jobs/local_job_loader.py` (or a toggle in `POST /api/v1/matching/run`) to include analyzed Adzuna/Jooble jobs from `data/raw_jobs/` after running `jobs/analyzer.py`.
- **Clean Up Dead Code & `Dockerfile` (Bug #7):**
  - Update `Dockerfile` to expose `8000` and run `uvicorn api.main:app --host 0.0.0.0 --port 8000`.
  - Remove or archive stale `intelligence/job_analyzer.py` / `intelligence/resume_analyzer.py` / `retrieval/vector_store.py` (or point them to `core/llm.py` and `_RESUME_COLLECTION`), and remove unused 0-byte placeholder files so the codebase is clean.

### Day 4 (Dec 14): Build & Run Quantitative Evals (`evaluation/`)
This is your **secret weapon for the Dec 19 interview**. Implement three lightweight, repeatable eval scripts in `evaluation/`:
1. **`evaluation/dataset.py`**:
   - Store a clean benchmark of **5–8 realistic anonymized resume texts/PDFs** (varying levels: fresher, ML intern, GenAI engineer, backend-to-AI) with **ground-truth skill lists** + **expected top-3 matching jobs** out of the 13 curated JDs.
2. **`evaluation/retrieval_eval.py`**:
   - Measure **Chunk Retrieval Recall@K** (e.g., `k=3, 5, 6`) against `evaluation/test_cases.py` (like *"What ML libraries does the candidate use?"* -> checks if `PyTorch`, `Scikit-learn` appear in retrieved chunks).
   - Also run **Extraction Precision / Recall / F1**: compare `analyze_resume()` extracted skills against ground-truth skills in `dataset.py`.
3. **`evaluation/generation_eval.py`**:
   - **Matching Ranking Eval:** Verify whether an NLP/RAG resume ranks `sutra_ai_engineer_001` / `qualcomm_ai_engineer_001` higher than a pure CV or Data Analyst JD (MRR / Top-3 Hit Rate).
   - **Career Agent Faithfulness Check (LLM-as-Judge or deterministic check):** Ask 10 adversarial/edge questions (e.g., *"What is my score at Google?"* when Google isn't in the dataset, or *"Do I know Rust?"* when not on resume) and measure **Hallucination Rate** (should be 0%).
   - **Latency & Token Cost Log:** Measure average latency for Upload+Embed, Resume Analysis, Matching, Roadmap Generation, and Interview Turn.
- Save a clean summary table of eval results in `evaluation/RESULTS.md` so you can quote exact numbers in your resume and interview!

### Day 5 (Dec 15–16): Final Testing, Clean Git Push & Interview Story
- Write missing unit tests (`tests/test_ingestion.py`, `tests/test_matching.py`, `tests/test_retrieval.py`) using mocks for Groq/Gemini so `python -m pytest` runs fast and passes 100% offline.
- Initialize your own clean Git repository (`git init`), verify `.gitignore` excludes `.env`, `.venv/`, `chroma_db/`, `data/resumes/`, `data/career_state.json`, `data/interviews/`, and push to your GitHub.
- Practice a **3-minute live demo** + **architecture whiteboard** covering:
  1. The problem (AI career tools hallucinate scores).
  2. The hybrid architecture (deterministic math + Groq structured output + Gemini RAG).
  3. One gnarly bug you found & fixed (e.g., disconnected skill normalizers + readiness dropping experience alignment + structured output hardening).
  4. Your measured eval numbers (`Precision/Recall/F1`, `Recall@K`, `0% hallucination on ungrounded queries`, latency).

---

## 9. Resume Bullets You Can Earn Once Finished (Dec 16)

> *(Only include the exact numbers you actually measure in Day 4!)*

- **Built CareerCore**, an end-to-end AI career intelligence & adaptive interview platform using **FastAPI, Groq (`Llama-3.3-70B`), Google Gemini Embeddings, and ChromaDB**, served via a zero-dependency ES6 SPA.
- **Designed a hybrid deterministic + LLM scoring engine** combining alias-normalized skill-gap set math, cosine semantic similarity, and a 5-dimension readiness rubric—eliminating non-deterministic LLM score hallucination.
- **Engineered a fault-tolerant ingestion & coaching pipeline** featuring PyMuPDF + Tesseract OCR fallback, atomic JSON state persistence, and schema-enforced structured LLM outputs for resume parsing, prioritized learning missions, and adaptive interviews.
- **Built an automated evaluation suite** measuring resume extraction F1 (`X%`), Chroma RAG `Recall@6` (`Y%`), top-3 job ranking accuracy (`Z%`), and grounded agent faithfulness across real resumes and job specifications.
