-- R8 core (20261207102633_match_r8_core.sql, Panos 7 December 2026):
--   fixture_chat_messages names who sent a fixture message as
--   get_public_profile does, and the app can't read sender_profile_id;
--   player_profile_card and get_public_profile carry the city (hidden for an
--   under-18 from everyone else) and can_follow; the card's teams carry
--   their city and can_follow.
begin;

create temporary table r8 (k text primary key, v uuid) on commit drop;
grant all on r8 to authenticated, anon, service_role;

create function tests.r8(p_key text) returns uuid language sql stable as $$ select v from r8 where k = p_key $$;

-- A player born on p_dob, with a surname, a username and a city.
create function tests.r8_user(p_key text, p_dob date)
returns uuid
language plpgsql
as $$
declare
  v uuid := tests.create_user(p_key || '@r8.test', jsonb_build_object(
    'full_name', initcap(p_key) || ' Surname', 'username', 'r8_' || p_key, 'date_of_birth', '1990-01-01'));
begin
  update public.profiles set date_of_birth = p_dob, first_name = initcap(p_key), city = 'Limassol' where id = v;
  insert into r8 values (p_key, v);
  return v;
end;
$$;

-- A league fixture between two new teams captained by p_home and p_away.
create function tests.r8_fixture(p_home uuid, p_away uuid)
returns uuid
language plpgsql
as $$
declare
  v_home uuid := tests.s10_team('R8 Home ' || left(gen_random_uuid()::text, 6), p_home);
  v_away uuid := tests.s10_team('R8 Away ' || left(gen_random_uuid()::text, 6), p_away);
  v_league uuid := tests.s10_league();
  v_fixture uuid;
begin
  insert into public.league_teams (league_id, team_id) values (v_league, v_home), (v_league, v_away);
  insert into public.league_fixtures (league_id, home_team_id, away_team_id) values (v_league, v_home, v_away)
  returning id into v_fixture;
  return v_fixture;
end;
$$;

-- The chat as p_viewer sees it.
create function tests.r8_chat(p_viewer uuid, p_fixture uuid)
returns setof record
language plpgsql
as $$
begin
  perform tests.act_as(p_viewer);
  return query select m.message, m.sender_name, m.sender_key, m.sender_team_id, m.sender_team_name
               from public.fixture_chat_messages(p_fixture) m;
  perform tests.act_as_postgres();
end;
$$;

-- The card p_viewer reads for p_target.
create function tests.r8_card(p_viewer uuid, p_target uuid)
returns setof record
language plpgsql
as $$
begin
  perform tests.act_as(p_viewer);
  return query select c.city, c.can_follow, c.teams from public.player_profile_card(null, p_target) c;
  perform tests.act_as_postgres();
end;
$$;

-- get_public_profile as p_viewer.
create function tests.r8_public(p_viewer uuid, p_target uuid)
returns setof record
language plpgsql
as $$
begin
  perform tests.act_as(p_viewer);
  return query select g.city, g.can_follow from public.get_public_profile(p_target) g;
  perform tests.act_as_postgres();
end;
$$;

-- ---- 1. Fixture chat sender ------------------------------------------------------
do $$
declare
  v_today date := tests.cyprus_today();
  ana uuid := tests.r8_user('ana', '1990-01-01');
  ben uuid := tests.r8_user('ben', '1991-01-01');
  outsider uuid := tests.r8_user('outsider', '1992-01-01');
  teammate uuid := tests.r8_user('teammate', '1993-01-01');
  fixture uuid := tests.r8_fixture(ana, ben);
  home uuid := (select home_team_id from public.league_fixtures where id = fixture);
  away uuid := (select away_team_id from public.league_fixtures where id = fixture);
  v record;
  n integer;
begin
  update public.teams set roster_size = 5 where id = home;
  perform tests.join_team(home, teammate, 'player');

  -- A new message records the sender (from auth.uid(), not the app).
  assert tests.error_as(ana, format('select public.send_fixture_message(%L, %L)', fixture, 'Can we move it?')) is null,
    'the captain sends';
  assert (select sender_profile_id from public.fixture_messages where fixture_id = fixture) = ana, 'records the sender';

  -- Ben, the other captain, sees Ana's name above it, grouped by her.
  select * into v from tests.r8_chat(ben, fixture) as t(message text, sender_name text, sender_key uuid, team uuid, team_name text);
  assert v.message = 'Can we move it?', 'the message';
  assert v.sender_name = 'Ana Surname', 'the sender''s name, as get_public_profile names her: ' || coalesce(v.sender_name, 'null');
  assert v.sender_key = ana, 'grouped by the sender';
  assert v.team = home and v.team_name like 'R8 Home%', 'and the team, as before';

  -- An older message without a sender shows the team, as today.
  insert into public.fixture_messages (fixture_id, sender_team_id, message, created_at)
  values (fixture, away, 'Older', now() - interval '1 day');
  select * into v from tests.r8_chat(ana, fixture) as t(message text, sender_name text, sender_key uuid, team uuid, team_name text)
  where message = 'Older';
  assert v.sender_name is null, 'no sender name on an older message';
  assert v.sender_key = away, 'grouped by the team';
  assert v.team_name like 'R8 Away%', 'shows the team';
  select count(*) into n from tests.r8_chat(ana, fixture) as t(message text, sender_name text, sender_key uuid, team uuid, team_name text);
  assert n = 2, 'both messages, oldest first';
  assert (select message from tests.r8_chat(ana, fixture) as t(message text, sender_name text, sender_key uuid, team uuid, team_name text) limit 1) = 'Older',
    'oldest first';

  -- A blocked sender shows as the team only.
  insert into public.blocked_users (blocker_id, blocked_id) values (ben, ana);
  select * into v from tests.r8_chat(ben, fixture) as t(message text, sender_name text, sender_key uuid, team uuid, team_name text)
  where message = 'Can we move it?';
  assert v.sender_name is null and v.sender_key = home, 'a blocked sender shows as the team';
  delete from public.blocked_users where blocker_id = ben;
  -- Blocked the other way too.
  insert into public.blocked_users (blocker_id, blocked_id) values (ana, ben);
  select * into v from tests.r8_chat(ben, fixture) as t(message text, sender_name text, sender_key uuid, team uuid, team_name text)
  where message = 'Can we move it?';
  assert v.sender_name is null and v.sender_key = home, 'a sender who blocked the viewer shows as the team';
  delete from public.blocked_users where blocker_id = ana;

  -- A deleted sender shows as the team only.
  update auth.users set deleted_at = now() where id = ana;
  select * into v from tests.r8_chat(ben, fixture) as t(message text, sender_name text, sender_key uuid, team uuid, team_name text)
  where message = 'Can we move it?';
  assert v.sender_name is null and v.sender_key = home, 'a deleted sender shows as the team';
  update auth.users set deleted_at = null where id = ana;

  -- Someone outside the fixture gets nothing, as today; a team's non-captain too.
  select count(*) into n from tests.r8_chat(outsider, fixture) as t(message text, sender_name text, sender_key uuid, team uuid, team_name text);
  assert n = 0, 'someone outside the fixture reads nothing';
  select count(*) into n from tests.r8_chat(teammate, fixture) as t(message text, sender_name text, sender_key uuid, team uuid, team_name text);
  assert n = 0, 'a player who isn''t captain reads nothing';
  assert tests.error_as(outsider, format('select public.send_fixture_message(%L, %L)', fixture, 'hi')) = 'not_captain',
    'and can''t send, as today';

  -- Signed out: refused.
  perform tests.act_as_anon();
  assert tests.error_of(format('select * from public.fixture_chat_messages(%L)', fixture)) like '%permission denied%',
    'anon can''t call it';
  perform tests.act_as_postgres();
  perform tests.set_claims('authenticated', null);
  assert tests.error_of(format('select * from public.fixture_chat_messages(%L)', fixture)) = 'not_authenticated',
    'no user: not_authenticated';
  perform tests.act_as_postgres();

  -- The app reads the table's other columns but never sender_profile_id.
  perform tests.act_as(ben);
  select count(*) into n from public.fixture_messages where fixture_id = fixture;
  assert n = 2, 'the captain still reads the messages directly';
  assert tests.error_of(format('select sender_profile_id from public.fixture_messages where fixture_id = %L', fixture))
    like '%permission denied%', 'but not who sent them';
  assert tests.error_of('select * from public.fixture_messages') like '%permission denied%', 'nor with select *';
  perform tests.act_as_postgres();
  assert not has_column_privilege('authenticated', 'public.fixture_messages', 'sender_profile_id', 'select'), 'no column grant';
  assert has_column_privilege('authenticated', 'public.fixture_messages', 'fixture_id', 'select'),
    'fixture_id stays readable (Realtime''s filter)';
  assert not has_table_privilege('anon', 'public.fixture_messages', 'select'), 'anon reads nothing';
end $$;

-- A hidden minor sender: another minor sees his first name; an adult the team.
do $$
declare
  v_today date := tests.cyprus_today();
  kid uuid := tests.r8_user('kid', (v_today - interval '15 years')::date);
  kid2 uuid := tests.r8_user('kidtwo', (v_today - interval '16 years')::date);
  grown uuid := tests.r8_user('grown', '1990-05-05');
  fixture uuid := tests.r8_fixture(kid, kid2);
  fixture2 uuid := tests.r8_fixture(kid, grown);
  v record;
begin
  -- Minors can't send fixture messages (A6), so these are stored directly.
  insert into public.fixture_messages (fixture_id, sender_team_id, message, sender_profile_id)
  select fixture, home_team_id, 'Hello', kid from public.league_fixtures where id = fixture;
  insert into public.fixture_messages (fixture_id, sender_team_id, message, sender_profile_id)
  select fixture2, home_team_id, 'Hello', kid from public.league_fixtures where id = fixture2;

  select * into v from tests.r8_chat(kid2, fixture) as t(message text, sender_name text, sender_key uuid, team uuid, team_name text);
  assert v.sender_name = 'Kid', 'a minor sees a minor sender''s first name only: ' || coalesce(v.sender_name, 'null');
  assert v.sender_key = kid, 'and may see his id';

  select * into v from tests.r8_chat(grown, fixture2) as t(message text, sender_name text, sender_key uuid, team uuid, team_name text);
  assert v.sender_name is null, 'an adult sees no minor sender';
  assert v.sender_key <> kid, 'nor his id';

  select * into v from tests.r8_chat(kid, fixture) as t(message text, sender_name text, sender_key uuid, team uuid, team_name text);
  assert v.sender_name = 'Kid Surname', 'the sender sees his own full name';
end $$;

-- ---- 2 and 3. City and can_follow ------------------------------------------------
do $$
declare
  v_today date := tests.cyprus_today();
  adult uuid := tests.r8_user('adult', '1990-01-01');
  adult2 uuid := tests.r8_user('adulttwo', '1991-02-02');
  nocity uuid := tests.r8_user('nocity', '1992-02-02');
  minor uuid := tests.r8_user('minor', (v_today - interval '15 years')::date);
  minor2 uuid := tests.r8_user('minortwo', (v_today - interval '16 years')::date);
  blocker uuid := tests.r8_user('blocker', '1992-03-03');
  gone uuid := tests.r8_user('gone', '1993-04-04');
  team uuid := tests.s10_team('R8 Tigers', adult2);
  gone_team uuid := tests.s10_team('R8 Gone', adult2);
  v record;
  n integer;
begin
  update public.teams set city = 'Nicosia' where id = team;
  update public.teams set deleted_at = now() where id = gone_team;
  update public.profiles set city = '  ' where id = nocity;
  insert into public.blocked_users (blocker_id, blocked_id) values (blocker, adult);
  update auth.users set deleted_at = now() where id = gone;

  -- An adult's city, and Follow for another adult.
  select * into v from tests.r8_card(adult, adult2) as t(city text, can_follow boolean, teams jsonb);
  assert v.city = 'Limassol', 'an adult''s city';
  assert v.can_follow, 'an adult may follow an adult';
  assert jsonb_array_length(v.teams) = 2, 'both teams';
  assert (select t->>'city' from jsonb_array_elements(v.teams) t where t->>'id' = team::text) = 'Nicosia', 'the team''s city';
  assert (select (t->>'can_follow')::boolean from jsonb_array_elements(v.teams) t where t->>'id' = team::text),
    'Follow on the team';
  assert (select t->>'city' from jsonb_array_elements(v.teams) t where t->>'id' = gone_team::text) is null, 'no city: null';
  assert not (select (t->>'can_follow')::boolean from jsonb_array_elements(v.teams) t where t->>'id' = gone_team::text),
    '(my call) no Follow on a deleted team';
  select * into v from tests.r8_public(adult, adult2) as t(city text, can_follow boolean);
  assert v.city = 'Limassol' and v.can_follow, 'get_public_profile: city and can_follow';

  -- A blank city reads as none.
  select * into v from tests.r8_card(adult, nocity) as t(city text, can_follow boolean, teams jsonb);
  assert v.city is null, 'a blank city is none';

  -- Your own profile: your city, never Follow, nor on your teams.
  select * into v from tests.r8_card(adult2, adult2) as t(city text, can_follow boolean, teams jsonb);
  assert v.city = 'Limassol', 'my own city';
  assert not v.can_follow, 'never Follow on my own profile';
  assert not (select bool_or((t->>'can_follow')::boolean) from jsonb_array_elements(v.teams) t), 'nor on my own teams';
  select * into v from tests.r8_public(adult2, adult2) as t(city text, can_follow boolean);
  assert not v.can_follow, 'get_public_profile: not for myself';

  -- An under-18: his city hidden from another minor, shown to himself; no
  -- adult reads him at all.
  select * into v from tests.r8_card(minor2, minor) as t(city text, can_follow boolean, teams jsonb);
  assert v.city is null, 'a minor''s city is hidden from another minor';
  assert v.can_follow, 'two minors may follow each other';
  select * into v from tests.r8_public(minor2, minor) as t(city text, can_follow boolean);
  assert v.city is null and v.can_follow, 'get_public_profile: the same';
  select * into v from tests.r8_card(minor, minor) as t(city text, can_follow boolean, teams jsonb);
  assert v.city = 'Limassol', 'a minor sees his own city';
  select * into v from tests.r8_public(minor, minor) as t(city text, can_follow boolean);
  assert v.city = 'Limassol', 'get_public_profile: his own city';
  assert tests.error_as(adult, format('select * from public.player_profile_card(null, %L)', minor)) = 'player_not_found',
    'an adult reads no minor';
  select count(*) into n from tests.r8_public(adult, minor) as t(city text, can_follow boolean);
  assert n = 0, 'get_public_profile: no row';

  -- A minor looking at an adult: the profile shows, but no Follow.
  select * into v from tests.r8_card(minor, adult) as t(city text, can_follow boolean, teams jsonb);
  assert not v.can_follow, 'a minor can''t follow an adult';
  select * into v from tests.r8_public(minor, adult) as t(city text, can_follow boolean);
  assert not v.can_follow, 'get_public_profile: nor there';

  -- Nothing across a block, either way, nor for a deleted account.
  assert tests.error_as(adult, format('select * from public.player_profile_card(null, %L)', blocker)) = 'player_not_found',
    'blocked: nothing';
  assert tests.error_as(blocker, format('select * from public.player_profile_card(null, %L)', adult)) = 'player_not_found',
    'blocker: nothing';
  select count(*) into n from tests.r8_public(adult, blocker) as t(city text, can_follow boolean);
  assert n = 0, 'get_public_profile: nothing across a block';
  assert tests.error_as(adult, format('select * from public.player_profile_card(null, %L)', gone)) = 'player_not_found',
    'deleted: nothing';
  select count(*) into n from tests.r8_public(adult, gone) as t(city text, can_follow boolean);
  assert n = 0, 'get_public_profile: nothing for a deleted account';

  -- Signed out: refused.
  perform tests.act_as_anon();
  assert tests.error_of(format('select * from public.player_profile_card(null, %L)', adult)) like '%permission denied%',
    'anon: the card is refused';
  assert tests.error_of(format('select * from public.get_public_profile(%L)', adult)) like '%permission denied%',
    'anon: get_public_profile is refused';
  perform tests.act_as_postgres();
  perform tests.set_claims('authenticated', null);
  assert tests.error_of(format('select * from public.player_profile_card(null, %L)', adult)) = 'not_authenticated',
    'no user: not_authenticated';
  perform tests.act_as_postgres();
end $$;

-- Realtime still tells the other captain a message arrived (the chat reloads
-- on it) with the column grants: realtime.apply_rls is the filter Realtime
-- runs on every change. It drops the columns the role can't read, and
-- reaches nobody outside the fixture.
do $$
declare
  ana uuid := tests.r8_user('rtana', '1990-01-01');
  ben uuid := tests.r8_user('rtben', '1991-01-01');
  outsider uuid := tests.r8_user('rtout', '1992-01-01');
  fixture uuid := tests.r8_fixture(ana, ben);
  m public.fixture_messages;
  sub_ben uuid := gen_random_uuid();
  sub_out uuid := gen_random_uuid();
  wal jsonb;
  r record;
  n integer := 0;
begin
  insert into public.fixture_messages (fixture_id, sender_team_id, message, sender_profile_id)
  select fixture, home_team_id, 'Live', ana from public.league_fixtures where id = fixture
  returning * into m;
  insert into realtime.subscription (subscription_id, entity, filters, claims) values
    (sub_ben, 'public.fixture_messages', '{}', jsonb_build_object('role', 'authenticated', 'sub', ben)),
    (sub_out, 'public.fixture_messages', '{}', jsonb_build_object('role', 'authenticated', 'sub', outsider));
  wal := jsonb_build_object('action', 'I', 'schema', 'public', 'table', 'fixture_messages',
    'pk', jsonb_build_array(jsonb_build_object('name', 'id', 'type', 'uuid')),
    'columns', jsonb_build_array(
      jsonb_build_object('name', 'id', 'type', 'uuid', 'value', m.id),
      jsonb_build_object('name', 'fixture_id', 'type', 'uuid', 'value', m.fixture_id),
      jsonb_build_object('name', 'sender_team_id', 'type', 'uuid', 'value', m.sender_team_id),
      jsonb_build_object('name', 'message', 'type', 'text', 'value', m.message),
      jsonb_build_object('name', 'created_at', 'type', 'timestamp with time zone', 'value', m.created_at),
      jsonb_build_object('name', 'sender_profile_id', 'type', 'uuid', 'value', m.sender_profile_id)));
  for r in select * from realtime.apply_rls(wal) loop
    n := n + 1;
    assert sub_ben = any(r.subscription_ids), 'Realtime reaches the other captain';
    assert not (sub_out = any(r.subscription_ids)), 'and nobody outside the fixture';
    assert coalesce(cardinality(r.errors), 0) = 0, format('no Realtime error: %s', r.errors);
    assert r.wal->'record'->>'message' = 'Live' and r.wal->'record'->>'fixture_id' = fixture::text, 'the change';
    assert not (r.wal->'record' ? 'sender_profile_id'), 'without who sent it';
  end loop;
  assert n = 1, 'one change';
  delete from realtime.subscription where subscription_id in (sub_ben, sub_out);
end $$;

-- Grants.
do $$
begin
  assert has_function_privilege('authenticated', 'public.fixture_chat_messages(uuid)', 'execute'), 'chat: authenticated';
  assert not has_function_privilege('anon', 'public.fixture_chat_messages(uuid)', 'execute'), 'chat: not anon';
  assert has_function_privilege('authenticated', 'public.player_profile_card(text, uuid)', 'execute'), 'card: authenticated';
  assert not has_function_privilege('anon', 'public.player_profile_card(text, uuid)', 'execute'), 'card: not anon';
  assert has_function_privilege('authenticated', 'public.get_public_profile(uuid)', 'execute'), 'profile: authenticated';
  assert not has_function_privilege('anon', 'public.get_public_profile(uuid)', 'execute'), 'profile: not anon';
  assert (select proconfig from pg_proc where proname = 'fixture_chat_messages') = array['search_path=""'],
    'search_path is empty';
end $$;

rollback;
