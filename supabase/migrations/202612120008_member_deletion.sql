begin;

-- Keep actor IDs and a display label even when the actor's profile is removed.
alter table public.audit_logs drop constraint audit_logs_actor_id_fkey,
  add column actor_name_snapshot text,
  add column target_member_reference text;
create index audit_logs_actor_idx on public.audit_logs(actor_id);
create unique index audit_member_deleted_once on public.audit_logs(target_id) where action='member_deleted';

alter table public.allocation_adjustments alter column member_id drop not null,
  add column deleted_member_reference text;

create table public.archived_check_ins (
  id uuid primary key,
  event_id uuid not null references public.events(id),
  invitation_id uuid not null,
  invitation_reference text not null,
  invitation_type text not null check (invitation_type in ('member','guest')),
  invitee_name text not null,
  member_reference text not null,
  verified_by uuid not null,
  checked_in_at timestamptz not null,
  reversed_at timestamptz,
  reversed_by uuid
);
create index archived_check_ins_event_date on public.archived_check_ins(event_id,checked_in_at,id);
alter table public.archived_check_ins enable row level security;
revoke all on public.archived_check_ins from public,anon,authenticated;
grant select on public.archived_check_ins to authenticated;
create policy archived_check_ins_admin_read on public.archived_check_ins for select to authenticated
  using (public.actor_role()='administrator');

create or replace function public.reverse_check_in(p_id uuid) returns void
language plpgsql security definer set search_path='' as $$
declare invitation uuid;
begin
  perform public.require_role(array['administrator']);
  select invitation_id into invitation from public.check_ins where id=p_id;
  if not found then raise exception 'Check-in not found'; end if;
  perform 1 from public.invitations where id=invitation for update;
  if not found then raise exception 'Check-in not found'; end if;
  update public.check_ins set reversed_at=now(),reversed_by=auth.uid()
    where id=p_id and reversed_at is null;
  if not found then raise exception 'Already reversed'; end if;
  update public.invitations set status='active' where id=invitation and status='used';
  insert into public.audit_logs(actor_id,action,target_id) values(auth.uid(),'check_in_reversed',p_id);
end $$;

create function public.delete_member(p_member uuid) returns void
language plpgsql security definer set search_path='' as $$
declare
  target public.members;
  account_id uuid;
  account_name text;
  storage_owned boolean;
begin
  perform public.require_role(array['administrator']);

  -- Auth password updates lock auth.users before acquiring this advisory lock.
  select id into account_id from public.profiles where member_id=p_member;
  if account_id is not null then
    perform 1 from auth.users where id=account_id for update;
  end if;
  perform pg_catalog.pg_advisory_xact_lock(42600,1);
  perform public.require_role(array['administrator']);

  select * into target from public.members where id=p_member for update;
  if not found then
    -- Repeating a committed deletion after a lost response is safe.
    if exists (select 1 from public.audit_logs where action='member_deleted' and target_id=p_member) then return; end if;
    raise exception 'Member not found';
  end if;
  if account_id is distinct from (select id from public.profiles where member_id=p_member) then
    raise exception 'Member access changed. Please retry.' using errcode='40001';
  end if;

  if account_id is not null and pg_catalog.to_regclass('storage.objects') is not null then
    execute 'select exists (select 1 from storage.objects o where to_jsonb(o)->>''owner_id''=$1 or to_jsonb(o)->>''owner''=$1)'
      into storage_owned using account_id::text;
    if storage_owned then
      raise exception 'This member owns stored files. Transfer their ownership before deleting the member.';
    end if;
  end if;

  -- Guest issuance locks the member. Admission and reversal lock invitations.
  -- Wait for both before taking the attendance snapshot.
  perform 1 from public.invitations where member_id=p_member order by id for update;

  insert into public.archived_check_ins(id,event_id,invitation_id,invitation_reference,invitation_type,
    invitee_name,member_reference,verified_by,checked_in_at,reversed_at,reversed_by)
  select c.id,target.event_id,i.id,i.reference,case when i.guest_id is null then 'member' else 'guest' end,
    case when i.guest_id is null then trim(concat_ws(' ',target.title,target.first_name,target.last_name))
      else trim(concat_ws(' ',g.title,g.full_name)) end,
    target.reference,c.verified_by,c.checked_in_at,c.reversed_at,c.reversed_by
  from public.check_ins c join public.invitations i on i.id=c.invitation_id
  left join public.guests g on g.id=i.guest_id
  where i.member_id=p_member;

  delete from public.check_ins c using public.invitations i
    where c.invitation_id=i.id and i.member_id=p_member;
  delete from public.invitations where member_id=p_member;
  delete from public.guests where member_id=p_member;
  update public.allocation_adjustments set member_id=null,deleted_member_reference=target.reference
    where member_id=p_member;

  if account_id is not null then
    select name into account_name from public.profiles where id=account_id;
    update public.audit_logs set actor_name_snapshot=account_name
      where actor_id=account_id and actor_name_snapshot is null;
    -- Supabase removes the account's sessions and linked Auth data via its FKs.
    -- The app profile FK also cascades to pending credentials and rate counters.
    delete from auth.users where id=account_id;
    if not found then raise exception 'The member Auth account could not be removed.'; end if;
  end if;
  delete from public.members where id=p_member;
  insert into public.audit_logs(actor_id,actor_name_snapshot,action,target_id,target_member_reference)
    select p.id,p.name,'member_deleted',target.id,target.reference from public.profiles p where p.id=auth.uid();
end $$;

revoke all on function public.delete_member(uuid) from public,anon,authenticated,service_role;
grant execute on function public.delete_member(uuid) to authenticated;
notify pgrst, 'reload schema';
commit;
