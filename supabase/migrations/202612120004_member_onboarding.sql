begin;

alter table public.profiles add column must_change_password boolean not null default false,
  add column credential_version uuid,
  add column sessions_valid_after timestamptz;
alter table public.profiles add constraint password_onboarding_member_only
  check (not must_change_password or (role='association_member' and credential_version is not null and sessions_valid_after is not null));

-- A SHA-256 fingerprint of a high-entropy temporary password is only used for
-- rejecting reuse. It is never exposed to authenticated clients.
create table public.member_temporary_fingerprints(
  profile_id uuid primary key references public.profiles(id) on delete cascade,
  fingerprint text not null check (fingerprint ~ '^[0-9a-f]{64}$')
);
alter table public.member_temporary_fingerprints enable row level security;
revoke all on public.member_temporary_fingerprints from public, anon, authenticated, service_role;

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
  end if;
  insert into public.audit_logs(actor_id,action,target_id) values(actor,action_name,coalesce(member,new.id));
  if tg_op='INSERT' then
    update auth.users set raw_app_meta_data=raw_app_meta_data-'iwude_provision' where id=new.id;
  end if;
  return new;
end $$;


create function public.portal_access_state() returns text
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
revoke all on function public.portal_access_state() from public, anon, authenticated;
grant execute on function public.portal_access_state() to authenticated;

create or replace function public.actor_role() returns text
language sql stable security definer set search_path='' as $$
  select role from public.profiles where id=auth.uid() and public.portal_access_state()='ready'
$$;

-- The member's own profile remains readable for the change-password page.
-- Business policies and authenticated RPCs keep enforcing actor_role/actor_member.
create function public.member_credential_target(p_member uuid)
returns table(auth_id uuid, email text, name text, reference text, allocation integer, credential_version uuid)
language plpgsql stable security definer set search_path='' as $$
begin
  perform public.require_role(array['administrator']);
  return query select u.id,u.email::text,trim(concat_ws(' ',m.title,m.first_name,m.last_name)),m.reference,m.allocation,p.credential_version
    from public.members m join public.profiles p on p.member_id=m.id join auth.users u on u.id=p.id
    where m.id=p_member and m.active and p.active and p.role='association_member' and u.email_confirmed_at is not null and u.deleted_at is null;
end $$;
revoke all on function public.member_credential_target(uuid) from public, anon, authenticated;
grant execute on function public.member_credential_target(uuid) to authenticated;

-- Require an actual password write within the same Auth transaction. The
-- transaction-local marker contains a user UUID only, and expires at commit.
create function public.note_member_password_write() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if exists(select 1 from public.profiles where id=new.id and role='association_member') then
    perform pg_catalog.set_config('iwude.password_write_user',new.id::text,true);
  end if;
  return new;
end $$;
revoke all on function public.note_member_password_write() from public, anon, authenticated, service_role;
create trigger iwude_member_password_write before update of encrypted_password on auth.users
for each row when (new.encrypted_password is distinct from old.encrypted_password and new.encrypted_password is not null)
execute function public.note_member_password_write();

-- Both the new Auth password and the trusted app_metadata are written by a
-- single Auth Admin API operation. Raising here rolls both changes back.
create function public.apply_member_credential_change() returns trigger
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
  elsif change_type='complete' and member_profile.must_change_password then
    acting_user := new.id;
    select f.fingerprint into strict fingerprint from public.member_temporary_fingerprints f where f.profile_id=new.id;
    if payload->>'fingerprint' is null or fingerprint=payload->>'fingerprint' then
      raise exception 'Choose a different password' using errcode='23514';
    end if;
    delete from public.member_temporary_fingerprints where profile_id=new.id;
  else
    raise exception 'Invalid member credential operation' using errcode='42501';
  end if;
  update public.profiles set must_change_password=(change_type='reset'),
    credential_version=revision,sessions_valid_after=clock_timestamp() where id=new.id;
  insert into public.audit_logs(actor_id,action,target_id) values(acting_user,
    case when change_type='reset' then 'member_access_reset' else 'member_password_changed' end,member_profile.member_id);
  return new;
end $$;
revoke all on function public.apply_member_credential_change() from public, anon, authenticated, service_role;
create trigger iwude_member_credential_change before update of raw_app_meta_data on auth.users
for each row when (new.raw_app_meta_data->'iwude_credential_change' is not null
  and (new.raw_app_meta_data->'iwude_credential_change') is distinct from (old.raw_app_meta_data->'iwude_credential_change'))
execute function public.apply_member_credential_change();

-- Verify the expected profile, Auth identity and persisted credential revision
-- without returning hashes, tokens or raw Auth metadata.
create function public.member_access_receipt(p_auth uuid)
returns table(email text, name text, reference text, allocation integer, must_change_password boolean, credential_version uuid)
language sql stable security definer set search_path='' as $$
  select u.email::text, trim(concat_ws(' ',m.title,m.first_name,m.last_name)), m.reference, m.allocation,
    p.must_change_password,p.credential_version
  from public.profiles p join public.members m on m.id=p.member_id join auth.users u on u.id=p.id
  where p.id=p_auth and p.role='association_member' and p.active and m.active and u.email_confirmed_at is not null and u.deleted_at is null
$$;
revoke all on function public.member_access_receipt(uuid) from public, anon, authenticated, service_role;
grant execute on function public.member_access_receipt(uuid) to service_role;

create function public.is_member_temporary_password(p_fingerprint text) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.member_temporary_fingerprints
    where profile_id=auth.uid() and fingerprint=p_fingerprint
      and public.portal_access_state()='password_change_required')
$$;
revoke all on function public.is_member_temporary_password(text) from public, anon, authenticated;
grant execute on function public.is_member_temporary_password(text) to authenticated;

create function public.member_onboarding_status(p_event uuid) returns table(member_id uuid,status text)
language plpgsql stable security definer set search_path='' as $$
begin
  perform public.require_role(array['administrator','registration_officer']);
  return query select m.id,case
    when not m.active or p.active=false then 'Deactivated'
    when p.id is null then 'Access not set up'
    when p.must_change_password then 'Password change required'
    else 'Access enabled' end
  from public.members m left join public.profiles p on p.member_id=m.id where m.event_id=p_event;
end $$;
revoke all on function public.member_onboarding_status(uuid) from public, anon, authenticated;
grant execute on function public.member_onboarding_status(uuid) to authenticated;

notify pgrst, 'reload schema';
commit;
