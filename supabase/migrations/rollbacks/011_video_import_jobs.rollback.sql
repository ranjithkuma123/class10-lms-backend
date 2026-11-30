-- ============================================================================
-- Rollback for Migration 011: Admin Video URL Import Jobs
-- Safely removes public.video_import_jobs without modifying lesson_video_assets
-- or any existing student/curriculum tables.
-- ============================================================================

DROP TRIGGER IF EXISTS trg_video_import_jobs_updated_at ON public.video_import_jobs;
DROP INDEX IF EXISTS public.uq_video_import_jobs_active_lesson_url;
DROP INDEX IF EXISTS public.idx_video_import_jobs_status_created;
DROP INDEX IF EXISTS public.idx_video_import_jobs_lesson_status;
DROP TABLE IF EXISTS public.video_import_jobs;
