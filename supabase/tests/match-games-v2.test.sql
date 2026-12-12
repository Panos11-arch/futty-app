-- Futty Games v2 (decided by Panos, 30 November 2026).
-- 1. The daily games only pick footballers whose career started in
--    app_rules.games_min_career_start (1970) or later; the dream team search
--    isn't filtered.
-- 2. footballers.country_code and display_name ("Ronaldo (Brazil)" when two
--    share a name); clubs' short names and colours; the app's board and
--    clues carry them.
-- 3. The Grid for two: a new board each game with at least 3 right answers
--    in every square; the server checks every answer (right, wrong, used
--    twice); the bot's answers are right answers; nothing reaches the daily
--    plays, leaderboard, streak or lives.
begin;

create function tests.gv_footballer(p_id text, p_name text, p_nation_id text, p_nation text, p_code text,
                                    p_position text, p_from integer, p_fame integer)
returns jsonb
language sql
as $$
  select jsonb_build_object('id', p_id, 'name', p_name, 'nationalityId', p_nation_id, 'nationalityName', p_nation,
    'countryCode', p_code, 'position', p_position, 'birthYear', p_from - 18, 'activeFrom', p_from,
    'activeTo', p_from + 12, 'fame', p_fame, 'shirtColours', jsonb_build_array('#AA151B'));
$$;

-- A footballer's clubs: Alpha, Beta and Gamma.
create function tests.gv_abg(p_id text)
returns jsonb
language sql
as $$
  select jsonb_build_object('footballerId', p_id, 'clubs', jsonb_build_array(
    jsonb_build_object('clubId', 'Q8001', 'name', 'Alpha Club de Fútbol', 'from', 1990, 'to', 1992),
    jsonb_build_object('clubId', 'Q8002', 'name', 'Beta FC', 'from', 1993, 'to', 1995),
    jsonb_build_object('clubId', 'Q8003', 'name', 'Gamma FC', 'from', 1996, 'to', 1998)));
$$;

create function tests.gv_board(p_cols text[])
returns jsonb
language sql
as $$
  select jsonb_build_object(
    'rows', jsonb_build_array(
      jsonb_build_object('kind', 'club', 'id', 'Q8001', 'name', 'Alpha Club de Fútbol'),
      jsonb_build_object('kind', 'club', 'id', 'Q8002', 'name', 'Beta FC'),
      jsonb_build_object('kind', 'club', 'id', 'Q8003', 'name', 'Gamma FC')),
    'cols', (select jsonb_agg(jsonb_build_object('kind', 'nation', 'id', c,
                                'name', case c when 'Q29' then 'Spain' when 'Q142' then 'France'
                                               when 'Q155' then 'Brazil' else 'England' end) order by o)
             from unnest(p_cols) with ordinality u(c, o)));
$$;

create function tests.gv_user(p_email text)
returns uuid
language sql
as $$
  select tests.create_user(p_email, jsonb_build_object('date_of_birth', '1995-05-05', 'full_name', 'Test Player'));
$$;

-- p_sql's jsonb result as p_user (null: anon).
create function tests.gv_as(p_user uuid, p_sql text)
returns jsonb
language plpgsql
as $$
declare
  v_result jsonb;
begin
  perform tests.act_as(p_user);
  execute p_sql into v_result;
  perform tests.act_as_postgres();
  return v_result;
end;
$$;

create function tests.gv_error(p_user uuid, p_sql text)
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

-- Fixtures, only this test's. Every footballer played for Alpha, Beta and
-- Gamma (Q8001..Q8003).
--   Spain   Q9101..Q9103  careers from 1990 (ES)
--   France  Q9201..Q9203  from 1990 (FR)
--   England Q9401..Q9403  from 1990 (GB-ENG)
--   Brazil  Q9301 from exactly 1970, Q9302 from 1990, Q9303 Old Brazil from
--           1968 (BR): only 2 modern answers per Brazil square.
--   Q9501 and Q9502 both "Ronaldo" (Brazil, Portugal).
do $$
begin
  delete from public.grid_duo_games;
  delete from public.game_plays;
  delete from public.daily_puzzles;
  delete from public.footballers;
  update public.app_rules set games_reward_lives_per_day = 0;
  perform tests.act_as_service_role();
  perform public.import_footballers((
    select jsonb_agg(tests.gv_footballer('Q9' || n || '0' || i, c || ' ' || i, id, c, code, 'MID', 1990, 500 - n * 10 - i))
    from (values (1, 'Spain', 'Q29', 'es'), (2, 'France', 'Q142', 'FR'), (4, 'England', 'Q21', 'GB-ENG')) v(n, c, id, code),
         generate_series(1, 3) i));
  perform public.import_footballers(jsonb_build_array(
    tests.gv_footballer('Q9301', 'New Brazil', 'Q155', 'Brazil', 'BR', 'FWD', 1970, 300),
    tests.gv_footballer('Q9302', 'Brazil 2', 'Q155', 'Brazil', 'BR', 'FWD', 1990, 290),
    tests.gv_footballer('Q9303', 'Old Brazil', 'Q155', 'Brazil', 'BR', 'FWD', 1968, 990),
    tests.gv_footballer('Q9501', 'Ronaldo', 'Q155', 'Brazil', 'BR', 'FWD', 1993, 100),
    tests.gv_footballer('Q9502', 'Rónaldo', 'Q45', 'Portugal', 'PT', 'FWD', 2002, 100)));
  perform public.import_footballer_clubs((
    select jsonb_agg(tests.gv_abg(f.id)) from public.footballers f where f.id not in ('Q9501', 'Q9502')));
  perform public.import_clubs(jsonb_build_array(
    jsonb_build_object('clubId', 'Q8001', 'shortName', 'Alpha', 'colours', jsonb_build_array('#ffffff', '#00529f')),
    jsonb_build_object('clubId', 'Q8002', 'shortName', 'Beta', 'colours', jsonb_build_array())));
  perform tests.act_as_postgres();
  assert (select count(*) from public.footballers) = 14, 'fixtures loaded';
  assert (select games_min_career_start from public.app_rules) = 1970, 'the setting is 1970';
end;
$$;

-- ---- 2. The new columns ------------------------------------------------------------
do $$
declare
  v_json jsonb;
begin
  assert (select country_code from public.footballers where id = 'Q9101') = 'ES', 'country code, upper case';
  assert (select country_code from public.footballers where id = 'Q9401') = 'GB-ENG', 'England';
  assert (select display_name from public.footballers where id = 'Q9101') = 'Spain 1', 'a unique name as it is';
  assert (select display_name from public.footballers where id = 'Q9501') = 'Ronaldo (Brazil)', 'shared name: Brazil';
  assert (select display_name from public.footballers where id = 'Q9502') = 'Rónaldo (Portugal)', 'shared name, accents ignored';
  select public.footballer_json(f) into v_json from public.footballers f where f.id = 'Q9501';
  assert v_json->>'displayName' = 'Ronaldo (Brazil)' and v_json->>'name' = 'Ronaldo' and v_json->>'countryCode' = 'BR',
    'footballer_json: displayName and countryCode';

  -- A re-import keeps them true.
  perform tests.act_as_service_role();
  perform public.import_footballers(jsonb_build_array(
    tests.gv_footballer('Q9502', 'Cristiano', 'Q45', 'Portugal', 'PT', 'FWD', 2002, 100)));
  perform tests.act_as_postgres();
  assert (select display_name from public.footballers where id = 'Q9501') = 'Ronaldo', 'no longer shared';

  assert tests.error_of($q$ insert into public.footballers (id, name, position, search_text, country_code)
                            values ('Q9999', 'X', 'MID', 'x', 'spain') $q$) like '%footballers_country_code%',
    'a code lib/flags can''t read is refused';

  -- Clubs.
  assert (select short_name from public.clubs where id = 'Q8001') = 'Alpha', 'short name';
  assert (select colours from public.clubs where id = 'Q8001') = array['#FFFFFF', '#00529F'], 'colours, upper case';
  assert tests.error_of($q$ insert into public.clubs (id, short_name, colours)
                            values ('Q8009', 'Three', array['#000000', '#111111', '#222222']) $q$) like '%clubs_colours%',
    'two colours at most';
  assert tests.error_as(tests.gv_user('gv-clubs@example.com'),
    $q$ select public.import_clubs('[]'::jsonb) $q$) like '%permission denied%', 'only the import writes clubs';
end;
$$;

-- ---- 1. Modern players ---------------------------------------------------------------
do $$
declare
  v_day date := current_date;
  v_board jsonb;
begin
  update public.app_rules set games_no_repeat_days = 60;

  -- Guess the player: 13 modern footballers, 13 days, each once; never Old Brazil.
  for i in 0..12 loop
    perform public.games_ensure_puzzle('guess_player', v_day + i);
  end loop;
  assert not exists (select 1 from public.daily_puzzles where game_id = 'guess_player' and footballer_id = 'Q9303'),
    'a 1968 career is left out';
  assert exists (select 1 from public.daily_puzzles where game_id = 'guess_player' and footballer_id = 'Q9301'),
    'a 1970 career is in';
  assert (select count(distinct footballer_id) from public.daily_puzzles where game_id = 'guess_player') = 13,
    'all 13 modern footballers';

  -- Career path too (every footballer here has 3 clubs).
  for i in 0..11 loop
    perform public.games_ensure_puzzle('career_path', v_day + i);
  end loop;
  assert not exists (select 1 from public.daily_puzzles where game_id = 'career_path' and footballer_id = 'Q9303'),
    'Career path: a 1968 career is left out';

  -- The setting is respected: from 1965, Old Brazil is in.
  delete from public.daily_puzzles where game_id = 'guess_player';
  update public.app_rules set games_min_career_start = 1965;
  for i in 0..13 loop
    perform public.games_ensure_puzzle('guess_player', v_day + i);
  end loop;
  assert exists (select 1 from public.daily_puzzles where game_id = 'guess_player' and footballer_id = 'Q9303'),
    'from 1965, a 1968 career is in';
  -- From 2005, nobody here: no puzzle.
  delete from public.daily_puzzles where game_id = 'guess_player';
  update public.app_rules set games_min_career_start = 2005;
  assert public.games_ensure_puzzle('guess_player', v_day) is null, 'from 2005: no footballer, no puzzle';
  update public.app_rules set games_min_career_start = 1970;

  -- Grid: Brazil squares have 2 modern answers (Old Brazil doesn't count).
  assert public.games_grid_min_answers(tests.gv_board(array['Q29', 'Q142', 'Q21'])) = 3, '3 answers a square';
  assert public.games_grid_min_answers(tests.gv_board(array['Q29', 'Q142', 'Q155'])) = 2, 'Brazil: 2 modern answers';
  update public.app_rules set games_min_career_start = 1965;
  assert public.games_grid_min_answers(tests.gv_board(array['Q29', 'Q142', 'Q155'])) = 3, 'from 1965: Old Brazil counts';
  update public.app_rules set games_min_career_start = 1970;

  -- Quiz: never about or offering Old Brazil.
  update public.app_rules set games_quiz_questions = 4;
  for i in 1..5 loop
    v_board := public.games_make_quiz();
    assert v_board is not null, 'a quiz';
    assert v_board::text not like '%Old Brazil%', 'the quiz leaves out a 1968 career';
  end loop;
end;
$$;

-- ---- 2. The board and the clues carry badges and flags ------------------------------
do $$
declare
  v_cats jsonb := public.games_grid_categories_json(tests.gv_board(array['Q29', 'Q21', 'Q155'])->'rows');
  v_cols jsonb := public.games_grid_categories_json(tests.gv_board(array['Q29', 'Q21', 'Q155'])->'cols');
  v_clue jsonb;
begin
  assert v_cats->0->>'shortName' = 'Alpha' and v_cats->0->'colours' = '["#FFFFFF", "#00529F"]'::jsonb,
    'a club: its short name and colours';
  assert v_cats->0->>'name' = 'Alpha Club de Fútbol', 'the full name stays';
  assert v_cats->1->>'shortName' = 'Beta' and v_cats->1->'colours' = '[]'::jsonb, 'no colours: none';
  assert v_cats->2->>'shortName' = 'Gamma FC', 'no short name from the import: the name';
  assert v_cols->0->>'code' = 'ES' and v_cols->1->>'code' = 'GB-ENG' and v_cols->2->>'code' = 'BR', 'a nation: its flag';

  v_clue := public.games_clue_json('career_path', 'Q9101',
    '{"kind": "club", "value": {"name": "Alpha Club de Fútbol", "from": 1990, "to": 1992}}'::jsonb);
  assert v_clue->'value'->>'clubId' = 'Q8001' and v_clue->'value'->>'shortName' = 'Alpha'
    and v_clue->'value'->'colours' = '["#FFFFFF", "#00529F"]'::jsonb and v_clue->'value'->>'from' = '1990',
    'Career path: a club''s badge';
  v_clue := public.games_clue_json('guess_player', 'Q9101', '{"kind": "born", "value": 1972}'::jsonb);
  assert v_clue = '{"kind": "born", "value": 1972}'::jsonb, 'other clues as they are';
end;
$$;

-- ---- 3. The Grid for two --------------------------------------------------------------
do $$
declare
  v_me uuid := tests.gv_user('gv-me@example.com');
  v_other uuid := tests.gv_user('gv-other@example.com');
  v_game jsonb;
  v_id text;
  v_result jsonb;
  v_board jsonb;
begin
  -- Who may start, and how.
  assert tests.gv_error(null, $q$ select public.grid_duo_start('friend') $q$) like '%permission denied%', 'not signed in';
  assert tests.gv_error(v_me, $q$ select public.grid_duo_start('friend', 'beginner') $q$) like '%invalid_mode%', 'a friend has no level';
  assert tests.gv_error(v_me, $q$ select public.grid_duo_start('bot') $q$) like '%invalid_mode%', 'the bot needs a level';
  assert tests.gv_error(v_me, $q$ select public.grid_duo_start('bot', 'expert') $q$) like '%invalid_mode%', 'three levels';

  -- A new random board each game: at least 3 right answers a square (never Brazil here).
  for i in 1..5 loop
    v_game := tests.gv_as(v_me, $q$ select public.grid_duo_start('bot', 'medium') $q$);
    v_board := (select board from public.grid_duo_games where id = (v_game->>'gameId')::uuid);
    assert public.games_grid_min_answers(v_board) >= 3, 'every square has 3 right answers';
    assert v_board::text not like '%Q155%', 'Brazil (2 modern answers) never makes the board';
    assert v_game->'rows'->0 ? 'shortName' and jsonb_array_length(v_game->'cells') = 9, 'the app''s board';
    assert v_game->>'mode' = 'bot' and v_game->>'level' = 'medium', 'mode and level';
  end loop;
  assert (select count(*) from public.grid_duo_games where profile_id = v_me) = 5, 'a game each time';

  -- The seed's queued board, used once.
  insert into public.grid_duo_next_boards (profile_id, board) values (v_me, tests.gv_board(array['Q29', 'Q142', 'Q155']));
  v_game := tests.gv_as(v_me, $q$ select public.grid_duo_start('friend') $q$);
  v_id := v_game->>'gameId';
  assert v_game->'cols'->2->>'id' = 'Q155' and v_game->'cols'->2->>'code' = 'BR', 'the queued board';
  assert not exists (select 1 from public.grid_duo_next_boards where profile_id = v_me), 'used once';
  assert v_game->'cells' = '[null, null, null, null, null, null, null, null, null]'::jsonb
    and v_game->>'level' is null, 'an empty board, no level';

  -- Right: Alpha × Spain.
  v_result := tests.gv_as(v_me, format($q$ select public.grid_duo_answer(%L, 0, 'Q9101', 'x') $q$, v_id));
  assert (v_result->>'right')::boolean and v_result->>'reason' is null, 'a right answer';
  assert v_result->'game'->'cells'->0->>'id' = 'Q9101' and v_result->'game'->'marks'->>0 = 'x', 'the square takes it';
  assert v_result->'footballer'->>'displayName' = 'Spain 1', 'the footballer named';
  -- Wrong: a Spaniard for Alpha × France.
  v_result := tests.gv_as(v_me, format($q$ select public.grid_duo_answer(%L, 1, 'Q9102', 'o') $q$, v_id));
  assert not (v_result->>'right')::boolean and v_result->>'reason' = 'wrong', 'a wrong answer';
  assert v_result->'game'->'cells'->1 = 'null'::jsonb, 'the square stays empty';
  -- Used twice: Spain 1 fits Beta × Spain too, but he's on the board.
  -- Re-check (12 December): refused with name_on_board, the board unchanged.
  assert tests.gv_error(v_me, format($q$ select public.grid_duo_answer(%L, 3, 'Q9101', 'o') $q$, v_id))
    like '%name_on_board%', 'a footballer once a game';
  assert (select cells[4] from public.grid_duo_games where id = v_id::uuid) is null, 'nothing placed';
  -- Anyone who really fits counts (decided by Panos, 30 November): Old Brazil.
  v_result := tests.gv_as(v_me, format($q$ select public.grid_duo_answer(%L, 2, 'Q9303', 'o') $q$, v_id));
  assert (v_result->>'right')::boolean, 'a 1968 career that fits is right';

  -- Refused.
  assert tests.gv_error(v_me, format($q$ select public.grid_duo_answer(%L, 0, 'Q9201', 'o') $q$, v_id)) like '%square_filled%', 'a filled square';
  assert tests.gv_error(v_me, format($q$ select public.grid_duo_answer(%L, 9, 'Q9201', 'o') $q$, v_id)) like '%invalid_square%', 'squares 0..8';
  assert tests.gv_error(v_me, format($q$ select public.grid_duo_answer(%L, 4, 'Q9201', 'z') $q$, v_id)) like '%invalid_mark%', 'x or o';
  assert tests.gv_error(v_me, format($q$ select public.grid_duo_answer(%L, 4, 'Q1', 'o') $q$, v_id)) like '%unknown_footballer%', 'a real footballer';
  assert tests.gv_error(v_other, format($q$ select public.grid_duo_answer(%L, 4, 'Q9201', 'o') $q$, v_id)) like '%game_not_found%', 'another player''s game';
  assert tests.gv_error(v_me, format($q$ select public.grid_duo_bot_answer(%L, 4, 'o') $q$, v_id)) like '%not_bot_game%', 'no bot when playing a friend';

  -- The bot: a right, unused, modern answer.
  insert into public.grid_duo_next_boards (profile_id, board) values (v_me, tests.gv_board(array['Q29', 'Q142', 'Q155']));
  v_id := tests.gv_as(v_me, $q$ select public.grid_duo_start('bot', 'advanced') $q$)->>'gameId';
  perform tests.gv_as(v_me, format($q$ select public.grid_duo_answer(%L, 2, 'Q9301', 'x') $q$, v_id));
  v_result := tests.gv_as(v_me, format($q$ select public.grid_duo_bot_answer(%L, 5, 'o') $q$, v_id));
  assert v_result->'footballer'->>'id' = 'Q9302', 'Beta × Brazil: the only modern answer left (not Old Brazil)';
  assert v_result->'game'->'marks'->>5 = 'o', 'the bot''s mark';
  assert tests.gv_error(v_me, format($q$ select public.grid_duo_bot_answer(%L, 8, 'o') $q$, v_id)) like '%no_answer%',
    'Gamma × Brazil: no modern answer left';
  v_result := tests.gv_as(v_me, format($q$ select public.grid_duo_bot_answer(%L, 0, 'o') $q$, v_id));
  assert v_result->'footballer'->>'id' in ('Q9101', 'Q9102', 'Q9103'), 'Alpha × Spain: a Spaniard';

  -- Nothing counted: no daily play, no streak, no leaderboard points.
  assert not exists (select 1 from public.game_plays where profile_id = v_me), 'no daily play';
  assert public.games_streak_for(v_me, now()) = 0, 'no streak';
  assert (public.games_today_for(v_me, now())->>'playedToday')::boolean = false, 'not played today';

  -- The tables are the functions' only.
  assert tests.gv_error(v_me, $q$ select count(*) from public.grid_duo_games $q$) like '%permission denied%', 'games hidden';
  assert tests.gv_error(v_me, $q$ select count(*) from public.grid_duo_next_boards $q$) like '%permission denied%', 'queued boards hidden';
  assert tests.gv_error(v_me, $q$ select count(*) from public.clubs $q$) like '%permission denied%', 'clubs hidden';
  assert tests.gv_error(v_me, format($q$ select public.grid_duo_start_for(%L, 'friend', null) $q$, v_me)) like '%permission denied%', 'internal: start';
  assert tests.gv_error(v_me, $q$ select public.games_make_grid_board(3) $q$) like '%permission denied%', 'internal: boards';
end;
$$;

-- ---- The dream team search isn't filtered -----------------------------------------------
do $$
begin
  assert exists (select 1 from public.search_footballers('Old Brazil') r where r->>'id' = 'Q9303'),
    'an all-time XI still has everyone';
end;
$$;

-- ---- The Quiz names clubs by their short name, as the Grid -------------------------
-- (decided by Panos, 30 November). Spain 1 also played for Delta (short
-- "Delta"), Epsilon FC (no short name) and Zeta (short "Zeta"), so "played
-- for?" and "first club?" questions can be made.
do $$
declare
  v_board jsonb;
  v_names text[] := '{}';
begin
  perform tests.act_as_service_role();
  perform public.import_footballer_clubs(jsonb_build_array(jsonb_build_object('footballerId', 'Q9101', 'clubs', jsonb_build_array(
    jsonb_build_object('clubId', 'Q8001', 'name', 'Alpha Club de Fútbol', 'from', 1990, 'to', 1992),
    jsonb_build_object('clubId', 'Q8002', 'name', 'Beta FC', 'from', 1993, 'to', 1995),
    jsonb_build_object('clubId', 'Q8003', 'name', 'Gamma FC', 'from', 1996, 'to', 1998),
    jsonb_build_object('clubId', 'Q8004', 'name', 'Delta Fútbol Club', 'from', 1999, 'to', 2000),
    jsonb_build_object('clubId', 'Q8005', 'name', 'Epsilon FC', 'from', 2001, 'to', 2002),
    jsonb_build_object('clubId', 'Q8006', 'name', 'Zeta Club de Fútbol', 'from', 2003, 'to', 2004)))));
  perform public.import_clubs(jsonb_build_array(
    jsonb_build_object('clubId', 'Q8004', 'shortName', 'Delta'),
    jsonb_build_object('clubId', 'Q8006', 'shortName', 'Zeta')));
  perform tests.act_as_postgres();

  assert public.games_club_name('Q8001', 'Alpha Club de Fútbol') = 'Alpha', 'a short name';
  assert public.games_club_name('Q8005', 'Epsilon FC') = 'Epsilon FC', 'none: the full name';

  update public.app_rules set games_quiz_questions = 4;
  for i in 1..40 loop
    v_board := public.games_make_quiz();
    v_names := v_names || array(
      select o from jsonb_array_elements(v_board->'questions') q, jsonb_array_elements_text(q->'options') o
      where q->>'kind' in ('club', 'first_club'));
  end loop;
  assert 'Alpha' = any (v_names), 'clubs in options and answers by their short name';
  assert not ('Alpha Club de Fútbol' = any (v_names) or 'Delta Fútbol Club' = any (v_names)
              or 'Zeta Club de Fútbol' = any (v_names)), 'never the full name of a club that has a short one';
  assert (select bool_and(n in ('Alpha', 'Beta', 'Gamma FC', 'Delta', 'Epsilon FC', 'Zeta')) from unnest(v_names) n),
    'a club without a short name keeps its name';
  -- Each question's options are different, and the right one is one of them.
  assert not exists (
    select 1 from jsonb_array_elements((select public.games_make_quiz())->'questions') q
    where (select count(distinct o) from jsonb_array_elements_text(q->'options') o) <> 4),
    'four different options';
end;
$$;

select 'games v2 passed' as result;

rollback;
