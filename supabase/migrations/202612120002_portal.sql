begin;

alter table public.guests drop constraint if exists guests_full_name_check;
alter table public.guests add constraint guests_full_name_check check(length(trim(full_name)) between 1 and 120);

alter table public.profiles add column email text;
alter table public.guests add constraint guests_contact_lengths
  check (length(title)<=40 and length(phone)<=24 and length(email)<=254)
  not valid;
alter table public.events add column allocation_limit integer not null default 2147483647
  check (allocation_limit >= default_allocation);
update public.profiles p set email = u.email from auth.users u where u.id = p.id;
alter table public.members add column registered_by uuid references public.profiles(id);
create index members_event on public.members(event_id, id);
create index guests_member on public.guests(member_id);
create index invitations_member on public.invitations(member_id);
create index check_ins_invitation on public.check_ins(invitation_id);
create index adjustments_member on public.allocation_adjustments(member_id);
create unique index invitations_reference_folded on public.invitations(upper(reference));
alter table public.guests add constraint guests_id_member_unique unique(id, member_id);
alter table public.invitations add constraint invitation_guest_owner
  foreign key(guest_id, member_id) references public.guests(id, member_id);
alter table public.check_ins add constraint check_ins_reversal_pair
  check ((reversed_at is null) = (reversed_by is null));

create or replace function public.actor_role() returns text
language sql stable security definer set search_path='' as $$
  select p.role from public.profiles p left join public.members m on m.id=p.member_id
  where p.id=auth.uid() and p.active and (p.member_id is null or m.active)
$$;
create or replace function public.actor_member() returns uuid
language sql stable security definer set search_path='' as $$
  select member_id from public.profiles where id=auth.uid() and public.actor_role()='association_member'
$$;

alter policy guests_read on public.guests using(public.actor_role()='administrator' or member_id=public.actor_member());
alter policy invitations_read on public.invitations using(public.actor_role()='administrator' or member_id=public.actor_member() or (public.actor_role()='registration_officer' and guest_id is null));
alter policy checkins_read on public.check_ins using(public.actor_role()='administrator' or exists(select 1 from public.invitations i where i.id=invitation_id and i.member_id=public.actor_member()));
alter policy adjustments_read on public.allocation_adjustments using(public.actor_role()='administrator' or member_id=public.actor_member());
revoke execute on function public.register_member(uuid,text,text,text,text,text,text,integer) from public, anon, authenticated, service_role;
revoke execute on function public.require_role(text[]) from public, anon, authenticated;

-- Keep the existing row locks and admission transactions while reducing mutation privileges.
create or replace function public.issue_guest(p_member uuid,p_name text,p_title text default '',p_phone text default null,p_email text default null) returns uuid language plpgsql security definer set search_path='' as $$ declare m public.members; gid uuid; iid uuid; begin
perform public.require_role(array['administrator','association_member']);
if public.actor_role()='association_member' and public.actor_member() is distinct from p_member then raise exception 'Access denied'; end if;
select * into m from public.members where id=p_member for update;
if not found or not m.active then raise exception 'Inactive or missing member'; end if;
if (select count(*) from public.invitations where member_id=p_member and guest_id is not null and status<>'revoked')>=m.allocation then raise exception 'No invitation slots remain'; end if;
insert into public.guests(member_id,full_name,title,phone,email) values(p_member,trim(p_name),p_title,p_phone,p_email) returning id into gid;
insert into public.invitations(member_id,guest_id) values(p_member,gid) returning id into iid;
insert into public.audit_logs(actor_id,action,target_id) values(auth.uid(),'guest_issued',iid); return iid; end $$;
create or replace function public.cancel_invitation(p_id uuid) returns void language plpgsql security definer set search_path='' as $$ declare i public.invitations; begin
perform public.require_role(array['administrator','association_member']); select * into i from public.invitations where id=p_id; if not found then raise exception 'Invitation not found'; end if;
if public.actor_role()='association_member' and (public.actor_member() is distinct from i.member_id or i.guest_id is null) then raise exception 'Access denied'; end if;
perform 1 from public.members where id=i.member_id for update; update public.invitations set status='revoked' where id=p_id and status='active'; if not found then raise exception 'Only active invitations can be revoked'; end if;
insert into public.audit_logs(actor_id,action,target_id) values(auth.uid(),'invitation_revoked',p_id); end $$;
create or replace function public.public_invitation(p_token uuid) returns table(reference text, status text, full_name text, invitation_type text, event_name text, association text, event_date text, event_time text, venue text) language sql stable security definer set search_path='' as $$ select i.reference,i.status,case when g.id is null then concat_ws(' ',m.title,m.first_name,m.last_name) else concat_ws(' ',g.title,g.full_name) end,case when g.id is null then 'member' else 'guest' end,e.name,e.association,e.event_date,e.event_time,e.venue from public.invitations i join public.members m on m.id=i.member_id join public.events e on e.id=m.event_id left join public.guests g on g.id=i.guest_id where i.token=p_token $$;

-- Only Auth admin can set app metadata. Provisioning participates in the actual Auth INSERT
-- transaction. An exception rolls back the Auth row, profile, member, invitation and audit.
create function public.provision_portal_account() returns trigger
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
  portal_role := payload->>'role';
  account_name := trim(payload->>'name');
  if account_name is null or length(account_name) not between 2 and 150 or new.email is null then
    raise exception 'Invalid account details';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(42600, 1);
  if payload->>'bootstrap' = 'true' then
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
  update auth.users set raw_app_meta_data=raw_app_meta_data-'iwude_provision' where id=new.id;
  return new;
end $$;
revoke all on function public.provision_portal_account() from public, anon, authenticated;
create trigger iwude_provision_portal after insert on auth.users for each row execute function public.provision_portal_account();

create function public.edit_member(p_id uuid,p_reference text,p_title text,p_first text,p_last text,p_phone text,p_email text)
returns void language plpgsql security definer set search_path='' as $$
begin
  perform public.require_role(array['administrator']);
  if coalesce(length(trim(p_reference)),0) not between 1 and 24 or coalesce(length(trim(p_first)),0) not between 2 and 60
    or coalesce(length(trim(p_last)),0) not between 2 and 60 or coalesce(length(trim(p_phone)),0) not between 7 and 24
    or length(p_title)>40 or length(p_email)>254 then raise exception 'Invalid member details'; end if;
  update public.members set reference=upper(trim(p_reference)),title=p_title,first_name=trim(p_first),
    last_name=trim(p_last),phone=trim(p_phone),email=nullif(p_email,'') where id=p_id;
  if not found then raise exception 'Member not found'; end if;
  update public.profiles set name=concat_ws(' ',trim(p_first),trim(p_last)) where member_id=p_id;
  insert into public.audit_logs(actor_id,action,target_id) values(auth.uid(),'member_updated',p_id);
end $$;

create function public.manage_account(p_id uuid,p_member boolean,p_active boolean,p_role text)
returns void language plpgsql security definer set search_path='' as $$
declare target public.profiles;
begin
  perform pg_catalog.pg_advisory_xact_lock(42600, 1);
  perform public.require_role(array['administrator']);
  select * into target from public.profiles
    where (p_member and member_id=p_id) or (not p_member and id=p_id and member_id is null) for update;
  if not found then raise exception 'Account not found'; end if;
  if (p_role is null)=(p_active is null) then raise exception 'Choose one account change'; end if;
  if p_role is not null and (p_member or p_role not in ('administrator','registration_officer','verification_officer')) then
    raise exception 'Invalid role'; end if;
  if target.id=auth.uid() and (p_active=false or p_role<>'administrator') then
    raise exception 'You cannot disable or demote your own account'; end if;
  update public.profiles set active=coalesce(p_active,active),role=coalesce(p_role,role) where id=target.id;
  if p_member and p_active is not null then update public.members set active=p_active where id=p_id; end if;
  insert into public.audit_logs(actor_id,action,target_id) values(auth.uid(),
    case when p_role is not null then 'staff_role_updated' when p_active then 'account_enabled' else 'account_disabled' end,p_id);
end $$;

create function public.account_recovery_email(p_id uuid,p_member boolean) returns text
language plpgsql security definer set search_path='' as $$
declare target_email text;
begin
  perform public.require_role(array['administrator']);
  select u.email into target_email from public.profiles p join auth.users u on u.id=p.id
    where p.active and ((p_member and p.member_id=p_id) or (not p_member and p.id=p_id and p.member_id is null));
  return target_email;
end $$;

create function public.audit_account_recovery(p_id uuid,p_member boolean) returns void
language plpgsql security definer set search_path='' as $$
begin
  perform public.require_role(array['administrator']);
  if public.account_recovery_email(p_id,p_member) is not null then
    insert into public.audit_logs(actor_id,action,target_id) values(auth.uid(),'account_recovery_requested',p_id);
  end if;
end $$;

create function public.update_event(p_id uuid,p_name text,p_association text,p_date text,p_time text,p_venue text,p_default integer,p_limit integer)
returns void language plpgsql security definer set search_path='' as $$
begin
  perform public.require_role(array['administrator']);
  if coalesce(length(trim(p_name)),0) not between 1 and 120 or coalesce(length(trim(p_association)),0) not between 1 and 160
    or length(p_date)>120 or length(p_time)>120 or length(p_venue)>160 or p_default<0 or p_limit<p_default then raise exception 'Invalid event settings'; end if;
  update public.events set name=p_name,association=p_association,event_date=p_date,event_time=p_time,venue=p_venue,default_allocation=p_default,allocation_limit=p_limit where id=p_id;
  if not found then raise exception 'Event not found'; end if;
  insert into public.audit_logs(actor_id,action,target_id) values(auth.uid(),'event_updated',p_id);
end $$;

create function public.member_slot_counts() returns table(member_id uuid, consumed bigint)
language plpgsql stable security definer set search_path='' as $$
begin
  perform public.require_role(array['administrator','registration_officer','association_member']);
  return query select i.member_id,count(*) from public.invitations i
    where i.guest_id is not null and i.status<>'revoked'
      and (public.actor_role()<>'association_member' or i.member_id=public.actor_member())
    group by i.member_id;
end $$;

create or replace function public.adjust_allocation(p_member uuid,p_amount integer,p_reason text) returns void language plpgsql security definer set search_path='' as $$ declare m public.members; n bigint; lim integer; begin
perform public.require_role(array['administrator']); select * into m from public.members where id=p_member for update; if not found then raise exception 'Member not found'; end if;
if p_amount is null or p_amount=0 or coalesce(length(trim(p_reason)),0) not between 1 and 500 then raise exception 'Adjustment and reason required'; end if;
select allocation_limit into lim from public.events where id=m.event_id for share;
n:=m.allocation::bigint+p_amount;
if n>lim then raise exception 'Allocation exceeds the event limit'; end if; if n<0 or n<(select count(*) from public.invitations where member_id=p_member and guest_id is not null and status<>'revoked') then raise exception 'Allocation below used slots'; end if;
update public.members set allocation=n where id=p_member; insert into public.allocation_adjustments(member_id,previous_allocation,new_allocation,reason,actor_id) values(p_member,m.allocation,n,p_reason,auth.uid()); insert into public.audit_logs(actor_id,action,target_id) values(auth.uid(),'allocation_adjusted',p_member); end $$;

create function public.public_event() returns table(name text, association text, event_date text, event_time text, venue text)
language sql stable security definer set search_path='' as $$
  select e.name,e.association,e.event_date,e.event_time,e.venue from public.events e order by e.id limit 1
$$;
revoke all on function public.public_event() from public, anon, authenticated;
grant execute on function public.public_event() to anon, authenticated;

create function public.recent_admissions() returns table(reference text, full_name text, checked_in_at timestamptz, verifier text)
language plpgsql stable security definer set search_path='' as $$
begin
  perform public.require_role(array['administrator','verification_officer']);
  return query select i.reference,
    trim(case when g.id is null then concat_ws(' ',m.title,m.first_name,m.last_name) else concat_ws(' ',g.title,g.full_name) end),
    c.checked_in_at,p.name from public.check_ins c join public.invitations i on i.id=c.invitation_id
    join public.members m on m.id=i.member_id left join public.guests g on g.id=i.guest_id
    join public.profiles p on p.id=c.verified_by
    where c.reversed_at is null and (c.verified_by=auth.uid() or public.actor_role()='administrator')
    order by c.checked_in_at desc,c.id limit 8;
end $$;

create function public.provisioning_available() returns boolean
language sql stable security definer set search_path='' as $$
  select exists(
    select 1 from pg_catalog.pg_trigger
      where tgrelid='auth.users'::regclass and tgname='iwude_provision_portal' and tgenabled in ('O','A')
  ) and coalesce(public.actor_role() in ('administrator','registration_officer'),false)
$$;

do $$ declare f regprocedure; begin
  for f in select oid::regprocedure from pg_catalog.pg_proc where pronamespace='public'::regnamespace and proname in
    ('edit_member','manage_account','account_recovery_email','audit_account_recovery','update_event','member_slot_counts','recent_admissions','provisioning_available')
  loop
    execute format('revoke all on function %s from public, anon, authenticated',f);
    execute format('grant execute on function %s to authenticated',f);
  end loop;
end $$;
commit;
