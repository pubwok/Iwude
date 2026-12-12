-- Use only on a disposable database with an administrator and a provisioned
-- member with at least one guest admission. Pass their UUIDs via psql -v.
\set ON_ERROR_STOP on
begin;
select set_config('request.jwt.claims',json_build_object('sub',:'administrator_id','role','authenticated')::text,true);
select set_config('iwude.test_member_id',:'member_id',true);

create function pg_temp.reject_test_auth_deletion() returns trigger
language plpgsql as $$
begin
  if exists (select 1 from public.profiles where id=old.id and member_id=current_setting('iwude.test_member_id')::uuid) then
    raise exception 'Injected Auth deletion failure';
  end if;
  return old;
end $$;
create trigger iwude_test_reject_auth_delete before delete on auth.users
for each row execute function pg_temp.reject_test_auth_deletion();

do $$
declare
  fixture_member_id uuid := current_setting('iwude.test_member_id')::uuid;
  account_id uuid;
  admitted_id uuid;
begin
  select p.id into strict account_id from public.profiles p where p.member_id=fixture_member_id;
  select c.id into admitted_id from public.check_ins c join public.invitations i on i.id=c.invitation_id
    where i.member_id=fixture_member_id and i.guest_id is not null limit 1;
  if admitted_id is null then raise exception 'This fixture needs a guest admission'; end if;

  begin
    perform public.delete_member(fixture_member_id);
    raise exception 'Expected Auth deletion to fail';
  exception when raise_exception then
    if sqlerrm <> 'Injected Auth deletion failure' then raise; end if;
  end;

  if not exists(select 1 from public.members where id=fixture_member_id)
    or not exists(select 1 from auth.users where id=account_id)
    or not exists(select 1 from public.check_ins c join public.invitations i on i.id=c.invitation_id
      join public.guests g on g.id=i.guest_id where c.id=admitted_id)
    or exists(select 1 from public.archived_check_ins where id=admitted_id)
    or exists(select 1 from public.audit_logs where target_id=fixture_member_id and action='member_deleted') then
    raise exception 'A partial deletion escaped rollback';
  end if;
end $$;
rollback;
