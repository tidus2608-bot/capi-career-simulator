-- Audit fixes, Dec 18 2026 (already applied to the live project as
-- audit_cleanup_storage_and_duplicates and runs_confidence_factor_nullable).

-- 1. The app stopped sending confidence_factor in Sep 2026. 0001_runs.sql has the
--    column nullable, but the live column was NOT NULL, so every new save failed.
alter table public.runs alter column confidence_factor drop not null;

-- 2. Close anonymous uploads/overwrites to the public "static" storage bucket
--    (left over from an early prototype; the app does not use storage).
drop policy if exists anon_insert_static on storage.objects;
drop policy if exists anon_update_static on storage.objects;

-- 3. Legacy duplicates of runs_insert_own / runs_select_own (same checks).
drop policy if exists "users insert own runs" on public.runs;
drop policy if exists "users read own runs" on public.runs;

-- 4. Duplicate indexes.
drop index if exists public.idx_runs_user_created; -- same as runs_user_idx
drop index if exists public.admins_email_unique;   -- same as admins_pkey

-- 5. Index the feedback user foreign key.
create index if not exists feedback_responses_user_id_idx on public.feedback_responses (user_id);
