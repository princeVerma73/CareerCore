"""
CareerCore — Resume ingestion pipeline.

Orchestrates: load -> split -> embed -> store in Supabase pgvector
(``resume_chunks`` table filtered by ``user_id``) with automatic local
ChromaDB fallback scoped per ``user_id`` when DB is unset or unreachable.
"""
from __future__ import annotations

import hashlib
import logging
import re
from pathlib import Path
from typing import Any

from langchain_chroma import Chroma
from langchain_core.documents import Document

from backend.core.auth import DEFAULT_USER_ID, normalize_user_id, safe_user_slug
from backend.core.config import get_settings
from backend.core.db import (
    _pg_available,
    _rest_available,
    get_pg_connection,
    get_supabase_client,
    mark_rest_failure,
)
from backend.rag.embeddings import get_embeddings
from backend.rag.loaders import load_resume
from backend.rag.splitter import split_documents

logger = logging.getLogger(__name__)

# Chroma collection base name dedicated to resumes
_RESUME_COLLECTION = "resume_collection"


def _chroma_collection_for_user(
    base_collection: str = _RESUME_COLLECTION,
    user_id: str = DEFAULT_USER_ID,
) -> str:
    """Return a Chroma-valid collection name (3-63 chars, [a-zA-Z0-9_-]) per user."""
    uid = normalize_user_id(user_id)
    if uid == DEFAULT_USER_ID:
        return base_collection
    slug = re.sub(r"[^a-zA-Z0-9_-]+", "_", safe_user_slug(uid)).strip("_-") or "user"
    digest = hashlib.sha256(uid.encode("utf-8")).hexdigest()[:8]
    name = f"{base_collection}_{slug[:28]}_{digest}"
    return name[:63]


def _get_chroma(
    collection_name: str = _RESUME_COLLECTION,
    user_id: str = DEFAULT_USER_ID,
) -> Chroma:
    """Return the per-user Chroma vector store."""
    settings = get_settings()
    embeddings = get_embeddings()
    scoped_collection = _chroma_collection_for_user(collection_name, user_id)
    return Chroma(
        collection_name=scoped_collection,
        embedding_function=embeddings,
        persist_directory=str(settings.chroma_dir),
    )


def _vector_literal(vec: list[float]) -> str:
    return "[" + ",".join(f"{float(v):.8f}" for v in vec) + "]"


class PgVectorResumeRetriever:
    """Retriever querying ``public.resume_chunks`` strictly filtered by ``user_id``."""

    def __init__(self, user_id: str, k: int = 6) -> None:
        self.user_id = normalize_user_id(user_id)
        self.k = k

    def invoke(self, query: str) -> list[Document]:
        embeddings = get_embeddings()
        query_vec = embeddings.embed_query(query)
        vec_lit = _vector_literal(query_vec)

        if _pg_available():
            try:
                with get_pg_connection() as conn:
                    with conn.cursor() as cur:
                        cur.execute(
                            """
                            SELECT content, chunk_index
                            FROM public.resume_chunks
                            WHERE user_id = %s
                            ORDER BY embedding <=> %s::vector
                            LIMIT %s
                            """,
                            (self.user_id, vec_lit, self.k),
                        )
                        rows = cur.fetchall()
                return [
                    Document(
                        page_content=r[0],
                        metadata={"user_id": self.user_id, "chunk_index": r[1]},
                    )
                    for r in rows
                    if r[0]
                ]
            except Exception as exc:
                logger.debug("PgVector retrieval fell back (%s)", exc)

        if _rest_available():
            try:
                client = get_supabase_client()
                if client is not None:
                    try:
                        rpc_res = client.rpc(
                            "match_resume_chunks",
                            {
                                "query_embedding": query_vec,
                                "match_user_id": self.user_id,
                                "match_count": self.k,
                            },
                        ).execute()
                        rows = rpc_res.data or []
                        return [
                            Document(
                                page_content=r["content"],
                                metadata={
                                    "user_id": self.user_id,
                                    "chunk_index": r.get("chunk_index"),
                                },
                            )
                            for r in rows
                            if r.get("content")
                        ]
                    except Exception:
                        res = (
                            client.table("resume_chunks")
                            .select("content, chunk_index")
                            .eq("user_id", self.user_id)
                            .order("chunk_index")
                            .limit(self.k)
                            .execute()
                        )
                        return [
                            Document(
                                page_content=r["content"],
                                metadata={
                                    "user_id": self.user_id,
                                    "chunk_index": r.get("chunk_index"),
                                },
                            )
                            for r in (res.data or [])
                            if r.get("content")
                        ]
            except Exception as exc:
                mark_rest_failure(exc)

        # Fallback to Chroma
        return _get_chroma(_RESUME_COLLECTION, self.user_id).as_retriever(
            search_type="similarity",
            search_kwargs={"k": self.k},
        ).invoke(query)


def _ingest_chunks_pg(
    conn: Any,
    uid: str,
    chunks: list[Document],
    vectors: list[list[float]],
    clear_existing: bool,
) -> None:
    with conn.cursor() as cur:
        if clear_existing:
            cur.execute("DELETE FROM public.resume_chunks WHERE user_id = %s", (uid,))
        for idx, (chunk, vec) in enumerate(zip(chunks, vectors)):
            cur.execute(
                """
                INSERT INTO public.resume_chunks (user_id, chunk_index, content, embedding)
                VALUES (%s, %s, %s, %s::vector)
                """,
                (uid, idx, chunk.page_content, _vector_literal(vec)),
            )


def _ingest_chunks_rest(
    client: Any,
    uid: str,
    chunks: list[Document],
    vectors: list[list[float]],
    clear_existing: bool,
) -> None:
    if clear_existing:
        client.table("resume_chunks").delete().eq("user_id", uid).execute()
    rows = [
        {
            "user_id": uid,
            "chunk_index": idx,
            "content": chunk.page_content,
            "embedding": vec,
        }
        for idx, (chunk, vec) in enumerate(zip(chunks, vectors))
    ]
    if rows:
        client.table("resume_chunks").insert(rows).execute()


def ingest_resume(
    file_path: str | Path,
    *,
    clear_existing: bool = True,
    collection_name: str = _RESUME_COLLECTION,
    user_id: str = DEFAULT_USER_ID,
) -> dict:
    """
    Full ingestion pipeline for a single resume file scoped to ``user_id``.
    """
    uid = normalize_user_id(user_id)
    path = Path(file_path).resolve()

    # 1. Load
    logger.info("Loading resume for user_id=%s: %s", uid, path)
    documents: list[Document] = load_resume(str(path))

    # 2. Split
    chunks: list[Document] = split_documents(documents)
    logger.info("Split into %d chunks", len(chunks))

    if not chunks:
        raise ValueError(f"Resume produced 0 chunks after splitting: {path}")

    for chunk in chunks:
        chunk.metadata["user_id"] = uid

    # 3. Store in Postgres pgvector / Supabase REST when available
    stored_cloud = False
    if _pg_available() or _rest_available():
        embeddings = get_embeddings()
        vectors = embeddings.embed_documents([c.page_content for c in chunks])

        if _pg_available():
            try:
                with get_pg_connection() as conn:
                    _ingest_chunks_pg(conn, uid, chunks, vectors, clear_existing)
                stored_cloud = True
                logger.info("Stored %d chunks in pgvector for user_id=%s", len(chunks), uid)
            except Exception as exc:
                logger.debug("PgVector ingest fell back (%s)", exc)

        if not stored_cloud and _rest_available():
            try:
                client = get_supabase_client()
                if client is not None:
                    _ingest_chunks_rest(client, uid, chunks, vectors, clear_existing)
                    stored_cloud = True
                    logger.info("Stored %d chunks in Supabase REST for user_id=%s", len(chunks), uid)
            except Exception as exc:
                mark_rest_failure(exc)

    # 4. Local Chroma fallback when cloud storage is unset/unavailable
    if not stored_cloud:
        store = _get_chroma(collection_name, uid)
        if clear_existing:
            try:
                existing = store.get()
                if existing and existing.get("ids"):
                    store.delete(ids=existing["ids"])
            except Exception as exc:
                logger.warning("Could not clear existing chunks: %s", exc)
        store.add_documents(chunks)
        logger.info("Stored %d chunks in local Chroma for user_id=%s", len(chunks), uid)

    return {
        "chunks_stored": len(chunks),
        "source": str(path),
        "pages": len(documents),
    }


def get_retriever(
    collection_name: str = _RESUME_COLLECTION,
    k: int = 6,
    user_id: str = DEFAULT_USER_ID,
):
    """Return a per-user retriever backed by pgvector or local ChromaDB."""
    uid = normalize_user_id(user_id)
    if _pg_available() or _rest_available():
        return PgVectorResumeRetriever(user_id=uid, k=k)
    store = _get_chroma(collection_name, uid)
    return store.as_retriever(
        search_type="similarity",
        search_kwargs={"k": k},
    )


def get_resume_text(
    collection_name: str = _RESUME_COLLECTION,
    user_id: str = DEFAULT_USER_ID,
) -> str:
    """Retrieve all stored resume text for ``user_id`` as a single string."""
    uid = normalize_user_id(user_id)

    if _pg_available():
        try:
            with get_pg_connection() as conn:
                with conn.cursor() as cur:
                    cur.execute(
                        """
                        SELECT content
                        FROM public.resume_chunks
                        WHERE user_id = %s
                        ORDER BY chunk_index ASC
                        """,
                        (uid,),
                    )
                    docs = [r[0] for r in cur.fetchall() if r[0]]
            return " ".join(docs)
        except Exception as exc:
            logger.debug("PgVector get_resume_text fell back (%s)", exc)

    if _rest_available():
        try:
            client = get_supabase_client()
            if client is not None:
                res = (
                    client.table("resume_chunks")
                    .select("content")
                    .eq("user_id", uid)
                    .order("chunk_index")
                    .execute()
                )
                docs = [r["content"] for r in (res.data or []) if r.get("content")]
                return " ".join(docs)
        except Exception as exc:
            mark_rest_failure(exc)

    store = _get_chroma(collection_name, uid)
    try:
        data = store.get()
        docs = data.get("documents", []) or []
        return " ".join(d for d in docs if d)
    except Exception as exc:
        logger.warning("Could not retrieve resume text: %s", exc)
        return ""


def has_resume(
    collection_name: str = _RESUME_COLLECTION,
    user_id: str = DEFAULT_USER_ID,
) -> bool:
    """Return True if ``user_id`` has at least one indexed resume chunk."""
    uid = normalize_user_id(user_id)

    if _pg_available():
        try:
            with get_pg_connection() as conn:
                with conn.cursor() as cur:
                    cur.execute(
                        "SELECT 1 FROM public.resume_chunks WHERE user_id = %s LIMIT 1",
                        (uid,),
                    )
                    return cur.fetchone() is not None
        except Exception as exc:
            logger.debug("PgVector has_resume fell back (%s)", exc)

    if _rest_available():
        try:
            client = get_supabase_client()
            if client is not None:
                res = (
                    client.table("resume_chunks")
                    .select("id")
                    .eq("user_id", uid)
                    .limit(1)
                    .execute()
                )
                return bool(res.data)
        except Exception as exc:
            mark_rest_failure(exc)

    store = _get_chroma(collection_name, uid)
    try:
        data = store.get()
        return bool(data and data.get("ids"))
    except Exception:
        return False


def clear_user_resume_chunks(
    user_id: str = DEFAULT_USER_ID,
    collection_name: str = _RESUME_COLLECTION,
) -> None:
    """Delete local Chroma resume chunks belonging to ``user_id``."""
    uid = normalize_user_id(user_id)
    store = _get_chroma(collection_name, uid)
    existing = store.get()
    if existing and existing.get("ids"):
        store.delete(ids=existing["ids"])
