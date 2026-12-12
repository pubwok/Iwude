begin;

-- Check only new/changed titles. Existing rows and historical snapshots stay intact.
create function public.validate_personal_title() returns trigger
language plpgsql set search_path='' as $$
begin
  if tg_op='UPDATE' and new.title is not distinct from old.title then return new; end if;
  new.title := normalize(trim(new.title), NFC);
  if length(new.title)>40 or (new.title<>'' and (
    new.title !~ '[[:alpha:]]' or
    new.title ~ '[^[:alnum:]̀-ͯ .,''’()&/‐‑–-]'
  )) then
    raise exception 'Invalid personal title' using errcode='23514';
  end if;
  return new;
end $$;
revoke all on function public.validate_personal_title() from public,anon,authenticated;
create trigger validate_member_title before insert or update of title on public.members
for each row execute function public.validate_personal_title();
create trigger validate_guest_title before insert or update of title on public.guests
for each row execute function public.validate_personal_title();

-- Mirror titledName for cards, verification, admissions and future archive entries.
create function public.titled_name(prefix text, person text) returns text
language plpgsql immutable set search_path='' as $$
declare
  words text[] := regexp_split_to_array(trim(person),'[[:space:]]+');
  n integer := cardinality(regexp_split_to_array(trim(prefix),'[[:space:]]+'));
  key text := lower(translate(trim(prefix),'.()',''));
begin
  if coalesce(trim(prefix),'')='' then return trim(person); end if;
  while cardinality(words)>=n and lower(translate(array_to_string(words[1:n],' '),'.()',''))=key loop
    words := words[n+1:];
  end loop;
  return trim(trim(prefix)||' '||coalesce(array_to_string(words,' '),''));
end $$;
revoke all on function public.titled_name(text,text) from public,anon,authenticated;

-- Replace only the name expressions on the known RPCs. Preserve their exact
-- permission checks, return types, grants, rate limits and audit behavior.
do $$
declare
  fn regprocedure;
  original text;
  updated text;
begin
  foreach fn in array array[
    'public.public_invitation(uuid)'::regprocedure,
    'public.verify_invitation(text)'::regprocedure,
    'public.recent_admissions()'::regprocedure,
    'public.delete_member(uuid)'::regprocedure,
    'public.member_credential_target(uuid)'::regprocedure,
    'public.member_access_receipt(uuid)'::regprocedure,
    'public.member_access_card(uuid,uuid,uuid)'::regprocedure
  ] loop
    original := pg_get_functiondef(fn);
    updated := replace(original, $old$concat_ws(' ',m.title,m.first_name,m.last_name)$old$,
      $new$public.titled_name(m.title,concat_ws(' ',m.first_name,m.last_name))$new$);
    updated := replace(updated, $old$concat_ws(' ',target.title,target.first_name,target.last_name)$old$,
      $new$public.titled_name(target.title,concat_ws(' ',target.first_name,target.last_name))$new$);
    updated := replace(updated, $old$concat_ws(' ',g.title,g.full_name)$old$,
      $new$public.titled_name(g.title,g.full_name)$new$);
    if updated=original then raise exception 'Unexpected name expression in %',fn; end if;
    execute updated;
  end loop;
end $$;

commit;
