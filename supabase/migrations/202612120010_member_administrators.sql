begin;

alter table public.profiles
  drop constraint profiles_check,
  drop constraint password_onboarding_member_only,
  add constraint profile_membership check (
    role='administrator' or (role='association_member')=(member_id is not null)
  ),
  add constraint password_onboarding_member_only check (
    not must_change_password or
    (member_id is not null and credential_version is not null and sessions_valid_after is not null)
  );

create or replace function public.actor_member() returns uuid
language sql stable security definer set search_path='' as $$
  select member_id from public.profiles where id=auth.uid() and public.portal_access_state()='ready'
$$;

-- Serialize with manage_account, password changes and deletion. Protect both
-- staff and linked accounts, including deletes cascading from auth.users.
create function public.guard_admin_removal() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if old.role='administrator' then
    if tg_op='DELETE' then raise exception 'Remove administrator privileges before deletion'; end if;
    if new.role<>'administrator' or (old.active and not new.active) then
      perform pg_catalog.pg_advisory_xact_lock(42600, 1);
      if old.id=auth.uid() then raise exception 'You cannot disable or demote your own account'; end if;
      if old.active and not exists (
        select 1 from public.profiles p left join public.members m on m.id=p.member_id
        where p.id<>old.id and p.role='administrator' and p.active and not p.must_change_password
          and (p.member_id is null or m.active)
      ) then raise exception 'Cannot remove the last active administrator'; end if;
    end if;
  end if;
  if tg_op='DELETE' then return old; end if;
  return new;
end $$;
revoke all on function public.guard_admin_removal() from public,anon,authenticated;
create trigger guard_admin_removal before update of role,active or delete on public.profiles
for each row execute function public.guard_admin_removal();

create function public.set_member_administrator(p_member uuid,p_admin boolean) returns void
language plpgsql security definer set search_path='' as $$
begin
  perform pg_catalog.pg_advisory_xact_lock(42600, 1);
  perform public.require_role(array['administrator']);
  update public.profiles p set role=case when p_admin then 'administrator' else 'association_member' end
    from public.members m where p.member_id=m.id and m.id=p_member
      and ((p_admin and p.role='association_member' and p.active and m.active)
        or (not p_admin and p.role='administrator'));
  if not found then raise exception 'Member access changed. Refresh and try again.'; end if;
  insert into public.audit_logs(actor_id,action,target_id,target_member_reference)
    select auth.uid(),case when p_admin then 'member_promoted' else 'member_admin_removed' end,m.id,m.reference
    from public.members m where m.id=p_member;
end $$;
revoke all on function public.set_member_administrator(uuid,boolean) from public,anon,authenticated;
grant execute on function public.set_member_administrator(uuid,boolean) to authenticated;

-- Membership determines credential eligibility, including during onboarding.
create or replace function public.member_credential_target(p_member uuid)
returns table(auth_id uuid, email text, name text, reference text, allocation integer, credential_version uuid)
language plpgsql stable security definer set search_path='' as $$
begin
  perform public.require_role(array['administrator']);
  return query select u.id,u.email::text,trim(concat_ws(' ',m.title,m.first_name,m.last_name)),m.reference,m.allocation,p.credential_version
    from public.members m join public.profiles p on p.member_id=m.id join auth.users u on u.id=p.id
    where m.id=p_member and m.active and p.active and p.member_id is not null and u.email_confirmed_at is not null and u.deleted_at is null;
end $$;

create or replace function public.note_member_password_write() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if exists(select 1 from public.profiles where id=new.id and member_id is not null) then
    perform pg_catalog.set_config('iwude.password_write_user',new.id::text,true);
  end if;
  return new;
end $$;

create or replace function public.member_access_receipt(p_auth uuid)
returns table(email text, name text, reference text, allocation integer, must_change_password boolean, credential_version uuid)
language sql stable security definer set search_path='' as $$
  select u.email::text, trim(concat_ws(' ',m.title,m.first_name,m.last_name)), m.reference, m.allocation,
    p.must_change_password,p.credential_version
  from public.profiles p join public.members m on m.id=p.member_id join auth.users u on u.id=p.id
  where p.id=p_auth and p.member_id is not null and p.active and m.active and u.email_confirmed_at is not null and u.deleted_at is null
$$;

create or replace function public.member_access_card(p_actor uuid,p_member uuid,p_auth uuid)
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
    where p.member_id is not null and p.active and m.active and u.email_confirmed_at is not null and u.deleted_at is null
      and (m.id=p_member or p.id=p_auth)
      and (actor_role='administrator' or (p.role='association_member' and m.registered_by=p_actor));
  if found then
    insert into public.audit_logs(actor_id,action,target_id)
      select p_actor,'member_access_card_retrieved',m.id
      from public.members m join public.profiles p on p.member_id=m.id
      where m.id=p_member or p.id=p_auth;
  end if;
end $$;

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
    where p.id=new.id and p.member_id is not null and p.active and m.active for update of p;
  -- Auth can write password and metadata together or in separate statements.
  -- The password marker trigger runs later for a combined update.
  if (new.encrypted_password is null or new.encrypted_password is not distinct from old.encrypted_password)
    and pg_catalog.current_setting('iwude.password_write_user',true) is distinct from new.id::text then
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

create or replace function public.allow_portal_password_attempt(p_email text) returns boolean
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
  where lower(u.email)=lower(trim(p_email)) and u.deleted_at is null and p.member_id is not null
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

create or replace function public.reject_disabled_member_session() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if exists (
    select 1 from public.profiles p left join public.members m on m.id=p.member_id
    where p.id=new.user_id and p.member_id is not null and (not p.active or m.active is distinct from true)
  ) then
    raise exception 'Member account is disabled' using errcode='42501';
  end if;
  return new;
end $$;

commit;
