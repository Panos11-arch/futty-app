-- S21: dream teams. Footballers (Wikidata, CC0) are read-only to players and
-- written only by the import (service_role). One dream team per player per
-- format; only the owner writes it, through save_dream_team; everyone signed
-- in reads it, except across a block. A minor's name is cut to the first name
-- (A5). Decisions: Dimitris, 28 November 2026.
begin;

-- Runs p_sql as p_user (null: anon) and returns the error it raised, or null.
create function tests.dt_as(p_user uuid, p_sql text)
returns text
language plpgsql
as $$
declare
  v_error text;
begin
  if p_user is null then
    perform tests.act_as_anon();
  else
    perform tests.act_as(p_user);
  end if;
  v_error := tests.error_of(p_sql);
  perform tests.act_as_postgres();
  return v_error;
end;
$$;

create function tests.dt_user(p_email text, p_dob date, p_full_name text, p_username text)
returns uuid
language sql
as $$
  select tests.create_user(p_email, jsonb_build_object(
    'date_of_birth', p_dob, 'full_name', p_full_name, 'username', p_username));
$$;

-- Test footballers, through the import as the service role.
do $$
declare
  v_count integer;
begin
  perform tests.act_as_service_role();
  select public.import_footballers(jsonb_build_array(
    jsonb_build_object('id', 'Q9001', 'name', 'Víctor Valdés', 'aliases', jsonb_build_array('Victor Valdes Arribas'),
      'nationalityId', 'Q29', 'nationalityName', 'Spain', 'position', 'GK', 'birthYear', 1982,
      'activeFrom', 2002, 'activeTo', 2017, 'fame', 60, 'shirtColours', jsonb_build_array('#AA151B', '#F1BF00')),
    jsonb_build_object('id', 'Q9002', 'name', 'Carles Puyol', 'nationalityId', 'Q29', 'nationalityName', 'Spain',
      'position', 'DEF', 'birthYear', 1978, 'activeFrom', 1997, 'activeTo', 2014, 'fame', 80,
      'shirtColours', jsonb_build_array('#AA151B', '#F1BF00')),
    jsonb_build_object('id', 'Q9003', 'name', 'Xavi', 'aliases', jsonb_build_array('Xavier Hernández Creus'),
      'nationalityId', 'Q29', 'nationalityName', 'Spain', 'position', 'MID', 'birthYear', 1980,
      'activeFrom', 1998, 'activeTo', 2019, 'fame', 90, 'shirtColours', jsonb_build_array('#AA151B', '#F1BF00')),
    jsonb_build_object('id', 'Q9004', 'name', 'Andrés Iniesta', 'nationalityId', 'Q29', 'nationalityName', 'Spain',
      'position', 'MID', 'birthYear', 1984, 'activeFrom', 2002, 'activeTo', 2024, 'fame', 95,
      'shirtColours', jsonb_build_array('#AA151B', '#F1BF00')),
    jsonb_build_object('id', 'Q9005', 'name', 'Michalis Konstantinou', 'nationalityId', 'Q229', 'nationalityName', 'Cyprus',
      'position', 'FWD', 'birthYear', 1978, 'activeFrom', 1995, 'activeTo', 2014, 'fame', 31,
      'shirtColours', jsonb_build_array('#FFFFFF', '#D57800')),
    jsonb_build_object('id', 'Q9006', 'name', 'Thierry Henry', 'nationalityId', 'Q142', 'nationalityName', 'France',
      'position', 'FWD', 'birthYear', 1977, 'activeFrom', 1994, 'activeTo', 2014, 'fame', 120,
      'shirtColours', jsonb_build_array('#002395', '#FFFFFF', '#ED2939')),
    jsonb_build_object('id', 'Q9007', 'name', 'Erling Haaland', 'nationalityId', 'Q20', 'nationalityName', 'Norway',
      'position', 'FWD', 'birthYear', 2000, 'activeFrom', 2016, 'fame', 110,
      'shirtColours', jsonb_build_array('#BA0C2F', '#FFFFFF', '#00205B'))
  )) into v_count;
  perform tests.act_as_postgres();
  assert v_count = 7, format('imported %s', v_count);

  -- Again with a change: an upsert by Wikidata id, no duplicate.
  perform tests.act_as_service_role();
  perform public.import_footballers(jsonb_build_array(
    jsonb_build_object('id', 'Q9007', 'name', 'Erling Haaland', 'nationalityId', 'Q20', 'nationalityName', 'Norway',
      'position', 'FWD', 'birthYear', 2000, 'activeFrom', 2016, 'fame', 115,
      'shirtColours', jsonb_build_array('#BA0C2F', '#FFFFFF', '#00205B'))));
  perform tests.act_as_postgres();
  assert (select count(*) from public.footballers where id = 'Q9007') = 1, 'upsert keeps one row';
  assert (select fame from public.footballers where id = 'Q9007') = 115, 'upsert updates the row';
  assert (select active_to from public.footballers where id = 'Q9007') is null, 'still playing: no end year';
end;
$$;

-- ---- Footballers: read-only to players; the import is service_role only ----------
do $$
declare
  a uuid := tests.dt_user('dt-read@futty.test', '1990-01-01', 'Ann Reader', 'annreader');
  v_error text;
begin
  perform tests.act_as(a);
  assert (select count(*) from public.footballers where id like 'Q900%') = 7, 'players read footballers';
  perform tests.act_as_postgres();

  v_error := tests.dt_as(a, $q$insert into public.footballers (id, name, position, search_text) values ('Q1', 'X', 'GK', 'x')$q$);
  assert v_error is not null, 'a player can''t insert a footballer';
  v_error := tests.dt_as(a, $q$update public.footballers set name = 'Hacked' where id = 'Q9001'$q$);
  perform tests.act_as_postgres();
  assert (select name from public.footballers where id = 'Q9001') = 'Víctor Valdés', format('a player can''t update a footballer: %s', v_error);
  v_error := tests.dt_as(a, $q$delete from public.footballers where id = 'Q9001'$q$);
  assert exists (select 1 from public.footballers where id = 'Q9001'), 'a player can''t delete a footballer';

  v_error := tests.dt_as(a, $q$select public.import_footballers('[]'::jsonb)$q$);
  assert v_error like '%permission denied%', format('import as a player: %s', v_error);
  v_error := tests.dt_as(null, $q$select public.import_footballers('[]'::jsonb)$q$);
  assert v_error like '%permission denied%', format('import as anon: %s', v_error);
  v_error := tests.dt_as(null, $q$select count(*) from public.footballers$q$);
  assert v_error like '%permission denied%', format('anon reads footballers: %s', v_error);

  -- The import refuses bad rows.
  perform tests.act_as_service_role();
  v_error := tests.error_of($q$select public.import_footballers('[{"id":"Q9100","name":"Bad","position":"STRIKER"}]'::jsonb)$q$);
  perform tests.act_as_postgres();
  assert v_error is not null, 'an unknown position is refused';
  perform tests.act_as_service_role();
  v_error := tests.error_of($q$select public.import_footballers('[{"id":"9100","name":"Bad","position":"GK"}]'::jsonb)$q$);
  perform tests.act_as_postgres();
  assert v_error is not null, 'an id that isn''t a Wikidata id is refused';
  perform tests.act_as_service_role();
  v_error := tests.error_of($q$select public.import_footballers('[{"id":"Q9100","name":"Bad","position":"GK","shirtColours":["red"]}]'::jsonb)$q$);
  perform tests.act_as_postgres();
  assert v_error is not null, 'a colour that isn''t hex is refused';
end;
$$;

-- ---- Search: accent and case insensitive, by position, most famous first ----------
do $$
declare
  a uuid := tests.dt_user('dt-search@futty.test', '1990-01-01', 'Sam Search', 'samsearch');
  v_ids text[];
begin
  perform tests.act_as(a);
  select array_agg(t.f->>'id' order by t.n) into v_ids from public.search_footballers('Valdes') with ordinality as t(f, n);
  assert v_ids = array['Q9001'], format('"Valdes" finds Víctor Valdés: %s', v_ids);
  select array_agg(t.f->>'id' order by t.n) into v_ids from public.search_footballers('VÍCTOR valdés') with ordinality as t(f, n);
  assert v_ids = array['Q9001'], format('case and accents ignored: %s', v_ids);
  select array_agg(t.f->>'id' order by t.n) into v_ids from public.search_footballers('valdes victor') with ordinality as t(f, n);
  assert v_ids = array['Q9001'], format('words in any order: %s', v_ids);
  select array_agg(t.f->>'id' order by t.n) into v_ids from public.search_footballers('hernandez') with ordinality as t(f, n);
  assert v_ids = array['Q9003'], format('also-known-as names: %s', v_ids);
  select array_agg(t.f->>'id' order by t.n) into v_ids from public.search_footballers('  ', 'MID') with ordinality as t(f, n);
  assert v_ids[1:2] = array['Q9004', 'Q9003'], format('empty query: the position, most famous first: %s', v_ids);
  select array_agg(t.f->>'id' order by t.n) into v_ids from public.search_footballers('', 'FWD', 2) with ordinality as t(f, n);
  assert v_ids = array['Q9006', 'Q9007'], format('limit: %s', v_ids);
  select array_agg(t.f->>'id' order by t.n) into v_ids from public.search_footballers('es', 'GK') with ordinality as t(f, n);
  assert v_ids = array['Q9001'], format('position filter: %s', v_ids);
  select array_agg(t.f->>'id' order by t.n) into v_ids from public.search_footballers('zzzz') with ordinality as t(f, n);
  assert v_ids is null, 'no match: nothing';

  -- Auto-fill: well-known players of that position, none excluded.
  select array_agg(t.f->>'id' order by t.n) into v_ids from public.footballers_for_autofill('FWD', array['Q9006'], 5) with ordinality as t(f, n);
  assert 'Q9006' <> all (v_ids), 'auto-fill leaves out excluded players';
  assert (select bool_and(position = 'FWD') from public.footballers where id = any (v_ids)), 'auto-fill keeps the position';
  assert cardinality(v_ids) = (select count(*) from public.footballers where position = 'FWD' and id <> 'Q9006'), 'auto-fill gives what there is';
  select array_agg(t.f->>'id' order by t.n) into v_ids from public.footballers_for_autofill('GK', '{}', 1) with ordinality as t(f, n);
  assert cardinality(v_ids) = 1, 'auto-fill gives the count asked for';
  perform tests.act_as_postgres();
end;
$$;

-- ---- Formations --------------------------------------------------------------------
do $$
begin
  assert public.dream_team_formations(5) = array['1-2-1', '2-1-1', '2-2'], '5-a-side';
  assert public.dream_team_formations(6) = array['2-1-2', '2-2-1', '3-1-1'], '6-a-side';
  assert public.dream_team_formations(7) = array['2-3-1', '3-2-1', '3-1-2'], '7-a-side';
  assert public.dream_team_formations(9) = array['3-3-2', '3-2-3', '4-3-1'], '9-a-side';
  assert public.dream_team_formations(11) = array['4-3-3', '4-4-2', '3-5-2'], '11-a-side';
  assert public.dream_team_formations(8) is null, 'no 8-a-side';
end;
$$;

-- ---- Save: the owner only, every check -------------------------------------------
do $$
declare
  a uuid := tests.dt_user('dt-owner@futty.test', '1990-01-01', 'Ann Owner', 'annowner');
  b uuid := tests.dt_user('dt-other@futty.test', '1991-01-01', 'Ben Other', 'benother');
  v_team jsonb;
  v_error text;
begin
  -- A partial team saves (decided 28 November).
  perform tests.act_as(a);
  v_team := public.save_dream_team(5, '1-2-1', '{"S1":"Q9001","S3":"Q9003"}'::jsonb);
  perform tests.act_as_postgres();
  assert v_team->>'formation' = '1-2-1', format('saved: %s', v_team);
  assert jsonb_array_length(v_team->'players') = 2, 'two players';
  assert (select owner_id from public.dream_teams where format = 5 and owner_id = a) = a, 'owned by the caller';

  -- Saving again replaces the team; a bench of three.
  perform tests.act_as(a);
  v_team := public.save_dream_team(5, '2-2',
    '{"S1":"Q9001","S2":"Q9002","S3":"Q9003","S4":"Q9006","S5":"Q9007","B1":"Q9004","B2":"Q9005"}'::jsonb);
  perform tests.act_as_postgres();
  assert (select count(*) from public.dream_teams where owner_id = a and format = 5) = 1, 'one team per format';
  assert (select count(*) from public.dream_team_players p join public.dream_teams t on t.id = p.dream_team_id
          where t.owner_id = a and t.format = 5) = 7, 'replaced, with the bench';
  assert (select formation from public.dream_teams where owner_id = a and format = 5) = '2-2', 'formation changed';

  -- Another format is another team.
  perform tests.act_as(a);
  perform public.save_dream_team(11, '4-3-3', '{"S1":"Q9001"}'::jsonb);
  perform tests.act_as_postgres();
  assert (select count(*) from public.dream_teams where owner_id = a) = 2, 'a team per format';

  -- Refused.
  v_error := tests.dt_as(a, $q$select public.save_dream_team(8, '2-2', '{}'::jsonb)$q$);
  assert v_error like '%invalid_format%', format('8-a-side: %s', v_error);
  v_error := tests.dt_as(a, $q$select public.save_dream_team(5, '4-4-2', '{}'::jsonb)$q$);
  assert v_error like '%invalid_formation%', format('an 11-a-side formation in 5s: %s', v_error);
  v_error := tests.dt_as(a, $q$select public.save_dream_team(5, '1-2-1', '{"S6":"Q9001"}'::jsonb)$q$);
  assert v_error like '%invalid_slot%', format('a sixth starter in 5s: %s', v_error);
  v_error := tests.dt_as(a, $q$select public.save_dream_team(5, '1-2-1', '{"B4":"Q9001"}'::jsonb)$q$);
  assert v_error like '%invalid_slot%', format('a fourth bench player: %s', v_error);
  v_error := tests.dt_as(a, $q$select public.save_dream_team(5, '1-2-1', '{"X1":"Q9001"}'::jsonb)$q$);
  assert v_error like '%invalid_slot%', format('a made-up slot: %s', v_error);
  v_error := tests.dt_as(a, $q$select public.save_dream_team(5, '1-2-1', '{"S1":"Q9001","B1":"Q9001"}'::jsonb)$q$);
  assert v_error like '%duplicate_footballer%', format('the same footballer twice: %s', v_error);
  v_error := tests.dt_as(a, $q$select public.save_dream_team(5, '1-2-1', '{"S1":"Q123456789"}'::jsonb)$q$);
  assert v_error like '%unknown_footballer%', format('an unknown footballer: %s', v_error);
  v_error := tests.dt_as(a, $q$select public.save_dream_team(5, '1-2-1', '{"S1":7}'::jsonb)$q$);
  assert v_error like '%unknown_footballer%', format('not an id: %s', v_error);
  v_error := tests.dt_as(a, $q$select public.save_dream_team(5, '1-2-1', '["Q9001"]'::jsonb)$q$);
  assert v_error like '%invalid_slot%', format('not an object: %s', v_error);
  v_error := tests.dt_as(null, $q$select public.save_dream_team(5, '1-2-1', '{}'::jsonb)$q$);
  assert v_error like '%permission denied%', format('anon: %s', v_error);

  -- The team is unchanged after the refusals.
  assert (select count(*) from public.dream_team_players p join public.dream_teams t on t.id = p.dream_team_id
          where t.owner_id = a and t.format = 5) = 7, 'refusals change nothing';

  -- Nobody writes the tables directly, not even their own team.
  v_error := tests.dt_as(a, format($q$insert into public.dream_teams (owner_id, format, formation) values (%L, 7, '2-3-1')$q$, a));
  assert v_error is not null, format('direct insert of a team: %s', v_error);
  v_error := tests.dt_as(b, format($q$insert into public.dream_teams (owner_id, format, formation) values (%L, 7, '2-3-1')$q$, a));
  assert v_error is not null, 'another player''s team';
  v_error := tests.dt_as(b, format($q$delete from public.dream_teams where owner_id = %L$q$, a));
  v_error := tests.dt_as(b, format($q$update public.dream_teams set formation = '2-1-1' where owner_id = %L$q$, a));
  v_error := tests.dt_as(b, format(
    $q$delete from public.dream_team_players where dream_team_id in (select id from public.dream_teams where owner_id = %L)$q$, a));
  v_error := tests.dt_as(a, format(
    $q$update public.dream_team_players set footballer_id = 'Q9005' where dream_team_id in (select id from public.dream_teams where owner_id = %L)$q$, a));
  assert (select count(*) from public.dream_teams where owner_id = a) = 2, 'another player can''t delete the team';
  assert (select formation from public.dream_teams where owner_id = a and format = 5) = '2-2', 'nobody updates directly';
  assert (select count(*) from public.dream_team_players p join public.dream_teams t on t.id = p.dream_team_id
          where t.owner_id = a and t.format = 5 and p.footballer_id = 'Q9005') = 1, 'players unchanged';

  -- Saving only ever writes the caller's own team: b's save makes b's team.
  perform tests.act_as(b);
  perform public.save_dream_team(5, '1-2-1', '{"S1":"Q9001"}'::jsonb);
  perform tests.act_as_postgres();
  assert (select count(*) from public.dream_team_players p join public.dream_teams t on t.id = p.dream_team_id
          where t.owner_id = a and t.format = 5) = 7, 'a''s team untouched';
  assert exists (select 1 from public.dream_teams where owner_id = b and format = 5), 'b has their own team';
end;
$$;

-- ---- Locked accounts (A2) can't save -----------------------------------------------
do $$
declare
  v_kid uuid;
  v_error text;
begin
  v_kid := tests.dt_user('dt-kid@futty.test', '2000-01-01', 'Kid Locked', 'kidlocked');
  -- Under 14 is refused at sign-up, so lock the account the way support would see it.
  update public.profiles set date_of_birth = (public.cyprus_date(now()) - interval '13 years')::date where id = v_kid;
  v_error := tests.dt_as(v_kid, $q$select public.save_dream_team(5, '1-2-1', '{}'::jsonb)$q$);
  assert v_error like '%too_young%', format('a locked account: %s', v_error);
end;
$$;

-- ---- Read: everyone signed in, except across a block; A5 for minors ----------------
do $$
declare
  a uuid := tests.dt_user('dt-view-owner@futty.test', '1990-01-01', 'Ann Viewer', 'annviewer');
  b uuid := tests.dt_user('dt-view-other@futty.test', '1991-01-01', 'Ben Looker', 'benlooker');
  m uuid := tests.dt_user('dt-view-minor@futty.test', (public.cyprus_date(now()) - interval '16 years')::date,
                          'Mia Minor', 'miaminor');
  v_team jsonb;
  v_list jsonb;
  v_player jsonb;
  v_error text;
begin
  perform tests.act_as(a);
  perform public.save_dream_team(7, '2-3-1', '{"S1":"Q9001","S2":"Q9002","B1":"Q9007"}'::jsonb);
  perform tests.act_as_postgres();
  perform tests.act_as(m);
  perform public.save_dream_team(5, '2-1-1', '{"S1":"Q9001"}'::jsonb);
  perform tests.act_as_postgres();

  -- Another player reads it, with every detail of each footballer.
  perform tests.act_as(b);
  v_team := public.get_dream_team(a, 7);
  perform tests.act_as_postgres();
  assert v_team->>'ownerName' = 'Ann Viewer', format('owner name: %s', v_team);
  assert v_team->>'ownerUsername' = 'annviewer', 'owner username';
  assert (v_team->>'mine')::boolean = false, 'not mine';
  assert (v_team->>'canShareLink')::boolean = false, 'only the owner shares';
  assert v_team->>'formation' = '2-3-1', 'formation';
  assert jsonb_array_length(v_team->'players') = 3, 'three players';
  select p into v_player from jsonb_array_elements(v_team->'players') p where p->>'slot' = 'S1';
  assert v_player->>'id' = 'Q9001' and v_player->>'name' = 'Víctor Valdés', format('S1: %s', v_player);
  assert v_player->>'nationality' = 'Spain' and v_player->>'position' = 'GK', 'nationality and position';
  assert (v_player->>'activeFrom')::int = 2002 and (v_player->>'activeTo')::int = 2017, 'years active';
  assert v_player->'shirtColours' = '["#AA151B", "#F1BF00"]'::jsonb, 'shirt colours';

  -- The owner can share the link.
  perform tests.act_as(a);
  v_team := public.get_dream_team(a, 7);
  perform tests.act_as_postgres();
  assert (v_team->>'mine')::boolean and (v_team->>'canShareLink')::boolean, format('owner shares: %s', v_team);

  -- No team in that format yet: the owner, no formation, no players.
  perform tests.act_as(b);
  v_team := public.get_dream_team(a, 9);
  perform tests.act_as_postgres();
  assert v_team->>'formation' is null and jsonb_array_length(v_team->'players') = 0, format('no team yet: %s', v_team);
  assert v_team->>'ownerName' = 'Ann Viewer', 'still names the owner';

  -- The summary for the Profile row: every format, with how many starters.
  perform tests.act_as(b);
  v_list := public.get_dream_team_summary(a);
  perform tests.act_as_postgres();
  assert jsonb_array_length(v_list) = 5, format('five formats: %s', v_list);
  assert (select (e->>'starters')::int from jsonb_array_elements(v_list) e where (e->>'format')::int = 7) = 2, 'two starters in 7s';
  assert (select (e->>'saved')::boolean from jsonb_array_elements(v_list) e where (e->>'format')::int = 7), '7s saved';
  assert not (select (e->>'saved')::boolean from jsonb_array_elements(v_list) e where (e->>'format')::int = 11), '11s not saved';

  -- A5: a minor's team shows their first name only, no username; the minor can't share a link.
  perform tests.act_as(b);
  v_team := public.get_dream_team(m, 5);
  perform tests.act_as_postgres();
  assert v_team->>'ownerName' = 'Mia', format('a minor''s first name only: %s', v_team);
  assert v_team->>'ownerUsername' is null, 'no username for a minor';
  perform tests.act_as(m);
  v_team := public.get_dream_team(m, 5);
  perform tests.act_as_postgres();
  assert (v_team->>'mine')::boolean, 'the minor''s own team';
  assert not (v_team->>'canShareLink')::boolean, 'a minor shares the image only';
  assert v_team->>'ownerName' = 'Mia Minor', 'their own full name';

  -- By username, for futty.app/p/<username>/dream/<n>.
  perform tests.act_as(b);
  v_team := public.get_dream_team_by_username('AnnViewer', 7);
  perform tests.act_as_postgres();
  assert v_team->>'ownerId' = a::text, format('by username: %s', v_team);
  perform tests.act_as(b);
  v_team := public.get_dream_team_by_username('miaminor', 5);
  perform tests.act_as_postgres();
  assert v_team is null, 'an adult can''t open a minor''s team by username';
  perform tests.act_as(b);
  v_team := public.get_dream_team_by_username('nobody-here', 5);
  perform tests.act_as_postgres();
  assert v_team is null, 'unknown username';

  -- A bad format reads as an error.
  v_error := tests.dt_as(b, format('select public.get_dream_team(%L, 8)', a));
  assert v_error like '%invalid_format%', format('read 8-a-side: %s', v_error);

  -- Anon reads nothing.
  v_error := tests.dt_as(null, format('select public.get_dream_team(%L, 7)', a));
  assert v_error like '%permission denied%', format('anon get: %s', v_error);
  v_error := tests.dt_as(null, 'select count(*) from public.dream_teams');
  assert v_error like '%permission denied%', format('anon table: %s', v_error);

  -- A block either way hides the team, in the function and the tables.
  insert into public.blocked_users (blocker_id, blocked_id) values (a, b);
  v_error := tests.dt_as(b, format('select public.get_dream_team(%L, 7)', a));
  assert v_error like '%blocked%', format('blocked reader: %s', v_error);
  v_error := tests.dt_as(a, format('select public.get_dream_team(%L, 5)', b));
  assert v_error like '%blocked%', format('blocker reading the blocked: %s', v_error);
  v_error := tests.dt_as(b, format('select public.get_dream_team_summary(%L)', a));
  assert v_error like '%blocked%', format('blocked summary: %s', v_error);
  perform tests.act_as(b);
  assert not exists (select 1 from public.dream_teams where owner_id = a), 'blocked: no team rows';
  assert not exists (select 1 from public.dream_team_players p join public.dream_teams t on t.id = p.dream_team_id
                     where t.owner_id = a), 'blocked: no player rows';
  perform tests.act_as_postgres();
  perform tests.act_as(b);
  v_team := public.get_dream_team_by_username('annviewer', 7);
  perform tests.act_as_postgres();
  assert v_team is null, 'blocked: by username too';
end;
$$;

-- ---- A deleted account's team is gone ----------------------------------------------
do $$
declare
  a uuid := tests.dt_user('dt-gone@futty.test', '1990-01-01', 'Gone Player', 'goneplayer');
  b uuid := tests.dt_user('dt-gone-viewer@futty.test', '1990-01-01', 'Viv Viewer', 'vivviewer');
  v_team jsonb;
begin
  perform tests.act_as(a);
  perform public.save_dream_team(5, '1-2-1', '{"S1":"Q9001"}'::jsonb);
  perform tests.act_as_postgres();
  update auth.users set deleted_at = now() where id = a;
  perform tests.act_as(b);
  v_team := public.get_dream_team(a, 5);
  perform tests.act_as_postgres();
  assert v_team is null, format('deleted account: %s', v_team);
end;
$$;

rollback;
