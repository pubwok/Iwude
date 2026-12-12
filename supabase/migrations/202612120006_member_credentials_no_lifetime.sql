begin;

-- Preserve existing encrypted cards, their revisions, and Auth passwords.
alter table public.member_sealed_credentials drop column expires_at;
drop function public.member_access_card(uuid,uuid,uuid);

create or replace function public.save_member_temporary_credential(p_profile uuid,p_revision uuid,p_payload jsonb)
returns void language plpgsql security definer set search_path='' as $$
begin
  insert into public.member_sealed_credentials(profile_id,revision,envelope)
  values(p_profile,p_revision,p_payload->>'sealed')
  on conflict (profile_id) do update set revision=excluded.revision,envelope=excluded.envelope;
end $$;

create or replace function public.portal_access_state() returns text
language sql stable security definer set search_path='' as $$
  select case
    when p.sessions_valid_after is not null and not exists (
      select 1 from auth.sessions s
      where s.id=cast(auth.jwt()->>'session_id' as uuid)
        and s.user_id=p.id and s.created_at>=p.sessions_valid_after
    ) then 'session_expired'
    when p.must_change_password and exists (
      select 1 from public.member_sealed_credentials c where c.profile_id=p.id
    ) and not exists (
      select 1 from public.member_password_attempt_limits l where l.profile_id=p.id and l.revision=p.credential_version
    ) then 'temporary_password_unprotected'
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
    if payload->>'recovery' is distinct from 'true' and exists (
      select 1 from public.member_sealed_credentials c where c.profile_id=new.id and
        not exists(select 1 from public.member_password_attempt_limits l where l.profile_id=c.profile_id and l.revision=c.revision)
    ) then
      raise exception 'Password hook unavailable' using errcode='42501';
    end if;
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

-- Application calls this only after validating the operator's live session.
-- Recheck role and membership scope under a lock, and audit before disclosing.
create function public.member_access_card(p_actor uuid,p_member uuid,p_auth uuid)
returns table(auth_id uuid,email text,name text,reference text,allocation integer,credential_version uuid,
  card_status text,envelope text)
language plpgsql security definer set search_path='' as $$
declare actor_role text;
begin
  if (p_member is null)=(p_auth is null) then raise exception 'Specify one member account'; end if;
  perform pg_catalog.pg_advisory_xact_lock(42600, 1);
  select role into actor_role from public.profiles where id=p_actor and active;
  if actor_role is null or actor_role not in ('administrator','registration_officer') then
    raise exception 'Access denied' using errcode='42501';
  end if;
  return query
    select p.id,u.email::text,trim(concat_ws(' ',m.title,m.first_name,m.last_name)),m.reference,m.allocation,
      p.credential_version,
      case when not p.must_change_password then 'activated'
        when c.profile_id is null then 'unavailable'
        else 'temporary' end,
      case when p.must_change_password then c.envelope end
    from public.profiles p join public.members m on m.id=p.member_id join auth.users u on u.id=p.id
    left join public.member_sealed_credentials c on c.profile_id=p.id and c.revision=p.credential_version
    where p.role='association_member' and p.active and m.active and u.email_confirmed_at is not null and u.deleted_at is null
      and (m.id=p_member or p.id=p_auth)
      and (actor_role='administrator' or m.registered_by=p_actor);
  if found then
    insert into public.audit_logs(actor_id,action,target_id)
      select p_actor,'member_access_card_retrieved',m.id
      from public.members m join public.profiles p on p.member_id=m.id
      where m.id=p_member or p.id=p_auth;
  end if;
end $$;
revoke all on function public.member_access_card(uuid,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.member_access_card(uuid,uuid,uuid) to service_role;

-- Configure this as the Auth Password Verification Attempt hook. It covers
-- direct Auth calls as well as the portal's server-side login.
create or replace function public.member_password_verification_hook(event jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  target uuid := (event->>'user_id')::uuid;
  now_at timestamptz := clock_timestamp();
  current_revision uuid;
  attempt_count integer;
begin
  if exists (
    select 1 from public.profiles p left join public.members m on m.id=p.member_id
    where p.id=target and p.role='association_member' and (not p.active or m.active is distinct from true)
  ) then
    return jsonb_build_object('decision','reject','should_logout_user',false,'message','Invalid login credentials');
  end if;
  select c.revision into current_revision
  from public.member_sealed_credentials c join public.profiles p on p.id=c.profile_id
  where p.id=target and p.must_change_password for key share of p;
  if not found then return jsonb_build_object('decision','continue'); end if;
  insert into public.member_password_attempt_limits as limits(profile_id,revision,window_started_at,attempts)
  values(target,current_revision,now_at,1)
  on conflict(profile_id) do update set
    revision=excluded.revision,
    attempts=case when limits.revision<>excluded.revision or limits.window_started_at<=now_at-interval '15 minutes'
      then 1 else least(limits.attempts+1,6) end,
    window_started_at=case when limits.revision<>excluded.revision or limits.window_started_at<=now_at-interval '15 minutes'
      then now_at else limits.window_started_at end
  returning attempts into attempt_count;
  if attempt_count>5 and event->>'valid'='true' then
    return jsonb_build_object('decision','reject','should_logout_user',false,'message','Too many attempts. Try again later.');
  end if;
  return jsonb_build_object('decision','continue');
end $$;
revoke all on function public.member_password_verification_hook(jsonb) from public,anon,authenticated,service_role,supabase_auth_admin;
grant execute on function public.member_password_verification_hook(jsonb) to supabase_auth_admin;

notify pgrst, 'reload schema';
commit;
