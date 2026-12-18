-- Serialize the feedback throttle per bucket so concurrent inserts cannot
-- all count below the limit (Codex review on PR #74). The transaction-level
-- advisory lock is held until commit; under READ COMMITTED the count that
-- follows sees rows committed by earlier holders. Applied live as
-- feedback_throttle_serialize.
create or replace function public.feedback_throttle()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  recent integer;
begin
  perform pg_advisory_xact_lock(
    hashtext('feedback_throttle:' || coalesce(new.user_id::text, 'anon'))
  );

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
