begin;

-- Reserve references transactionally, including after an invitation is deleted.
create table public.invitation_reference_reservations (
  reference text primary key check (reference ~ '^[0-9]{10}$')
);
alter table public.invitation_reference_reservations enable row level security;
revoke all on public.invitation_reference_reservations from public, anon, authenticated;

create function public.new_invitation_reference() returns text
language plpgsql security definer set search_path='' as $$
declare
  sample bigint;
  random_uuid text;
  candidate text;
begin
  for attempt in 1..100 loop
    -- The first 48 bits of a cryptographic UUID v4 are all random. Reject
    -- the remainder of the sample space to avoid modulo bias.
    random_uuid := gen_random_uuid()::text;
    sample := ('x' || left(random_uuid, 8) || substr(random_uuid, 10, 4))::bit(48)::bigint;
    if sample >= 281470000000000 then continue; end if;
    candidate := lpad((sample % 10000000000)::text, 10, '0');
    insert into public.invitation_reference_reservations values (candidate) on conflict do nothing;
    if found then return candidate; end if;
  end loop;
  raise exception 'Unable to allocate an invitation reference. Please retry.';
end $$;
revoke execute on function public.new_invitation_reference() from public, anon, authenticated;

alter table public.invitations add column legacy_reference text;
update public.invitations
  set legacy_reference = reference, reference = public.new_invitation_reference();
alter table public.invitations
  alter column reference set default public.new_invitation_reference(),
  add constraint invitation_reference_format check (reference ~ '^[0-9]{10}$');
create unique index invitations_legacy_reference_folded
  on public.invitations (upper(legacy_reference)) where legacy_reference is not null;

create table public.invitation_verification_limits (
  profile_id uuid primary key references public.profiles(id) on delete cascade,
  window_started_at timestamptz not null,
  attempts integer not null
);
alter table public.invitation_verification_limits enable row level security;
revoke all on public.invitation_verification_limits from public, anon, authenticated;

create or replace function public.verify_invitation(p_reference text)
returns table(id uuid,reference text,status text,full_name text,invitation_type text,checked_in_at timestamptz)
language plpgsql security definer set search_path='' as $$
declare
  code text := trim(p_reference);
  attempted_at timestamptz := statement_timestamp();
  attempt_count integer;
begin
  perform public.require_role(array['administrator','verification_officer']);
  if code is null or length(code) > 38 or code !~* '^([0-9]{10}|IWU26-[0-9a-f]{32}|[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12})$' then return; end if;

  insert into public.invitation_verification_limits as limits values (auth.uid(), attempted_at, 1)
  on conflict (profile_id) do update set
    attempts = case when limits.window_started_at <= attempted_at - interval '1 minute' then 1 else limits.attempts + 1 end,
    window_started_at = case when limits.window_started_at <= attempted_at - interval '1 minute' then attempted_at else limits.window_started_at end
  returning attempts into attempt_count;
  if attempt_count > 60 then
    raise exception 'Too many verification attempts. Wait a minute and try again.' using errcode='PT429';
  end if;

  return query
    select i.id, i.reference, i.status,
      case when g.id is null then concat_ws(' ',m.title,m.first_name,m.last_name) else concat_ws(' ',g.title,g.full_name) end,
      case when g.id is null then 'member' else 'guest' end, c.checked_in_at
    from public.invitations i
    join public.members m on m.id=i.member_id
    left join public.guests g on g.id=i.guest_id
    left join public.check_ins c on c.invitation_id=i.id and c.reversed_at is null
    where i.reference = code or upper(i.legacy_reference) = upper(code)
      or i.token = case when length(code) = 36 then code::uuid end;
end $$;
revoke execute on function public.verify_invitation(text) from public, anon;
grant execute on function public.verify_invitation(text) to authenticated;

commit;
