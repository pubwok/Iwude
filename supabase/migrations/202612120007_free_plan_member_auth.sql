begin;

create or replace function public.portal_access_state() returns text
language sql stable security definer set search_path='' as $$
  select case
    when p.sessions_valid_after is not null and not exists (
      select 1 from auth.sessions s
      where s.id=cast(auth.jwt()->>'session_id' as uuid)
        and s.user_id=p.id and s.created_at>=p.sessions_valid_after
    ) then 'session_expired'
    when p.must_change_password then 'password_change_required'
    else 'ready'
  end
  from public.profiles p left join public.members m on m.id=p.member_id
  where p.id=auth.uid() and p.active and (p.member_id is null or m.active)
$$;

create or replace function public.apply_member_credential_change() returns trigger
language plpgsql security definer set search_path='' as $$
declare
  payload jsonb := new.raw_app_meta_data->'iwude_credential_change';
  member_profile public.profiles;
  fingerprint text;
  acting_user uuid;
  revision uuid := (payload->>'revision')::uuid;
  change_type text := payload->>'kind';
begin
  new.raw_app_meta_data := new.raw_app_meta_data-'iwude_credential_change';
  perform pg_catalog.pg_advisory_xact_lock(42600, 1);
  select p.* into strict member_profile from public.profiles p join public.members m on m.id=p.member_id
    where p.id=new.id and p.role='association_member' and p.active and m.active for update of p;
  if pg_catalog.current_setting('iwude.password_write_user',true) is distinct from new.id::text then
    raise exception 'A password replacement is required in this transaction' using errcode='23514';
  end if;
  if new.email_confirmed_at is null or revision is null or
    member_profile.credential_version is distinct from (payload->>'expected_revision')::uuid then
    raise exception 'Member credential state changed' using errcode='40001';
  end if;
  if change_type='reset' then
    acting_user := (payload->>'actor')::uuid;
    if not exists(select 1 from public.profiles where id=acting_user and role='administrator' and active) then
      raise exception 'Access denied' using errcode='42501';
    end if;
    insert into public.member_temporary_fingerprints(profile_id,fingerprint) values(new.id,payload->>'fingerprint')
      on conflict (profile_id) do update set fingerprint=excluded.fingerprint;
    perform public.save_member_temporary_credential(new.id,revision,payload);
    delete from public.member_password_attempt_limits where profile_id=new.id;
  elsif change_type='complete' and member_profile.must_change_password then
    acting_user := new.id;
    select f.fingerprint into strict fingerprint from public.member_temporary_fingerprints f where f.profile_id=new.id;
    if payload->>'fingerprint' is null or fingerprint=payload->>'fingerprint' or fingerprint=payload->>'legacy_fingerprint' then
      raise exception 'Choose a different password' using errcode='23514';
    end if;
    delete from public.member_temporary_fingerprints where profile_id=new.id;
    delete from public.member_sealed_credentials where profile_id=new.id;
    delete from public.member_password_attempt_limits where profile_id=new.id;
  else
    raise exception 'Invalid member credential operation' using errcode='42501';
  end if;
  update public.profiles set must_change_password=(change_type='reset'),
    credential_version=revision,sessions_valid_after=clock_timestamp() where id=new.id;
  insert into public.audit_logs(actor_id,action,target_id) values(acting_user,
    case when change_type='reset' then 'member_access_reset' else 'member_password_changed' end,member_profile.member_id);
  return new;
end $$;


-- Keep the previous hook target harmless if a deployment has yet to detach it.
create or replace function public.member_password_verification_hook(event jsonb) returns jsonb
language sql stable set search_path='' as $$
  select jsonb_build_object('decision','continue')
$$;

-- Called only by the portal's server before attempting password authentication.
-- Supabase Auth requests made outside the portal do not run this function.
create function public.allow_portal_password_attempt(p_email text) returns boolean
language plpgsql security definer set search_path='' as $$
declare
  account_id uuid;
  revision_id uuid;
  now_at timestamptz := clock_timestamp();
  attempt_count integer;
begin
  select p.id,p.credential_version into account_id,revision_id
  from auth.users u join public.profiles p on p.id=u.id
  join public.members m on m.id=p.member_id
  where lower(u.email)=lower(trim(p_email)) and u.deleted_at is null and p.role='association_member'
    and p.active and m.active and p.must_change_password
  limit 1 for key share of p;
  if not found or revision_id is null then return true; end if;

  insert into public.member_password_attempt_limits as limits(profile_id,revision,window_started_at,attempts)
  values(account_id,revision_id,now_at,1)
  on conflict(profile_id) do update set
    revision=excluded.revision,
    attempts=case when limits.revision<>excluded.revision or limits.window_started_at<=now_at-interval '15 minutes'
      then 1 else least(limits.attempts+1,6) end,
    window_started_at=case when limits.revision<>excluded.revision or limits.window_started_at<=now_at-interval '15 minutes'
      then now_at else limits.window_started_at end
  returning attempts into attempt_count;
  return attempt_count<=5;
end $$;
revoke all on function public.allow_portal_password_attempt(text) from public,anon,authenticated,service_role;
grant execute on function public.allow_portal_password_attempt(text) to service_role;

-- Reject new sessions for disabled member profiles without an Auth hook.
-- The existing RLS and route checks continue to reject existing sessions.
create function public.reject_disabled_member_session() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if exists (
    select 1 from public.profiles p left join public.members m on m.id=p.member_id
    where p.id=new.user_id and p.role='association_member' and (not p.active or m.active is distinct from true)
  ) then
    raise exception 'Member account is disabled' using errcode='42501';
  end if;
  return new;
end $$;
revoke all on function public.reject_disabled_member_session() from public,anon,authenticated,service_role;
create trigger iwude_reject_disabled_member_session before insert on auth.sessions
for each row execute function public.reject_disabled_member_session();

notify pgrst, 'reload schema';
commit;
