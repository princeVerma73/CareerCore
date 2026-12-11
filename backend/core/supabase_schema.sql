-- CareerCore — Multi-User Supabase Schema (PostgreSQL + pgvector)
-- Run this in Supabase SQL Editor if permissions or vector RPC are not yet enabled.

CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE IF NOT EXISTS public.user_profiles (
    user_id TEXT PRIMARY KEY,
    email TEXT,
    resume_filename TEXT,
    profile_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.user_match_history (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id TEXT NOT NULL,
    readiness_score NUMERIC,
    matches_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    roadmap_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_user_match_history_user_created
    ON public.user_match_history (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.interview_sessions (
    session_id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    session_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_interview_sessions_user_updated
    ON public.interview_sessions (user_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS public.resume_chunks (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id TEXT NOT NULL,
    chunk_index INTEGER NOT NULL,
    content TEXT NOT NULL,
    embedding VECTOR(768),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_resume_chunks_user_idx
    ON public.resume_chunks (user_id, chunk_index);

-- Grant permissions for Supabase REST API (service_role / authenticated)
GRANT USAGE ON SCHEMA public TO service_role, authenticated, anon;
GRANT ALL ON TABLE public.user_profiles TO service_role;
GRANT ALL ON TABLE public.user_match_history TO service_role;
GRANT ALL ON TABLE public.interview_sessions TO service_role;
GRANT ALL ON TABLE public.resume_chunks TO service_role;

-- Optional vector similarity RPC for supabase-py REST fallback
CREATE OR REPLACE FUNCTION public.match_resume_chunks(
    query_embedding VECTOR(768),
    match_user_id TEXT,
    match_count INT DEFAULT 6
)
RETURNS TABLE (
    id UUID,
    chunk_index INT,
    content TEXT,
    similarity FLOAT
)
LANGUAGE sql
STABLE
AS $$
    SELECT
        rc.id,
        rc.chunk_index,
        rc.content,
        1 - (rc.embedding <=> query_embedding) AS similarity
    FROM public.resume_chunks rc
    WHERE rc.user_id = match_user_id
    ORDER BY rc.embedding <=> query_embedding
    LIMIT match_count;
$$;
