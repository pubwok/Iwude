begin;

-- Auth Admin can write app_metadata in a separate UPDATE inside createUser's transaction.
-- On that path the parent Auth row already exists, so a BEFORE trigger can consume
-- the payload in NEW while creating the profile and its dependent records.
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
  insert into public.profiles(id,name,email,role,member_id) values(new.id,account_name,new.email,portal_role,member);
  insert into public.audit_logs(actor_id,action,target_id) values(actor,action_name,coalesce(member,new.id));
  if tg_op='INSERT' then
    update auth.users set raw_app_meta_data=raw_app_meta_data-'iwude_provision' where id=new.id;
  end if;
  return new;
end $$;

revoke all on function public.provision_portal_account() from public, anon, authenticated, service_role;

create trigger iwude_provision_metadata
before update of raw_app_meta_data on auth.users
for each row when (
  new.raw_app_meta_data->'iwude_provision' is not null
  and (new.raw_app_meta_data->'iwude_provision') is distinct from (old.raw_app_meta_data->'iwude_provision')
)
execute function public.provision_portal_account();

create function public.provisioning_triggers_ready() returns boolean
language sql stable security definer set search_path='' as $$
  select count(*)=2 from pg_catalog.pg_trigger
  where tgrelid='auth.users'::regclass
    and tgfoid='public.provision_portal_account()'::regprocedure
    and tgname in ('iwude_provision_portal','iwude_provision_metadata')
    and tgenabled in ('O','A')
$$;
revoke all on function public.provisioning_triggers_ready() from public, anon, authenticated, service_role;

create or replace function public.provisioning_available() returns boolean
language sql stable security definer set search_path='' as $$
  select public.provisioning_triggers_ready()
    and coalesce(public.actor_role() in ('administrator','registration_officer'),false)
$$;

-- Secret-key-only lookup. It returns provisioning status without selecting passwords,
-- token columns, or returning any raw Auth metadata.
create function public.provisioning_status(p_email text)
returns table(
  auth_id uuid, confirmed boolean, profile_role text, profile_active boolean,
  prior_bootstrap boolean, administrator_exists boolean, triggers_ready boolean
)
language sql stable security definer set search_path='' as $$
  select u.id, u.email_confirmed_at is not null, p.role, p.active,
    coalesce(u.raw_app_meta_data->'iwude_provision'->>'bootstrap' = 'true'
      and u.raw_app_meta_data->'iwude_provision'->>'role'='administrator',false),
    exists(select 1 from public.profiles where role='administrator'),
    public.provisioning_triggers_ready()
  from (values (1)) as anchor(n)
  left join auth.users u on lower(u.email)=lower(trim(p_email)) and u.deleted_at is null
  left join public.profiles p on p.id=u.id
$$;
revoke all on function public.provisioning_status(text) from public, anon, authenticated, service_role;
grant execute on function public.provisioning_status(text) to service_role;

notify pgrst, 'reload schema';
commit;
