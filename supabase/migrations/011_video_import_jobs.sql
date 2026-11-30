-- ============================================================================
-- Migration 011: Admin Video URL Import Jobs (Frenzine Downly -> Offline Vault)
-- Strictly additive & idempotent — stores admin-approved source URLs and
-- ingestion lifecycle metadata securely isolated from student clients.
-- Rollback: supabase/migrations/rollbacks/011_video_import_jobs.rollback.sql
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.video_import_jobs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    lesson_id UUID NOT NULL REFERENCES public.lessons(id) ON DELETE CASCADE,
    source_type TEXT NOT NULL DEFAULT 'facebook'
        CHECK (source_type IN ('facebook', 'authorized_url')),
    source_url TEXT NOT NULL,
    normalized_url TEXT NOT NULL,
    quality_label TEXT NOT NULL DEFAULT '720p',
    status TEXT NOT NULL DEFAULT 'pending'
        CHECK (status IN (
            'pending',
            'queued',
            'extracting',
            'downloading',
            'validating',
            'importing',
            'ready',
            'failed',
            'cancelled'
        )),
    progress_percent NUMERIC(5,2) NOT NULL DEFAULT 0
        CHECK (progress_percent >= 0 AND progress_percent <= 100),
    processing_stage TEXT NOT NULL DEFAULT 'Pending',
    requested_by UUID REFERENCES public.admin_users(id) ON DELETE SET NULL,
    worker_job_id TEXT,
    video_asset_id UUID REFERENCES public.lesson_video_assets(id) ON DELETE SET NULL,
    error_code TEXT,
    error_message TEXT,
    file_size_bytes BIGINT CHECK (file_size_bytes IS NULL OR file_size_bytes >= 0),
    duration_seconds NUMERIC CHECK (duration_seconds IS NULL OR duration_seconds >= 0),
    resolution TEXT,
    sha256 TEXT CHECK (sha256 IS NULL OR sha256 ~ '^[a-f0-9]{64}$'),
    retry_count INTEGER NOT NULL DEFAULT 0 CHECK (retry_count >= 0),
    idempotency_key TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    completed_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_video_import_jobs_lesson_status
    ON public.video_import_jobs(lesson_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_video_import_jobs_status_created
    ON public.video_import_jobs(status, created_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS uq_video_import_jobs_active_lesson_url
    ON public.video_import_jobs(lesson_id, normalized_url)
    WHERE status IN ('pending', 'queued', 'extracting', 'downloading', 'validating', 'importing');

DROP TRIGGER IF EXISTS trg_video_import_jobs_updated_at ON public.video_import_jobs;
CREATE TRIGGER trg_video_import_jobs_updated_at
    BEFORE UPDATE ON public.video_import_jobs
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Strict Row Level Security: backend service-role ONLY.
-- Students and anonymous clients MUST NEVER read source_url or mutate import jobs.
ALTER TABLE public.video_import_jobs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.video_import_jobs FROM anon, authenticated;
