-- R1: search suggestions while typing. search_players from one character
-- (start of the username or of any word of the name), friends first, a
-- limit and is_friend; search_teams with my teams and followed teams first.
begin;

create function tests.ss_user(p_dob date, p_full_name text, p_username text)
returns uuid
language sql
as $$
  select tests.create_user('ss-' || gen_random_uuid() || '@futty.test', jsonb_build_object(
    'date_of_birth', p_dob, 'full_name', p_full_name, 'username', p_username));
$$;

create function tests.ss_adult(p_full_name text, p_username text)
returns uuid
language sql
as $$
  select tests.ss_user((tests.cyprus_today() - interval '30 years')::date, p_full_name, p_username);
$$;

-- Players p_as finds for p_query, in order: [{id, name, username, is_friend}].
create function tests.ss_players(p_as uuid, p_query text, p_limit integer default 20)
returns jsonb
language plpgsql
as $$
declare
  v jsonb;
begin
  perform tests.act_as(p_as);
  select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.full_name, 'username', s.username,
                                               'is_friend', s.is_friend) order by s.ord), '[]') into v
  from (select r.*, row_number() over () as ord from public.search_players(p_query, p_limit) r) s;
  perform tests.act_as_postgres();
  return v;
end;
$$;

-- Teams p_as finds for p_query, in order: [{id, name, is_member, is_followed}].
create function tests.ss_teams(p_as uuid, p_query text, p_limit integer default 20)
returns jsonb
language plpgsql
as $$
declare
  v jsonb;
begin
  perform tests.act_as(p_as);
  select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'city', s.city, 'kit_colour', s.kit_colour,
                                               'is_member', s.is_member, 'is_followed', s.is_followed) order by s.ord), '[]') into v
  from (select r.*, row_number() over () as ord from public.search_teams(p_query, p_limit) r) s;
  perform tests.act_as_postgres();
  return v;
end;
$$;

create function tests.ss_ids(p jsonb)
returns uuid[]
language sql
as $$
  select coalesce(array_agg((e ->> 'id')::uuid order by o), '{}') from jsonb_array_elements(p) with ordinality as t(e, o);
$$;

-- Players ------------------------------------------------------------------

do $$
declare
  me uuid := tests.ss_adult('Panos Georgiou', 'panos');
  stavros uuid := tests.ss_adult('Stavros Charalambous', 'stavros');
  savvas uuid := tests.ss_adult('Savvas Andreou', 'andreou7');
  kostas uuid := tests.ss_adult('Kostas Pitsillides', 'kostas');    -- "s" only inside words: not a match
  andreas uuid := tests.ss_adult('Andreas Solomou', 'andreas');     -- second word starts with s
  zeno uuid := tests.ss_adult('Sotos Blocked', 'sotos_b');          -- I blocked him
  zack uuid := tests.ss_adult('Simos Blocker', 'simos_b');          -- he blocked me
  gone uuid := tests.ss_adult('Sakis Deleted', 'sakis_d');          -- deleted account
  minor uuid := tests.ss_user((tests.cyprus_today() - interval '15 years')::date, 'Maria Sofroniou', 'smaria');
  minor2 uuid := tests.ss_user((tests.cyprus_today() - interval '16 years')::date, 'Nikos Pappas', 'snikos');
  v jsonb;
  v_ids uuid[];
  v_error text;
begin
  insert into public.blocked_users (blocker_id, blocked_id) values (me, zeno);
  insert into public.blocked_users (blocker_id, blocked_id) values (zack, me);
  update auth.users set deleted_at = now() where id = gone;

  -- "s" finds Stavros (username and name start), Savvas (name start) and
  -- Andreas Solomou (a later word), never Kostas Pitsillides (no word starts with s).
  v := tests.ss_players(me, 's');
  v_ids := tests.ss_ids(v);
  assert stavros = any (v_ids), 's finds stavros: ' || v::text;
  assert savvas = any (v_ids), 's finds Savvas by his name';
  assert andreas = any (v_ids), 's finds a later word of the name';
  assert not kostas = any (v_ids), 'no word of Kostas Pitsillides starts with s';
  assert not me = any (v_ids), 'never myself';

  -- Matches at the start come before a later word.
  assert array_position(v_ids, andreas) > array_position(v_ids, stavros), 'start of the name first';
  assert array_position(v_ids, andreas) > array_position(v_ids, savvas), 'start of the name first (Savvas)';

  -- Blocked either way, deleted accounts and minors (for an adult) are hidden.
  assert not zeno = any (v_ids), 'a player I blocked: hidden';
  assert not zack = any (v_ids), 'a player who blocked me: hidden';
  assert not gone = any (v_ids), 'a deleted account: hidden';
  assert not minor = any (v_ids), 'an adult never finds a minor';
  assert jsonb_array_length(tests.ss_players(savvas, 'sotos')) = 1, 'someone else still finds Sotos';

  -- One character is case-insensitive and a wildcard is literal.
  assert stavros = any (tests.ss_ids(tests.ss_players(me, 'S'))), 'S finds stavros';
  assert tests.ss_players(me, '%') = '[]', 'a % query matches nothing';
  assert tests.ss_players(me, '_') = '[]', 'a _ query matches nothing';
  assert tests.ss_players(me, '  ') = '[]', 'blank: nothing';
  assert tests.ss_players(me, null) = '[]', 'null: nothing';

  -- Two or more characters behave as before: anywhere in the name.
  assert kostas = any (tests.ss_ids(tests.ss_players(me, 'itsil'))), '2+ characters match inside a word';

  -- Friends first, with is_friend.
  insert into public.friendships (requester_id, addressee_id, status, accepted_at) values (me, andreas, 'accepted', now());
  v := tests.ss_players(me, 's');
  assert (v -> 0 ->> 'id')::uuid = andreas, 'a friend comes first: ' || v::text;
  assert (v -> 0 ->> 'is_friend')::boolean, 'is_friend for a friend';
  assert not (v -> 1 ->> 'is_friend')::boolean, 'is_friend false for the rest';

  -- The limit: as asked, never more than 20.
  assert jsonb_array_length(tests.ss_players(me, 's', 2)) = 2, 'p_limit 2';
  for i in 1..25 loop
    perform tests.ss_adult('Spyros Number' || i, 'spyros' || i);
  end loop;
  assert jsonb_array_length(tests.ss_players(me, 's')) = 20, 'default 20';
  assert jsonb_array_length(tests.ss_players(me, 's', 50)) = 20, 'at most 20';
  assert jsonb_array_length(tests.ss_players(me, 's', 0)) = 1, 'at least 1';

  -- A minor: sees minors by first name only; a hidden username never matches
  -- or comes back.
  v := tests.ss_players(minor, 'n');
  assert jsonb_array_length(v) = 1, 'minor finds Nikos by first name: ' || v::text;
  assert v -> 0 ->> 'name' = 'Nikos', 'first name only';
  assert v -> 0 ->> 'username' is null, 'a minor''s username never returned';
  assert tests.ss_players(minor, 'p') = '[]', 'a minor''s hidden surname never matches';
  assert tests.ss_players(minor, 's') = '[]', 'a minor''s hidden username never matches (snikos)';
  assert tests.ss_players(minor, 'snik') = '[]', 'nor with more characters';

  -- Signed out: refused.
  perform tests.act_as_anon();
  v_error := tests.error_of('select * from public.search_players(''s'')');
  perform tests.act_as_postgres();
  assert v_error is not null, 'anon: refused';
  assert not has_function_privilege('anon', 'public.search_players(text,integer)', 'execute'), 'no anon grant';
  assert has_function_privilege('authenticated', 'public.search_players(text,integer)', 'execute'), 'authenticated';
  assert to_regprocedure('public.search_players(text)') is null, 'the one-argument version is gone';
end;
$$;

-- Teams --------------------------------------------------------------------

do $$
declare
  me uuid := tests.ss_adult('Team Searcher', 'tsearch');
  strovolos uuid := tests.create_team('Strovolos United');
  latsia uuid := tests.create_team('Latsia FC');
  aek uuid := tests.create_team('AEK Stars');          -- second word starts with s
  mine uuid := tests.create_team('Zeta Squad');         -- mine: second word starts with s
  followed uuid := tests.create_team('Yellow Saints');  -- followed
  gone uuid := tests.create_team('Sporting Deleted');   -- deleted
  v jsonb;
  v_ids uuid[];
  v_error text;
begin
  update public.teams set city = 'Nicosia', kit_colour = 'kitGreen' where id = strovolos;
  update public.teams set deleted_at = now() where id = gone;
  perform tests.join_team(mine, me);
  perform tests.follow_team(me, followed);

  v := tests.ss_teams(me, 's');
  v_ids := tests.ss_ids(v);
  assert strovolos = any (v_ids), 's finds Strovolos United: ' || v::text;
  assert aek = any (v_ids), 's finds a later word';
  assert not latsia = any (v_ids), 'no word of Latsia FC starts with s';
  assert not gone = any (v_ids), 'a deleted team: hidden';

  -- My teams, then followed teams, then by name.
  assert v_ids[1] = mine, 'my team first';
  assert v_ids[2] = followed, 'then a followed team';
  assert array_position(v_ids, aek) between 3 and array_position(v_ids, strovolos) - 1, 'then by name';
  assert (v -> 0 ->> 'is_member')::boolean and not (v -> 0 ->> 'is_followed')::boolean, 'is_member';
  assert (v -> 1 ->> 'is_followed')::boolean and not (v -> 1 ->> 'is_member')::boolean, 'is_followed';

  -- What the badge needs.
  assert (select e ->> 'city' from jsonb_array_elements(v) e where (e ->> 'id')::uuid = strovolos) = 'Nicosia', 'city';
  assert (select e ->> 'kit_colour' from jsonb_array_elements(v) e where (e ->> 'id')::uuid = strovolos) = 'kitGreen', 'kit colour';

  -- Two or more characters match anywhere; wildcards are literal.
  assert latsia = any (tests.ss_ids(tests.ss_teams(me, 'tsia'))), '2+ characters match anywhere';
  assert tests.ss_teams(me, '%') = '[]', 'a % query matches nothing';
  assert tests.ss_teams(me, '  ') = '[]', 'blank: nothing';

  -- The limit.
  assert jsonb_array_length(tests.ss_teams(me, 's', 2)) = 2, 'p_limit 2';
  for i in 1..25 loop
    perform tests.create_team('Sigma ' || i);
  end loop;
  assert jsonb_array_length(tests.ss_teams(me, 's')) = 20, 'default 20';
  assert jsonb_array_length(tests.ss_teams(me, 's', 50)) = 20, 'at most 20';

  -- Signed out: refused.
  perform tests.act_as_anon();
  v_error := tests.error_of('select * from public.search_teams(''s'')');
  perform tests.act_as_postgres();
  assert v_error is not null, 'anon: refused';
  assert not has_function_privilege('anon', 'public.search_teams(text,integer)', 'execute'), 'no anon grant';
  assert has_function_privilege('authenticated', 'public.search_teams(text,integer)', 'execute'), 'authenticated';
end;
$$;

rollback;
