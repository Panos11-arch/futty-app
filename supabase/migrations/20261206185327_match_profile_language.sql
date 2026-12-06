-- N4 (decision 2, 5 December): Futty follows the phone's language, English
-- or Greek, with no switch in the app. The app saves the language it uses on
-- the player's profile so the server can later send pushes and emails in it
-- (a later step; nothing reads it yet).
--
--   profiles.language  'en' or 'el'; null until the player's app first sets
--                      it, which the server will treat as English (my call).
--
-- Set only through set_my_language, by the signed-in player for their own
-- profile: authenticated gets no column INSERT or UPDATE on it (profiles uses
-- column-level grants), so a direct write is refused. Reading it follows the
-- existing own-row select policy; no function that returns other players'
-- profiles returns it.

alter table public.profiles
  add column language text
  constraint profiles_language_check check (language in ('en', 'el'));

comment on column public.profiles.language is
  'The language the player''s app uses (en or el), set by set_my_language. Null: not set yet, treat as en.';

create or replace function public.set_my_language(p_language text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;
  if p_language is null or p_language not in ('en', 'el') then
    raise exception 'invalid_language';
  end if;
  -- A deleted account (or a missing profile) has nothing to set.
  if public.profile_is_deleted(v_uid) then
    raise exception 'not_found';
  end if;
  update public.profiles
     set language = p_language
   where id = v_uid
     and language is distinct from p_language;
  if not found and not exists (select 1 from public.profiles p where p.id = v_uid) then
    raise exception 'not_found';
  end if;
end;
$$;

revoke all on function public.set_my_language(text) from public, anon;
grant execute on function public.set_my_language(text) to authenticated, service_role;
