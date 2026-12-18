-- Low-priority audit fixes (Dec 2026).
-- 1. RLS policies call auth.uid() once per statement instead of once per row
--    (Supabase advisor 0003_auth_rls_initplan).
-- 2. anon/authenticated keep only the table privileges the app uses.
--    RLS already blocked the rest; this removes TRUNCATE, DELETE and friends.
-- 3. Size limits on stored JSON and text so one request cannot store
--    megabytes. Limits are far above what the app sends.
-- 4. Feedback throttle: a signed-in user can send 5 feedback forms per
--    10 minutes; anonymous feedback is capped at 120 per 10 minutes overall,
--    which still fits a full classroom finishing at once.

-- 1. RLS initplan
drop policy if exists runs_insert_own on public.runs;
drop policy if exists runs_select_own on public.runs;
drop policy if exists runs_update_own on public.runs;

create policy runs_insert_own on public.runs
  for insert to authenticated
  with check ((select auth.uid()) = user_id);

create policy runs_select_own on public.runs
  for select to authenticated
  using ((select auth.uid()) = user_id);

create policy runs_update_own on public.runs
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists feedback_insert_anyone on public.feedback_responses;

create policy feedback_insert_anyone on public.feedback_responses
  for insert to public
  with check (
    consent_given = true
    and (user_id is null or user_id = (select auth.uid()))
    and (
      run_id is null
      or (select auth.uid()) is null
      or exists (
        select 1 from public.runs r
        where r.id = feedback_responses.run_id
          and r.user_id = (select auth.uid())
      )
    )
  );

-- 2. Least-privilege grants
revoke all on table public.runs from anon, authenticated;
grant select, insert, update on table public.runs to authenticated;
-- The feedback insert policy reads public.runs in an EXISTS check, and
-- Postgres checks table privileges at plan time, so anon needs SELECT on
-- runs for anonymous feedback to work. RLS has no anon policy on runs, so
-- anon still sees no rows.
grant select on table public.runs to anon;

revoke all on table public.feedback_responses from anon, authenticated;
grant insert on table public.feedback_responses to anon, authenticated;

-- 3. Size limits (bytes of the stored text form)
alter table public.runs
  add constraint runs_phase1_answers_size check (octet_length(phase1_answers::text) <= 65536),
  add constraint runs_phase2_answers_size check (octet_length(phase2_answers::text) <= 65536),
  add constraint runs_phase3_answers_size check (octet_length(phase3_answers::text) <= 65536),
  add constraint runs_scores_size check (octet_length(scores::text) <= 65536),
  add constraint runs_display_name_length check (display_name is null or char_length(display_name) <= 320),
  add constraint runs_short_text_length check (
    char_length(theme) <= 100
    and char_length(primary_role) <= 100
    and char_length(secondary_role) <= 100
    and char_length(profile_type) <= 100
  );

alter table public.feedback_responses
  add constraint feedback_answers_size check (octet_length(answers::text) <= 65536);

-- 4. Feedback throttle
create or replace function public.feedback_throttle()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  recent integer;
begin
  if new.user_id is not null then
    select count(*) into recent
    from public.feedback_responses f
    where f.user_id = new.user_id
      and f.created_at > now() - interval '10 minutes';
    if recent >= 5 then
      raise exception 'feedback rate limit reached' using errcode = 'P0001';
    end if;
  else
    select count(*) into recent
    from public.feedback_responses f
    where f.user_id is null
      and f.created_at > now() - interval '10 minutes';
    if recent >= 120 then
      raise exception 'feedback rate limit reached' using errcode = 'P0001';
    end if;
  end if;
  return new;
end;
$$;

revoke all on function public.feedback_throttle() from public, anon, authenticated;

drop trigger if exists feedback_throttle on public.feedback_responses;
create trigger feedback_throttle
  before insert on public.feedback_responses
  for each row execute function public.feedback_throttle();
