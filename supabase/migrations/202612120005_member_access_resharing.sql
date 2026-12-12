begin;

create table public.member_sealed_credentials (
  profile_id uuid primary key references public.profiles(id) on delete cascade,
  revision uuid not null,
  envelope text not null check (envelope ~ '^[A-Za-z0-9_-]{16}[.][A-Za-z0-9_-]{22}[.][A-Za-z0-9_-]{10}$'),
  expires_at timestamptz not null
);
create table public.member_password_attempt_limits (
  profile_id uuid primary key references public.profiles(id) on delete cascade,
  revision uuid not null,
  window_started_at timestamptz not null,
  attempts integer not null check (attempts between 1 and 6)
);
alter table public.member_sealed_credentials enable row level security;
alter table public.member_password_attempt_limits enable row level security;
revoke all on public.member_sealed_credentials,public.member_password_attempt_limits from public,anon,authenticated,service_role,supabase_auth_admin;

create function public.save_member_temporary_credential(p_profile uuid,p_revision uuid,p_payload jsonb)
returns void language plpgsql security definer set search_path='' as $$
declare ttl integer := (p_payload->>'ttl_minutes')::integer;
begin
  if ttl is null or ttl not between 15 and 1440 then
    raise exception 'Invalid temporary credential lifetime';
  end if;
  insert into public.member_sealed_credentials(profile_id,revision,envelope,expires_at)
  values(p_profile,p_revision,p_payload->>'sealed',clock_timestamp()+make_interval(mins=>ttl))
  on conflict (profile_id) do update set revision=excluded.revision,envelope=excluded.envelope,expires_at=excluded.expires_at;
end $$;
revoke all on function public.save_member_temporary_credential(uuid,uuid,jsonb) from public,anon,authenticated,service_role,supabase_auth_admin;

create or replace function public.provision_portal_account() returns trigger
language plpgsql security definer set search_path='' as $$
declare
  payload jsonb := new.raw_app_meta_data->'iwude_provision';
  actor uuid;
  actor_role text;
  portal_role text;
  member uuid;
  event_row public.events;
  account_name text;
  action_name text;
begin
  if payload is null then return new; end if;
  if tg_op='UPDATE' then
    new.raw_app_meta_data := new.raw_app_meta_data-'iwude_provision';
    if exists(select 1 from public.profiles where id=new.id) then
      return new;
    end if;
  end if;
  portal_role := payload->>'role';
  account_name := trim(payload->>'name');
  if account_name is null or length(account_name) not between 2 and 150 or new.email is null then
    raise exception 'Invalid account details';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(42600, 1);
  if payload->>'bootstrap' = 'true' then
    if payload ? 'expected_email' and lower(new.email) is distinct from lower(payload->>'expected_email') then
      raise exception 'Auth email changed during bootstrap';
    end if;
    if portal_role is distinct from 'administrator' or exists(select from public.profiles where role='administrator') then
      raise exception 'An administrator already exists';
    end if;
    actor := new.id;
    action_name := 'administrator_bootstrapped';
  else
    actor := (payload->>'actor')::uuid;
    select role into actor_role from public.profiles where id=actor and active for update;
    if portal_role='association_member' then
      if actor_role is null or actor_role not in ('administrator','registration_officer') then raise exception 'Access denied'; end if;
      if payload ? 'attach_member' then
        if actor_role<>'administrator' then raise exception 'Access denied'; end if;
        select id into strict member from public.members where id=(payload->>'attach_member')::uuid and active and lower(email)=lower(new.email) for update;
        if exists(select 1 from public.profiles where member_id=member) then raise exception 'Member already has access'; end if;
        insert into public.invitations(member_id) values(member) on conflict do nothing;
        action_name := 'member_access_provisioned';
      else
        select * into strict event_row from public.events where id=(payload->>'event')::uuid for share;
        insert into public.members(event_id,reference,title,first_name,last_name,phone,email,allocation,registered_by)
        values(event_row.id, upper(trim(payload->>'reference')), payload->>'title', trim(payload->>'first_name'),
          trim(payload->>'last_name'), trim(payload->>'phone'), new.email, event_row.default_allocation, actor)
        returning id into member;
        insert into public.invitations(member_id) values(member);
        action_name := 'member_registered';
      end if;
    elsif actor_role='administrator' and portal_role in ('administrator','registration_officer','verification_officer') then
      action_name := 'staff_created';
    else
      raise exception 'Access denied';
    end if;
  end if;
  insert into public.profiles(id,name,email,role,member_id,must_change_password,credential_version,sessions_valid_after)
  values(new.id,account_name,new.email,portal_role,member,portal_role='association_member',
    case when portal_role='association_member' then (payload->>'credential_revision')::uuid end,
    case when portal_role='association_member' then clock_timestamp() end);
  if portal_role='association_member' then
    insert into public.member_temporary_fingerprints(profile_id,fingerprint)
    values(new.id,payload->>'temporary_fingerprint');
    perform public.save_member_temporary_credential(new.id,(payload->>'credential_revision')::uuid,payload);
  end if;
  insert into public.audit_logs(actor_id,action,target_id) values(actor,action_name,coalesce(member,new.id));
  if tg_op='INSERT' then
    update auth.users set raw_app_meta_data=raw_app_meta_data-'iwude_provision' where id=new.id;
  end if;
  return new;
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
      select 1 from public.member_sealed_credentials c where c.profile_id=p.id and c.expires_at<=statement_timestamp()
    ) then 'temporary_password_expired'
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
        (c.expires_at<=clock_timestamp() or not exists(select 1 from public.member_password_attempt_limits l where l.profile_id=c.profile_id and l.revision=c.revision))
    ) then
      raise exception 'Temporary password expired or password hook unavailable' using errcode='42501';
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
  card_status text,expires_at timestamptz,envelope text)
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
        when c.expires_at<=statement_timestamp() then 'expired'
        else 'temporary' end,
      c.expires_at,
      case when p.must_change_password and c.expires_at>statement_timestamp() then c.envelope end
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
create function public.member_password_verification_hook(event jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  target uuid := (event->>'user_id')::uuid;
  now_at timestamptz := clock_timestamp();
  expires timestamptz;
  current_revision uuid;
  attempt_count integer;
begin
  select c.expires_at,c.revision into expires,current_revision
  from public.member_sealed_credentials c join public.profiles p on p.id=c.profile_id
  where p.id=target and p.must_change_password for key share of p;
  if not found then return jsonb_build_object('decision','continue'); end if;
  if expires<=now_at then
    if event->>'valid'='true' then
      return jsonb_build_object('decision','reject','should_logout_user',false,'message','Temporary access has expired.');
    end if;
    return jsonb_build_object('decision','continue');
  end if;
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
