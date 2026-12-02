-- Footballers: flags everywhere (decided by Panos, 1 December 2026).
-- A footballer's flag and the Grid's headers come from one place: his own
-- code, else his nation's (the most common among its footballers), none
-- without a nationality. The reads work for a signed-in player, and only
-- service_role can call the helper or read its table.
begin;

create function tests.ff_row(p_id text, p_nation_id text, p_code text, p_fame integer)
returns jsonb
language sql
as $$
  select jsonb_build_object('id', p_id, 'name', 'Flag ' || p_id, 'nationalityId', p_nation_id,
    'nationalityName', p_nation_id, 'countryCode', p_code, 'position', 'MID', 'birthYear', 1990,
    'activeFrom', 2008, 'activeTo', 2020, 'fame', p_fame, 'shirtColours', '[]'::jsonb);
$$;

create function tests.ff_code(p_id text)
returns text
language sql
as $$
  select public.footballer_json(f)->>'countryCode' from public.footballers f where f.id = p_id;
$$;

do $$
begin
  delete from public.dream_team_players;
  delete from public.grid_duo_games;
  delete from public.game_plays;
  delete from public.daily_puzzles;
  delete from public.footballers;
  perform tests.act_as_service_role();
  perform public.import_footballers(jsonb_build_array(
    tests.ff_row('Q9701', 'Q29', null, 999),    -- Spain, no code: the most famous
    tests.ff_row('Q9702', 'Q29', 'ES', 10),
    tests.ff_row('Q9703', 'Q29', 'ES', 9),
    tests.ff_row('Q9704', 'Q29', 'CAT', 8),     -- his own code differs
    tests.ff_row('Q9705', null, null, 7),       -- no nationality
    tests.ff_row('Q9706', 'Q7777', null, 6)));  -- a nation with no code at all
  perform tests.act_as_postgres();
end;
$$;

-- ---- The code ----------------------------------------------------------------------
do $$
begin
  assert tests.ff_code('Q9701') = 'ES', 'no code of his own: his nation''s';
  assert tests.ff_code('Q9702') = 'ES', 'his own code';
  assert tests.ff_code('Q9704') = 'CAT', 'his own code wins over his nation''s';
  assert tests.ff_code('Q9705') is null, 'no nationality: none';
  assert tests.ff_code('Q9706') is null, 'a nation with no code: none';
  assert public.games_grid_category_json('{"kind":"nation","id":"Q29"}')->>'code' = tests.ff_code('Q9701'),
    'the Grid header and the footballer agree';
  assert public.games_grid_category_json('{"kind":"nation","id":"Q7777"}')->>'code' is null, 'a header with no code: none';
  assert (select provolatile from pg_proc where oid = 'public.footballer_json(public.footballers)'::regprocedure) = 's',
    'footballer_json reads a table: stable';
end;
$$;

-- ---- A later import keeps it true ------------------------------------------------------
do $$
begin
  perform tests.act_as_service_role();
  perform public.import_footballers(jsonb_build_array(tests.ff_row('Q9706', 'Q7777', 'PT', 6)));
  perform tests.act_as_postgres();
  assert public.nation_country_code('Q7777') = 'PT', 'a new code';
  perform tests.act_as_service_role();
  perform public.import_footballers(jsonb_build_array(tests.ff_row('Q9706', 'Q7777', null, 6)));
  perform tests.act_as_postgres();
  assert public.nation_country_code('Q7777') is null, 'and gone again';
  -- A tie: the first by the alphabet, as the headers had it.
  perform tests.act_as_service_role();
  perform public.import_footballers(jsonb_build_array(
    tests.ff_row('Q9707', 'Q8888', 'YU', 1), tests.ff_row('Q9708', 'Q8888', 'SU', 1)));
  perform tests.act_as_postgres();
  assert public.nation_country_code('Q8888') = 'SU', 'a tie';
end;
$$;

-- ---- Signed in, as the app calls them ---------------------------------------------------
do $$
declare
  v_user uuid := tests.create_user('ff-player@example.com');
  v_json jsonb;
begin
  -- The search with nothing typed: the first list has the flags.
  perform tests.act_as(v_user);
  select f.json into v_json from public.search_footballers('') as f(json) limit 1;
  assert v_json->>'id' = 'Q9701' and v_json->>'countryCode' = 'ES', 'the first row has its flag';
  select f.json into v_json from public.search_footballers('Q9701', 'MID') as f(json) limit 1;
  assert v_json->>'countryCode' = 'ES', 'and when typed';
  select f.json into v_json from public.search_footballers('Q9705') as f(json) limit 1;
  assert v_json->>'id' = 'Q9705' and v_json->>'countryCode' is null, 'no nationality: no flag';
  perform tests.act_as_postgres();
end;
$$;

-- The Grid as the app reads it (game_start): its headers and a footballer.
do $$
declare
  v_user uuid := tests.create_user('ff-grid@example.com', '{"date_of_birth": "1995-05-05", "full_name": "Flag Player"}');
  v_json jsonb;
  v_day date := (now() at time zone 'Asia/Nicosia')::date;
begin
  -- Everyone played for the three clubs, so nine of them fill the board.
  perform tests.act_as_service_role();
  perform public.import_footballers(jsonb_build_array(tests.ff_row('Q9709', 'Q8888', null, 1)));
  perform public.import_footballer_clubs((
    select jsonb_agg(jsonb_build_object('footballerId', f.id, 'clubs', jsonb_build_array(
      jsonb_build_object('clubId', 'Q8001', 'name', 'Alpha', 'from', 2008, 'to', 2010),
      jsonb_build_object('clubId', 'Q8002', 'name', 'Beta', 'from', 2011, 'to', 2013),
      jsonb_build_object('clubId', 'Q8003', 'name', 'Gamma', 'from', 2014, 'to', 2016))))
    from public.footballers f));
  perform tests.act_as_postgres();
  insert into public.daily_puzzles (game_id, day, board) values ('grid', v_day, jsonb_build_object(
    'rows', jsonb_build_array(
      jsonb_build_object('kind', 'club', 'id', 'Q8001', 'name', 'Alpha'),
      jsonb_build_object('kind', 'club', 'id', 'Q8002', 'name', 'Beta'),
      jsonb_build_object('kind', 'club', 'id', 'Q8003', 'name', 'Gamma')),
    'cols', jsonb_build_array(
      jsonb_build_object('kind', 'nation', 'id', 'Q29', 'name', 'Spain'),
      jsonb_build_object('kind', 'nation', 'id', 'Q8888', 'name', 'Old'),
      jsonb_build_object('kind', 'position', 'id', 'MID', 'name', 'Midfielder'))));
  perform tests.act_as(v_user);
  select public.game_start('grid') into v_json;
  perform tests.act_as_postgres();
  assert v_json->'grid'->'cols'->0->>'code' = 'ES', 'a header''s code, signed in: ' || coalesce(v_json::text, 'null');
  assert v_json->'grid'->'cols'->1->>'code' = 'SU', 'another';
  perform tests.act_as(v_user);
  select public.game_grid_guess(0, 'Q9701') into v_json;
  perform tests.act_as_postgres();
  assert v_json->'grid'->'cells'->0->>'countryCode' = 'ES', 'an answered square has his flag';
  perform tests.act_as(v_user);
  select public.game_grid_guess(1, 'Q9702') into v_json;
  perform tests.act_as_postgres();
  assert (select g->>'countryCode' from jsonb_array_elements(v_json->'guesses') g where g->>'id' = 'Q9702') = 'ES',
    'a wrong guess has its flag';
end;
$$;

-- ---- Refused -----------------------------------------------------------------------------
do $$
declare
  v_user uuid := tests.create_user('ff-refused@example.com');
  v_sql text;
begin
  foreach v_sql in array array[
    $q$ select public.nation_country_code('Q29') $q$,
    $q$ select public.nation_flags_refresh() $q$,
    $q$ select * from public.nation_flags $q$,
    $q$ insert into public.nation_flags values ('Q1', 'ES') $q$,
    $q$ update public.nation_flags set country_code = 'FR' $q$,
    $q$ delete from public.nation_flags where true $q$,
    $q$ select public.footballer_json(null) $q$] loop
    assert tests.error_as(v_user, v_sql) like '%permission denied%', 'signed in: ' || v_sql;
    perform tests.act_as_anon();
    assert tests.error_of(v_sql) like '%permission denied%', 'signed out: ' || v_sql;
    perform tests.act_as_postgres();
  end loop;
  assert (select relrowsecurity from pg_class where oid = 'public.nation_flags'::regclass), 'RLS is on';
end;
$$;

-- ---- Footballers imported before the migration ---------------------------------------------
-- The migration runs again (rolled back) on a database that has footballers
-- and no nation_flags: it fills the table itself, with no new import.
drop table public.nation_flags;
drop function public.nation_flags_refresh();
drop function public.nation_country_code(text);
\ir ../migrations/20261202161041_match_footballer_flags.sql

do $$
begin
  assert tests.ff_code('Q9701') = 'ES', 'imported before the migration: his nation''s code straight after it';
  assert tests.ff_code('Q9704') = 'CAT', 'his own code still wins';
  assert tests.ff_code('Q9705') is null, 'no nationality: none';
  assert (select relrowsecurity from pg_class where oid = 'public.nation_flags'::regclass), 'RLS is on';
end;
$$;

rollback;
