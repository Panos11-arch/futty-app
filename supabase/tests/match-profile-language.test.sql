-- N4: profiles.language and set_my_language (20261206185327_match_profile_language.sql).
-- The player's own app saves 'en' or 'el' through the function; nothing else
-- can write it, and nobody else's profile changes.
begin;

-- The caller's error from set_my_language(p), as p_user ('' for none).
create function tests.pl_error(p_user uuid, p_language text)
returns text
language plpgsql
as $$
declare
  v text;
begin
  if p_user is null then
    perform tests.act_as_anon();
  else
    perform tests.act_as(p_user);
  end if;
  v := tests.error_of(format('select public.set_my_language(%L)', p_language));
  perform tests.act_as_postgres();
  return coalesce(v, '');
end;
$$;

create function tests.pl_language(p_user uuid)
returns text
language sql
as $$ select language from public.profiles where id = p_user $$;

-- ---- Allowed: the player's own profile, English or Greek ---------------------
do $$
declare
  v_me uuid := tests.create_user('pl-me@futty.test');
  v_other uuid := tests.create_user('pl-other@futty.test');
begin
  assert tests.pl_language(v_me) is null, 'not set until the app sets it';

  assert tests.pl_error(v_me, 'el') = '', 'Greek is saved';
  assert tests.pl_language(v_me) = 'el', format('saved: %s', tests.pl_language(v_me));

  assert tests.pl_error(v_me, 'el') = '', 'saving the same language again is fine';
  assert tests.pl_language(v_me) = 'el';

  assert tests.pl_error(v_me, 'en') = '', 'English is saved';
  assert tests.pl_language(v_me) = 'en';

  assert tests.pl_language(v_other) is null, 'nobody else''s profile changes';

  -- The player can read their own back (own-row select policy).
  perform tests.act_as(v_me);
  assert (select language from public.profiles where id = v_me) = 'en', 'reads own language';
  assert not exists (select 1 from public.profiles where id = v_other), 'never another player''s row';
  perform tests.act_as_postgres();
end;
$$;

-- ---- Refused --------------------------------------------------------------------
do $$
declare
  v_me uuid := tests.create_user('pl-refused@futty.test');
  v_other uuid := tests.create_user('pl-refused-other@futty.test');
  v_error text;
  v_count int;
begin
  -- Signed out (anon has no execute right at all).
  v_error := tests.pl_error(null, 'el');
  assert v_error like '%permission denied%', format('anon: %s', v_error);

  -- Signed in with no user id in the token.
  perform tests.set_claims('authenticated', null);
  v_error := coalesce(tests.error_of('select public.set_my_language(''el'')'), '');
  perform tests.act_as_postgres();
  assert v_error = 'not_authenticated', format('no user: %s', v_error);

  -- Only en and el; nothing else, not even another spelling.
  assert tests.pl_error(v_me, 'fr') = 'invalid_language', 'fr refused';
  assert tests.pl_error(v_me, 'el-GR') = 'invalid_language', 'el-GR refused (the app sends el)';
  assert tests.pl_error(v_me, 'EL') = 'invalid_language', 'EL refused';
  assert tests.pl_error(v_me, '') = 'invalid_language', 'blank refused';
  assert tests.pl_error(v_me, null) = 'invalid_language', 'null refused';
  assert tests.pl_language(v_me) is null, 'nothing saved by a refused call';

  -- No direct write: not by the owner, and not on someone else's row.
  perform tests.act_as(v_me);
  v_error := tests.error_of(format('update public.profiles set language = %L where id = %L', 'el', v_me));
  assert v_error like '%permission denied%', format('direct update: %s', v_error);
  v_error := tests.error_of(format('update public.profiles set language = %L where id = %L', 'el', v_other));
  assert v_error like '%permission denied%', format('direct update of another: %s', v_error);
  perform tests.act_as_postgres();
  assert tests.pl_language(v_me) is null and tests.pl_language(v_other) is null, 'still unset';

  -- The table refuses any other value too, whoever writes it.
  v_error := tests.error_of(format('update public.profiles set language = %L where id = %L', 'de', v_me));
  assert v_error like '%profiles_language_check%', format('check: %s', v_error);

  -- A deleted account has nothing to set.
  update auth.users set deleted_at = now() where id = v_other;
  assert tests.pl_error(v_other, 'el') = 'not_found', 'deleted account';
  assert tests.pl_language(v_other) is null;

  -- Granted to the app and the server only.
  select count(*) into v_count
    from information_schema.routine_privileges
   where routine_schema = 'public' and routine_name = 'set_my_language'
     and grantee in ('PUBLIC', 'anon');
  assert v_count = 0, 'not granted to public or anon';
  assert has_function_privilege('authenticated', 'public.set_my_language(text)', 'execute'), 'authenticated may call it';

  -- security definer with an empty search_path.
  assert (select prosecdef and proconfig @> array['search_path=""']
            from pg_proc where oid = 'public.set_my_language(text)'::regprocedure),
    'security definer, search_path empty';
end;
$$;

rollback;
