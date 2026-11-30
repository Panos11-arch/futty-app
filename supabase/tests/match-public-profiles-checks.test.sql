-- get_public_profiles follow-up (match_public_profiles_checks, decided by
-- Panos on 30 November):
--   assert_age_ok first (needs_dob, too_young);
--   a deleted account reads as "Former player" (the messages wording), with no
--   username, avatar or XP;
--   across a block either way: the name and avatar only, no username or XP;
--   unchanged: any ids are accepted, a minor's name is the first name only (A5);
--   no caller: no rows (as get_public_profile, S22); anon can't call it.
begin;

create temporary table gpp (k text primary key, v uuid) on commit drop;
grant all on gpp to authenticated, anon, service_role;

-- A player born on p_dob (null: none yet), with a kit avatar and some XP.
create function tests.gpp_user(p_key text, p_dob date)
returns uuid
language plpgsql
as $$
declare
  v uuid := tests.create_user(p_key || '@gpp.test', jsonb_build_object(
    'full_name', initcap(p_key) || ' Surname', 'username', 'gpp_' || p_key, 'date_of_birth', '1990-01-01'));
begin
  update public.profiles
  set date_of_birth = p_dob, xp = 120, avatar_style = 'kit', avatar_kit_colour = 'kitGreen', avatar_number = 7
  where id = v;
  insert into gpp values (p_key, v);
  return v;
end;
$$;

-- The row get_public_profiles(array[p_target]) gives p_viewer, as jsonb (null: none).
create function tests.gpp_row(p_viewer uuid, p_target uuid)
returns jsonb
language plpgsql
as $$
declare
  v jsonb;
begin
  perform tests.act_as(p_viewer);
  select to_jsonb(p) into v from public.get_public_profiles(array[p_target]) p;
  perform tests.act_as_postgres();
  return v;
end;
$$;

do $$
declare
  v_today date := tests.cyprus_today();
  adult uuid := tests.gpp_user('adult', '1990-01-01');
  adult2 uuid := tests.gpp_user('adult2', '1991-02-02');
  minor uuid := tests.gpp_user('minor', (v_today - interval '15 years')::date);
  minor2 uuid := tests.gpp_user('minor2', (v_today - interval '16 years')::date);
  blocker uuid := tests.gpp_user('blocker', '1992-03-03');
  gone uuid := tests.gpp_user('gone', '1993-04-04');
  no_dob uuid := tests.gpp_user('nodob', null);
  young uuid := tests.gpp_user('young', (v_today - interval '14 years')::date + 1);
  v jsonb;
  v_rows jsonb;
  v_count integer;
  v_error text;
begin
  insert into public.blocked_users (blocker_id, blocked_id) values (blocker, adult);
  update auth.users set deleted_at = now() where id = gone;

  -- Allowed: everything, as before.
  v := tests.gpp_row(adult, adult2);
  assert v->>'id' = adult2::text and v->>'full_name' = 'Adult2 Surname' and v->>'username' = 'gpp_adult2'
     and (v->>'xp')::int = 120 and v->>'avatar_style' = 'kit' and v->>'avatar_kit_colour' = 'kitGreen'
     and (v->>'avatar_number')::int = 7, format('adult reads an adult: %s', v);
  v := tests.gpp_row(adult, adult);
  assert v->>'username' = 'gpp_adult' and (v->>'xp')::int = 120, format('self: %s', v);
  v := tests.gpp_row(blocker, blocker);
  assert v->>'username' = 'gpp_blocker' and (v->>'xp')::int = 120, format('a blocker reads themselves: %s', v);
  v := tests.gpp_row(minor, adult);
  assert v->>'full_name' = 'Adult Surname' and v->>'username' = 'gpp_adult' and (v->>'xp')::int = 120,
    format('a minor reads an adult: %s', v);
  v := tests.gpp_row(minor, minor);
  assert v->>'full_name' = 'Minor Surname' and v->>'username' = 'gpp_minor', format('a minor reads themselves: %s', v);
  -- Unchanged (A5): another minor's first name only, as today.
  v := tests.gpp_row(minor, minor2);
  assert v->>'full_name' = 'Minor2' and v->'username' = 'null'::jsonb and (v->>'xp')::int = 120
     and v->>'avatar_kit_colour' = 'kitGreen', format('a minor reads a minor: %s', v);
  -- Unchanged: an adult still gets a minor's row, first name only.
  v := tests.gpp_row(adult, minor);
  assert v->>'full_name' = 'Minor' and v->'username' = 'null'::jsonb and v->>'avatar_kit_colour' = 'kitGreen',
    format('an adult reads a minor: %s', v);

  -- The columns and their order are unchanged.
  assert (select array_agg(p.parameter_name::text order by p.ordinal_position)
          from information_schema.routines r
          join information_schema.parameters p on p.specific_name = r.specific_name
          where r.routine_schema = 'public' and r.routine_name = 'get_public_profiles' and p.parameter_mode = 'OUT')
       = array['id', 'username', 'full_name', 'xp', 'avatar_style', 'avatar_kit_colour', 'avatar_number',
               'avatar_illustration', 'avatar_player'], 'the columns and their order';

  -- A deleted account: Former player, nothing else.
  v := tests.gpp_row(adult, gone);
  assert v->>'id' = gone::text and v->>'full_name' = 'Former player' and v->'username' = 'null'::jsonb
     and v->'xp' = 'null'::jsonb and v->'avatar_style' = 'null'::jsonb and v->'avatar_kit_colour' = 'null'::jsonb
     and v->'avatar_number' = 'null'::jsonb and v->'avatar_illustration' = 'null'::jsonb
     and v->'avatar_player' = 'null'::jsonb, format('deleted: %s', v);
  v := tests.gpp_row(minor, gone);
  assert v->>'full_name' = 'Former player' and v->'username' = 'null'::jsonb and v->'xp' = 'null'::jsonb
     and v->'avatar_style' = 'null'::jsonb, format('deleted, as a minor: %s', v);
  -- The same wording as messages.
  assert public.message_display_name(gone) = 'Former player', 'the messages wording';

  -- Across a block, each way: the name and avatar only.
  v := tests.gpp_row(adult, blocker);
  assert v->>'full_name' = 'Blocker Surname' and v->>'avatar_kit_colour' = 'kitGreen' and (v->>'avatar_number')::int = 7
     and v->'username' = 'null'::jsonb and v->'xp' = 'null'::jsonb, format('the blocked player reads the blocker: %s', v);
  v := tests.gpp_row(blocker, adult);
  assert v->>'full_name' = 'Adult Surname' and v->>'avatar_style' = 'kit'
     and v->'username' = 'null'::jsonb and v->'xp' = 'null'::jsonb, format('the blocker reads the blocked player: %s', v);

  -- A mixed list: each row with its own rule; an unknown id gives no row.
  perform tests.act_as(adult);
  select jsonb_object_agg(p.id, to_jsonb(p)), count(*) into v_rows, v_count
  from public.get_public_profiles(array[adult, adult2, minor, gone, blocker, gen_random_uuid()]) p;
  perform tests.act_as_postgres();
  assert v_count = 5, format('one row per known id: %s', v_count);
  assert v_rows->adult::text->>'username' = 'gpp_adult', format('mixed: self %s', v_rows->adult::text);
  assert v_rows->adult2::text->>'username' = 'gpp_adult2' and (v_rows->adult2::text->>'xp')::int = 120,
    format('mixed: adult %s', v_rows->adult2::text);
  assert v_rows->minor::text->>'full_name' = 'Minor' and v_rows->minor::text->'username' = 'null'::jsonb,
    format('mixed: minor %s', v_rows->minor::text);
  assert v_rows->gone::text->>'full_name' = 'Former player' and v_rows->gone::text->'avatar_style' = 'null'::jsonb,
    format('mixed: deleted %s', v_rows->gone::text);
  assert v_rows->blocker::text->>'full_name' = 'Blocker Surname' and v_rows->blocker::text->'xp' = 'null'::jsonb
     and v_rows->blocker::text->'username' = 'null'::jsonb and v_rows->blocker::text->>'avatar_style' = 'kit',
    format('mixed: blocked %s', v_rows->blocker::text);

  -- Signed out: no rows with no caller (as get_public_profile); anon can't call it.
  perform tests.set_claims('authenticated', null);
  assert (select count(*) from public.get_public_profiles(array[adult, adult2])) = 0, 'no caller';
  perform tests.act_as_postgres();
  perform tests.act_as_anon();
  v_error := tests.error_of(format('select * from public.get_public_profiles(array[%L]::uuid[])', adult2));
  perform tests.act_as_postgres();
  assert v_error like '%permission denied%', format('anon: %s', v_error);

  -- assert_age_ok first.
  v_error := tests.error_as(no_dob, format('select * from public.get_public_profiles(array[%L]::uuid[])', adult2));
  assert v_error = 'needs_dob', format('no date of birth: %s', v_error);
  v_error := tests.error_as(young, format('select * from public.get_public_profiles(array[%L]::uuid[])', adult2));
  assert v_error = 'too_young', format('under 14: %s', v_error);
end $$;

rollback;
