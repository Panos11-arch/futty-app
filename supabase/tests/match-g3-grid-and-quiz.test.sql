-- G3: Grid and Quiz (decided by Dimitris, 29 November 2026).
-- Grid: rows 3 clubs, columns 3 nations (at most one a position); a
-- footballer fits a square when they fit its row and column; each footballer
-- once; a wrong or repeated footballer costs a life; 9 filled = won. A board
-- is stored only when every square has an answer and 9 different footballers
-- can fill it ('impossible_grid' otherwise).
-- Quiz: 10 questions, 4 options, only facts from the data; a wrong answer
-- costs a life; score = right answers.
begin;

create function tests.g3_as(p_user uuid, p_sql text)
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

create function tests.g3_sr(p_sql text)
returns text
language plpgsql
as $$
declare
  v_error text;
begin
  perform tests.act_as_service_role();
  v_error := tests.error_of(p_sql);
  perform tests.act_as_postgres();
  return v_error;
end;
$$;

create function tests.g3_json(p_sql text)
returns jsonb
language plpgsql
as $$
declare
  v_result jsonb;
begin
  perform tests.act_as_service_role();
  execute p_sql into v_result;
  perform tests.act_as_postgres();
  return v_result;
end;
$$;

create function tests.g3_user(p_email text)
returns uuid
language sql
as $$
  select tests.create_user(p_email, jsonb_build_object('date_of_birth', '1995-05-05', 'full_name', 'Test Player'));
$$;

create function tests.g3_club(p_id text, p_name text)
returns jsonb
language sql
as $$ select jsonb_build_object('kind', 'club', 'id', p_id, 'name', p_name) $$;

create function tests.g3_nation(p_id text, p_name text)
returns jsonb
language sql
as $$ select jsonb_build_object('kind', 'nation', 'id', p_id, 'name', p_name) $$;

-- Rows Alpha, Beta, Gamma; columns Spain, France, Brazil.
create function tests.g3_board()
returns jsonb
language sql
as $$
  select jsonb_build_object(
    'rows', jsonb_build_array(tests.g3_club('Q7001', 'Alpha FC'), tests.g3_club('Q7002', 'Beta FC'), tests.g3_club('Q7003', 'Gamma FC')),
    'cols', jsonb_build_array(tests.g3_nation('Q29', 'Spain'), tests.g3_nation('Q142', 'France'), tests.g3_nation('Q155', 'Brazil')));
$$;

-- Ten position questions; question i's answer is option i % 4.
create function tests.g3_quiz_board()
returns jsonb
language sql
as $$
  select jsonb_build_object('questions', jsonb_agg(jsonb_build_object(
      'kind', 'position', 'subject', jsonb_build_object('name', 'Subject ' || i),
      'options', jsonb_build_array('GK', 'DEF', 'MID', 'FWD'), 'answer', i % 4) order by i))
  from generate_series(0, 9) i;
$$;

create function tests.g3_footballer(p_id text, p_name text, p_nation_id text, p_nation text, p_position text, p_born integer, p_fame integer)
returns jsonb
language sql
as $$
  select jsonb_build_object('id', p_id, 'name', p_name, 'nationalityId', p_nation_id, 'nationalityName', p_nation,
    'position', p_position, 'birthYear', p_born, 'activeFrom', p_born + 18, 'activeTo', p_born + 33,
    'fame', p_fame, 'shirtColours', jsonb_build_array('#AA151B'));
$$;

-- Fixtures, only this test's:
--   Q95kj  one footballer per club k (Alpha, Beta, Gamma) and nation j
--          (Spain GK, France MID, Brazil FWD), who also played for Delta.
--   Q9599  Star Man: Spain, DEF, played for Alpha, Beta and Gamma.
--   Q9541  England, Delta only.
--   Q96kj  Epsilon, Zeta, Eta (clubs 5..7): France and Brazil one each, and
--          Q9601 the only Portugal player, at all three (a square each, one
--          footballer: no board can use Portugal with those clubs).
do $$
begin
  delete from public.game_plays;
  delete from public.daily_puzzles;
  delete from public.footballers;
  -- G1 and G2 have their own tests.
  update public.games set active = false where id in ('guess_player', 'career_path');
  -- No reward videos here: a lost play shows its answer at once (G4b has its own tests).
  update public.app_rules set games_reward_lives_per_day = 0;
  perform tests.act_as_service_role();
  perform public.import_footballers((
    select jsonb_agg(tests.g3_footballer('Q95' || k || j, 'Player ' || k || '-' || j,
      (array['Q29', 'Q142', 'Q155'])[j], (array['Spain', 'France', 'Brazil'])[j],
      (array['GK', 'MID', 'FWD'])[j], 1980 + k * 3 + j, 500 - k * 10 - j))
    from generate_series(1, 3) k, generate_series(1, 3) j));
  perform public.import_footballers(jsonb_build_array(
    tests.g3_footballer('Q9599', 'Star Man', 'Q29', 'Spain', 'DEF', 1990, 900),
    tests.g3_footballer('Q9541', 'English Rose', 'Q21', 'England', 'MID', 1992, 300),
    tests.g3_footballer('Q9601', 'Lone Luso', 'Q45', 'Portugal', 'FWD', 1985, 200),
    tests.g3_footballer('Q9612', 'Epsilon France', 'Q142', 'France', 'MID', 1986, 190),
    tests.g3_footballer('Q9613', 'Epsilon Brazil', 'Q155', 'Brazil', 'FWD', 1987, 180),
    tests.g3_footballer('Q9622', 'Zeta France', 'Q142', 'France', 'MID', 1988, 170),
    tests.g3_footballer('Q9623', 'Zeta Brazil', 'Q155', 'Brazil', 'FWD', 1989, 160),
    tests.g3_footballer('Q9632', 'Eta France', 'Q142', 'France', 'MID', 1990, 150),
    tests.g3_footballer('Q9633', 'Eta Brazil', 'Q155', 'Brazil', 'FWD', 1991, 140)));
  perform public.import_footballer_clubs((
    select jsonb_agg(jsonb_build_object('footballerId', 'Q95' || k || j, 'clubs', jsonb_build_array(
      jsonb_build_object('clubId', 'Q700' || k, 'name', (array['Alpha FC', 'Beta FC', 'Gamma FC'])[k], 'from', 2000, 'to', 2005),
      jsonb_build_object('clubId', 'Q7004', 'name', 'Delta FC', 'from', 2006, 'to', 2010))))
    from generate_series(1, 3) k, generate_series(1, 3) j));
  perform public.import_footballer_clubs(jsonb_build_array(
    jsonb_build_object('footballerId', 'Q9599', 'clubs', jsonb_build_array(
      jsonb_build_object('clubId', 'Q7001', 'name', 'Alpha FC', 'from', 2008, 'to', 2010),
      jsonb_build_object('clubId', 'Q7002', 'name', 'Beta FC', 'from', 2011, 'to', 2013),
      jsonb_build_object('clubId', 'Q7003', 'name', 'Gamma FC', 'from', 2014, 'to', 2016))),
    jsonb_build_object('footballerId', 'Q9541', 'clubs', jsonb_build_array(
      jsonb_build_object('clubId', 'Q7004', 'name', 'Delta FC', 'from', 2010, 'to', 2020))),
    jsonb_build_object('footballerId', 'Q9601', 'clubs', jsonb_build_array(
      jsonb_build_object('clubId', 'Q7005', 'name', 'Epsilon FC', 'from', 2004, 'to', 2006),
      jsonb_build_object('clubId', 'Q7006', 'name', 'Zeta FC', 'from', 2007, 'to', 2009),
      jsonb_build_object('clubId', 'Q7007', 'name', 'Eta FC', 'from', 2010, 'to', 2012))),
    jsonb_build_object('footballerId', 'Q9612', 'clubs', jsonb_build_array(jsonb_build_object('clubId', 'Q7005', 'name', 'Epsilon FC'))),
    jsonb_build_object('footballerId', 'Q9613', 'clubs', jsonb_build_array(jsonb_build_object('clubId', 'Q7005', 'name', 'Epsilon FC'))),
    jsonb_build_object('footballerId', 'Q9622', 'clubs', jsonb_build_array(jsonb_build_object('clubId', 'Q7006', 'name', 'Zeta FC'))),
    jsonb_build_object('footballerId', 'Q9623', 'clubs', jsonb_build_array(jsonb_build_object('clubId', 'Q7006', 'name', 'Zeta FC'))),
    jsonb_build_object('footballerId', 'Q9632', 'clubs', jsonb_build_array(jsonb_build_object('clubId', 'Q7007', 'name', 'Eta FC'))),
    jsonb_build_object('footballerId', 'Q9633', 'clubs', jsonb_build_array(jsonb_build_object('clubId', 'Q7007', 'name', 'Eta FC')))));
  perform tests.act_as_postgres();
  assert (select count(*) from public.footballers) = 18, 'fixtures loaded';

  assert exists (select 1 from public.games where id = 'grid' and title = 'Grid'
    and subtitle = 'Club × nation 3×3' and sort_order = 3 and active), 'Grid is on the hub, third';
  assert exists (select 1 from public.games where id = 'quiz' and title = 'Quiz'
    and subtitle = 'Ten questions, four options' and sort_order = 4 and active), 'Quiz is on the hub, fourth';
  assert (select games_quiz_questions from public.app_rules) = 10, '10 questions a quiz';
end;
$$;

-- ---- Grid: which footballer fits a row or column ---------------------------------
do $$
declare
  v_star public.footballers;
  v_rose public.footballers;
begin
  select * into v_star from public.footballers where id = 'Q9599';
  select * into v_rose from public.footballers where id = 'Q9541';
  perform tests.act_as_service_role();
  assert public.games_grid_fits(v_star, tests.g3_club('Q7002', 'Beta FC')), 'any club of the career';
  assert not public.games_grid_fits(v_star, tests.g3_club('Q7004', 'Delta FC')), 'not a club he never played for';
  assert public.games_grid_fits(v_star, tests.g3_nation('Q29', 'Spain')), 'his nation';
  assert not public.games_grid_fits(v_star, tests.g3_nation('Q142', 'France')), 'not another nation';
  assert public.games_grid_fits(v_star, '{"kind": "position", "id": "DEF", "name": "Defender"}'), 'his position';
  assert not public.games_grid_fits(v_rose, '{"kind": "position", "id": "DEF", "name": "Defender"}'), 'not another position';
  assert not public.games_grid_fits(v_star, '{"kind": "league", "id": "Q1", "name": "Nope"}'), 'an unknown kind fits nobody';
  assert not public.games_grid_fits(v_star, null), 'no category fits nobody';
  perform tests.act_as_postgres();
end;
$$;

-- ---- Grid: validation and impossible boards refused --------------------------------
do $$
declare
  v_board jsonb := tests.g3_board();
  v_error text;
begin
  perform tests.act_as_service_role();
  assert public.games_grid_valid(v_board), 'every square has an answer and 9 different footballers fill it';
  -- A position as one column.
  assert public.games_grid_valid(jsonb_set(v_board, '{cols,2}', '{"kind": "position", "id": "FWD", "name": "Forward"}')),
    'a position column';

  -- A square with no answer: nobody from England played for Alpha.
  assert not public.games_grid_valid(jsonb_set(v_board, '{cols,0}', tests.g3_nation('Q21', 'England'))),
    'a square with no answer';
  -- Every square has an answer, but one footballer is the only answer to three
  -- squares: 9 different footballers can't fill it.
  assert not public.games_grid_valid(jsonb_build_object(
    'rows', jsonb_build_array(tests.g3_club('Q7005', 'Epsilon FC'), tests.g3_club('Q7006', 'Zeta FC'), tests.g3_club('Q7007', 'Eta FC')),
    'cols', jsonb_build_array(tests.g3_nation('Q45', 'Portugal'), tests.g3_nation('Q142', 'France'), tests.g3_nation('Q155', 'Brazil')))),
    'each footballer once: one answer for three squares';
  assert (select count(*) from public.footballer_clubs where club_id in ('Q7005', 'Q7006', 'Q7007')) = 9,
    'fixture: every Epsilon/Zeta/Eta square has exactly one answer';
  -- Defender with Alpha/Beta/Gamma: only Star Man, three times.
  assert not public.games_grid_valid(jsonb_set(v_board, '{cols,2}', '{"kind": "position", "id": "DEF", "name": "Defender"}')),
    'a position column only one footballer can fill';

  -- Shape: 3 different clubs as rows, 3 different nations (≤1 position) as columns.
  assert not public.games_grid_valid(null), 'no board';
  assert not public.games_grid_valid('{}'), 'empty board';
  assert not public.games_grid_valid(jsonb_set(v_board, '{rows}', (v_board->'rows') - 2)), 'two rows';
  assert not public.games_grid_valid(jsonb_set(v_board, '{rows,2}', tests.g3_club('Q7001', 'Alpha FC'))), 'a club twice';
  assert not public.games_grid_valid(jsonb_set(v_board, '{cols,2}', tests.g3_nation('Q29', 'Spain'))), 'a nation twice';
  assert not public.games_grid_valid(jsonb_set(v_board, '{rows,0}', tests.g3_nation('Q29', 'Spain'))), 'a nation as a row';
  assert not public.games_grid_valid(jsonb_set(v_board, '{cols,0}', tests.g3_club('Q7004', 'Delta FC'))), 'a club as a column';
  assert not public.games_grid_valid(jsonb_set(jsonb_set(v_board,
    '{cols,1}', '{"kind": "position", "id": "MID", "name": "Midfielder"}'),
    '{cols,2}', '{"kind": "position", "id": "FWD", "name": "Forward"}')), 'two position columns';
  assert not public.games_grid_valid(jsonb_set(v_board, '{rows,0,name}', '""')), 'a club with no name';
  perform tests.act_as_postgres();

  -- The database refuses an impossible board, whoever writes it.
  v_error := tests.error_of(format($q$insert into public.daily_puzzles (game_id, day, board) values ('grid', '2027-03-01', %L)$q$,
    jsonb_set(v_board, '{cols,0}', tests.g3_nation('Q21', 'England'))));
  assert v_error = 'impossible_grid', format('impossible board stored: %s', v_error);
  v_error := tests.g3_sr(format($q$insert into public.daily_puzzles (game_id, day, board) values ('grid', '2027-03-01', %L)$q$,
    jsonb_set(v_board, '{cols,0}', tests.g3_nation('Q21', 'England'))));
  assert v_error = 'impossible_grid', format('impossible board as service_role: %s', v_error);
  insert into public.daily_puzzles (game_id, day, board) values ('grid', '2027-03-01', v_board);
  v_error := tests.error_of($q$update public.daily_puzzles set board = jsonb_set(board, '{cols,0}', '{"kind": "nation", "id": "Q21", "name": "England"}') where game_id = 'grid' and day = '2027-03-01'$q$);
  assert v_error = 'impossible_grid', format('made impossible later: %s', v_error);
  -- A board with no answer and no footballer is refused for every game.
  v_error := tests.error_of($q$insert into public.daily_puzzles (game_id, day) values ('quiz', '2027-03-01')$q$);
  assert v_error like '%daily_puzzles_answer%', format('a puzzle with nothing: %s', v_error);
  delete from public.daily_puzzles;
end;
$$;

-- ---- Grid: generation ----------------------------------------------------------------
do $$
declare
  v_board jsonb;
  v_day date;
begin
  -- A fixed seed: games_make_grid picks clubs with random(), and only Alpha, Beta,
  -- Gamma and Delta can make a board, so a run could now and then get none.
  -- With this seed every run gets the same boards.
  perform setseed(0.5);
  perform tests.act_as_service_role();
  for i in 1..25 loop
    v_board := public.games_make_grid();
    assert v_board is not null, 'a board from the fixtures';
    assert public.games_grid_valid(v_board), format('a valid board: %s', v_board);
    -- Only Alpha, Beta, Gamma or Delta can make one (Epsilon, Zeta, Eta share only Portugal's one player).
    assert not exists (select 1 from jsonb_array_elements(v_board->'rows') r where r->>'id' in ('Q7005', 'Q7006', 'Q7007')),
      'never the impossible clubs';
    assert (select count(*) from jsonb_array_elements(v_board->'cols') c where c->>'kind' = 'position') <= 1, 'at most one position';
  end loop;

  -- The job makes one a day, through the trigger.
  for v_day in select generate_series('2026-12-01'::date, '2026-12-07'::date, interval '1 day')::date loop
    perform public.games_pick_puzzles(v_day::timestamp at time zone 'Asia/Nicosia', 0);
  end loop;
  perform tests.act_as_postgres();
  assert (select count(*) from public.daily_puzzles where game_id = 'grid' and footballer_id is null) = 7, 'a grid a day';
  assert (select count(*) from public.daily_puzzles where game_id = 'quiz' and footballer_id is null) = 7, 'a quiz a day';

  -- Data that can't make a board: no grid, and the hub hides it.
  delete from public.game_plays;
  delete from public.daily_puzzles;
  delete from public.footballer_clubs where club_id in ('Q7001', 'Q7002', 'Q7003');
  perform tests.act_as_service_role();
  assert public.games_make_grid() is null, 'impossible data: no board';
  assert public.games_ensure_puzzle('grid', '2026-12-08') is null, 'no grid puzzle';
  perform tests.act_as_postgres();
  assert not exists (select 1 from public.daily_puzzles where game_id = 'grid'), 'nothing stored';
  assert tests.g3_sr(format($q$select public.game_start_for(%L, 'grid', '2026-12-08 10:00+02')$q$,
    tests.g3_user('g3-nogrid@futty.test'))) = 'no_puzzle', 'no grid to play';
  raise exception 'rollback_ok';
exception when others then
  if sqlerrm <> 'rollback_ok' then
    raise;
  end if;
end;
$$;

-- ---- Grid: playing --------------------------------------------------------------------
do $$
declare
  p uuid := tests.g3_user('g3-grid@futty.test');
  q uuid := tests.g3_user('g3-grid-lose@futty.test');
  plus uuid := tests.g3_user('g3-grid-plus@futty.test');
  v jsonb;
  v_error text;
  t text := '2026-12-21 10:00+02';
begin
  insert into public.daily_puzzles (game_id, day, board) values ('grid', '2026-12-21', tests.g3_board());

  v := tests.g3_json(format($q$select public.game_start_for(%L, 'grid', %L)$q$, p, t));
  assert v->>'status' = 'playing', 'started';
  -- Futty Games v2 adds each club's short name and colours and each nation's flag.
  assert (select jsonb_agg(r - array['shortName', 'colours'] order by o)
          from jsonb_array_elements(v->'grid'->'rows') with ordinality x(r, o)) = tests.g3_board()->'rows'
     and (select jsonb_agg(c - 'code' order by o)
          from jsonb_array_elements(v->'grid'->'cols') with ordinality x(c, o)) = tests.g3_board()->'cols', 'the board';
  assert jsonb_array_length(v->'grid'->'cells') = 9
    and not exists (select 1 from jsonb_array_elements(v->'grid'->'cells') c where c <> 'null'::jsonb), 'nine empty squares';
  assert (v->'grid'->>'filled')::integer = 0, 'none filled';
  assert v->'grid'->'solutions' = 'null'::jsonb, 'no answers while playing';
  assert v->'quiz' = 'null'::jsonb and v->'answer' = 'null'::jsonb, 'no quiz, no single answer';
  assert (v->>'livesLeft')::integer = 3, '3 lives';

  -- Doesn't fit (France, square 0 is Alpha × Spain): one life gone, nothing placed.
  v := tests.g3_json(format($q$select public.game_grid_guess_for(%L, 0, 'Q9512', %L)$q$, p, t));
  assert (v->>'livesLeft')::integer = 2 and v->'grid'->'cells'->0 = 'null'::jsonb, 'wrong: a life, not placed';
  -- Fits: placed.
  v := tests.g3_json(format($q$select public.game_grid_guess_for(%L, 0, 'Q9599', %L)$q$, p, t));
  assert v->'grid'->'cells'->0->>'id' = 'Q9599' and (v->>'livesLeft')::integer = 2, 'right: placed, no life';
  -- Fits Beta × Spain too, but already on the board: refused, no life
  -- (re-check, Panos 12 December).
  v_error := tests.g3_sr(format($q$select public.game_grid_guess_for(%L, 3, 'Q9599', %L)$q$, p, t));
  assert v_error = 'name_on_board', format('each footballer once: %s', v_error);
  assert (select wrong_guesses from public.game_plays where profile_id = p and game_id = 'grid') = 1
    and (select grid_cells[4] from public.game_plays where profile_id = p and game_id = 'grid') is null,
    'no life, nothing placed';
  -- Refused without a life: a filled square, a square off the board, an unknown footballer.
  v_error := tests.g3_sr(format($q$select public.game_grid_guess_for(%L, 0, 'Q9511', %L)$q$, p, t));
  assert v_error = 'square_filled', format('filled: %s', v_error);
  v_error := tests.g3_sr(format($q$select public.game_grid_guess_for(%L, 9, 'Q9511', %L)$q$, p, t));
  assert v_error = 'invalid_square', format('square 9: %s', v_error);
  v_error := tests.g3_sr(format($q$select public.game_grid_guess_for(%L, null, 'Q9511', %L)$q$, p, t));
  assert v_error = 'invalid_square', format('no square: %s', v_error);
  v_error := tests.g3_sr(format($q$select public.game_grid_guess_for(%L, 1, 'Q1', %L)$q$, p, t));
  assert v_error = 'unknown_footballer', format('unknown: %s', v_error);
  -- Not for Grid: G1's guess and clue.
  v_error := tests.g3_sr(format($q$select public.game_guess_for(%L, 'grid', 'Q9511', %L)$q$, p, t));
  assert v_error = 'wrong_game', format('G1 guess on the grid: %s', v_error);
  v_error := tests.g3_sr(format($q$select public.game_next_clue_for(%L, 'grid', %L)$q$, p, t));
  assert v_error = 'wrong_game', format('next clue on the grid: %s', v_error);
  v := tests.g3_json(format($q$select public.game_state_for(%L, 'grid', %L)$q$, p, t));
  -- One wrong guess; the name on the board cost nothing (re-check, 12 December).
  assert (v->>'livesLeft')::integer = 2, 'refusals cost nothing';

  -- The other eight: won.
  perform tests.g3_json(format($q$select public.game_grid_guess_for(%L, %s, %L, %L)$q$, p, s.sq, s.id, t))
  from (values (1, 'Q9512'), (2, 'Q9513'), (3, 'Q9521'), (4, 'Q9522'), (5, 'Q9523'), (6, 'Q9531'), (7, 'Q9532')) s(sq, id);
  v := tests.g3_json(format($q$select public.game_grid_guess_for(%L, 8, 'Q9533', %L)$q$, p, t));
  assert v->>'status' = 'won', 'all nine: won';
  assert (v->'grid'->>'filled')::integer = 9 and (v->>'livesLeft')::integer = 2, 'nine filled, two lives left';
  assert not exists (select 1 from jsonb_array_elements(v->'grid'->'solutions') s where s <> 'null'::jsonb), 'no empty square to answer';
  v_error := tests.g3_sr(format($q$select public.game_grid_guess_for(%L, 0, 'Q9511', %L)$q$, p, t));
  assert v_error = 'already_played', format('after the end: %s', v_error);
  v := tests.g3_json(format($q$select public.games_today_for(%L, %L)$q$, p, t));
  assert (select g->>'status' from jsonb_array_elements(v->'games') g where g->>'id' = 'grid') = 'won', 'hub: won';
  assert (v->>'streak')::integer = 1, 'a finished grid counts for the streak';

  -- Three wrong: lost; the filled squares stay, and the empty ones get an answer.
  perform tests.g3_json(format($q$select public.game_start_for(%L, 'grid', %L)$q$, q, t));
  perform tests.g3_json(format($q$select public.game_grid_guess_for(%L, 4, 'Q9522', %L)$q$, q, t));
  perform tests.g3_json(format($q$select public.game_grid_guess_for(%L, 0, 'Q9541', %L)$q$, q, t));
  -- A Gamma player for Alpha × Spain: wrong. (Q9522, on the board, would now
  -- be refused at no cost: Android re-check, 12 December.)
  perform tests.g3_json(format($q$select public.game_grid_guess_for(%L, 0, 'Q9531', %L)$q$, q, t));
  v := tests.g3_json(format($q$select public.game_grid_guess_for(%L, 1, 'Q9599', %L)$q$, q, t));
  assert v->>'status' = 'lost' and (v->>'livesLeft')::integer = 0, 'no lives: lost';
  assert v->'grid'->'cells'->4->>'id' = 'Q9522' and (v->'grid'->>'filled')::integer = 1, 'the filled square stays';
  assert v->'grid'->'solutions'->4 = 'null'::jsonb, 'no answer for a filled square';
  assert v->'grid'->'solutions'->0->>'id' = 'Q9599', 'the most famous answer for Alpha × Spain';
  assert v->'grid'->'solutions'->1->>'id' = 'Q9512', 'Alpha × France';
  assert (select count(*) from jsonb_array_elements(v->'grid'->'solutions') s where s <> 'null'::jsonb) = 8,
    'an answer for each empty square';

  -- Premium Plus: wrong guesses cost nothing.
  update public.profiles set premium_tier = 'premium_plus' where id = plus;
  perform tests.g3_json(format($q$select public.game_start_for(%L, 'grid', %L)$q$, plus, t));
  for i in 1..5 loop
    v := tests.g3_json(format($q$select public.game_grid_guess_for(%L, 0, 'Q9541', %L)$q$, plus, t));
  end loop;
  assert v->>'status' = 'playing' and v->'livesLeft' = 'null'::jsonb, 'unlimited lives';
end;
$$;

-- ---- Quiz: generation, only true facts -------------------------------------------------
do $$
declare
  v_board jsonb;
  v_q jsonb;
  v_kinds text[] := '{}';
  v_subject text;
  v_right text;
  v_other text;
  v_options text[];
begin
  -- Fixture names are unique, so a name is one footballer.
  assert (select count(distinct name) from public.footballers) = (select count(*) from public.footballers), 'unique names';
  -- A fixed seed: games_make_quiz picks with random(), so every run gets the same quizzes.
  perform setseed(0.5);
  perform tests.act_as_service_role();
  for i in 1..30 loop
    v_board := public.games_make_quiz();
    assert v_board is not null, 'a quiz from the fixtures';
    assert jsonb_array_length(v_board->'questions') = 10, 'ten questions';
    -- A footballer is asked about once.
    assert (select count(distinct q->'subject'->>'name') from jsonb_array_elements(v_board->'questions') q
            where q->>'kind' in ('nationality', 'position', 'born', 'club', 'first_club'))
         = (select count(*) from jsonb_array_elements(v_board->'questions') q
            where q->>'kind' in ('nationality', 'position', 'born', 'club', 'first_club')), 'each footballer once';

    for v_q in select value from jsonb_array_elements(v_board->'questions') loop
      v_kinds := v_kinds || (v_q->>'kind');
      v_subject := v_q->'subject'->>'name';
      v_options := array(select jsonb_array_elements_text(v_q->'options'));
      assert cardinality(v_options) = 4, format('four options: %s', v_q);
      assert (select count(distinct o) from unnest(v_options) o) = 4, format('four different options: %s', v_q);
      assert (v_q->>'answer')::integer between 0 and 3, format('an answer: %s', v_q);
      v_right := v_options[(v_q->>'answer')::integer + 1];

      foreach v_other in array v_options loop
        case v_q->>'kind'
          when 'nationality' then
            assert (v_other = v_right) = exists (select 1 from public.footballers f where f.name = v_subject and f.nationality_name = v_other),
              format('nationality: %s', v_q);
          when 'position' then
            assert v_options = array['GK', 'DEF', 'MID', 'FWD'], 'positions in order';
            assert (v_other = v_right) = exists (select 1 from public.footballers f where f.name = v_subject and f.position = v_other),
              format('position: %s', v_q);
          when 'born' then
            assert (v_other = v_right) = exists (select 1 from public.footballers f where f.name = v_subject and f.birth_year::text = v_other),
              format('born: %s', v_q);
          when 'club' then
            assert (v_other = v_right) = exists (
              select 1 from public.footballers f join public.footballer_clubs c on c.footballer_id = f.id
              where f.name = v_subject and c.club_name = v_other), format('club: %s', v_q);
          when 'first_club' then
            assert (v_other = v_right) = exists (
              select 1 from public.footballers f join public.footballer_clubs c on c.footballer_id = f.id
              where f.name = v_subject and c.club_name = v_other and c.ord = 1), format('first club: %s', v_q);
          when 'nation_player' then
            assert (v_other = v_right) = exists (select 1 from public.footballers f where f.name = v_other and f.nationality_name = v_subject),
              format('nation player: %s', v_q);
          when 'club_player' then
            assert (v_other = v_right) = exists (
              select 1 from public.footballers f join public.footballer_clubs c on c.footballer_id = f.id
              where f.name = v_other and c.club_name = v_subject), format('club player: %s', v_q);
          else
            assert false, format('unknown kind: %s', v_q);
        end case;
      end loop;
    end loop;
  end loop;
  perform tests.act_as_postgres();
  assert (select count(distinct k) from unnest(v_kinds) k) = 7, format('every kind of question: %s', (select array_agg(distinct k) from unnest(v_kinds) k));

  -- Too little data for ten questions about different footballers: no quiz.
  delete from public.footballers where id not in ('Q9511', 'Q9512', 'Q9513');
  perform tests.act_as_service_role();
  assert public.games_make_quiz() is null, 'three footballers: no quiz';
  assert public.games_ensure_puzzle('quiz', '2026-12-09') is null, 'no quiz puzzle';
  perform tests.act_as_postgres();
  raise exception 'rollback_ok';
exception when others then
  if sqlerrm <> 'rollback_ok' then
    raise;
  end if;
end;
$$;

-- ---- Quiz: playing and scoring ---------------------------------------------------------
do $$
declare
  p uuid := tests.g3_user('g3-quiz@futty.test');
  q uuid := tests.g3_user('g3-quiz-lose@futty.test');
  plus uuid := tests.g3_user('g3-quiz-plus@futty.test');
  v jsonb;
  v_error text;
  t text := '2026-12-20 10:00+02';
begin
  insert into public.daily_puzzles (game_id, day, board) values ('quiz', '2026-12-20', tests.g3_quiz_board());

  v := tests.g3_json(format($q$select public.game_start_for(%L, 'quiz', %L)$q$, p, t));
  assert v->>'status' = 'playing', 'started';
  assert (v->'quiz'->>'total')::integer = 10 and (v->'quiz'->>'answered')::integer = 0 and (v->'quiz'->>'score')::integer = 0,
    '10 questions, none answered';
  assert jsonb_array_length(v->'quiz'->'questions') = 1, 'only the current question';
  assert v->'quiz'->'questions'->0->'answer' = 'null'::jsonb, 'its answer hidden';
  assert v->'quiz'->'questions'->0->'options' = '["GK", "DEF", "MID", "FWD"]', 'its options';
  assert v->'grid' = 'null'::jsonb, 'no grid';

  -- Right (question 0's answer is option 0).
  v := tests.g3_json(format($q$select public.game_quiz_answer_for(%L, 0, 0, %L)$q$, p, t));
  assert (v->'quiz'->>'score')::integer = 1 and (v->>'livesLeft')::integer = 3, 'right: a point, no life';
  assert jsonb_array_length(v->'quiz'->'questions') = 2, 'the next question';
  assert (v->'quiz'->'questions'->0->>'chosen')::integer = 0 and (v->'quiz'->'questions'->0->>'answer')::integer = 0,
    'your answer and the right one';
  assert v->'quiz'->'questions'->1->'answer' = 'null'::jsonb, 'the next answer hidden';

  -- A second tap on question 0, a question ahead, an option off the list: refused, nothing counted.
  v_error := tests.g3_sr(format($q$select public.game_quiz_answer_for(%L, 0, 1, %L)$q$, p, t));
  assert v_error = 'already_answered', format('again: %s', v_error);
  v_error := tests.g3_sr(format($q$select public.game_quiz_answer_for(%L, 5, 1, %L)$q$, p, t));
  assert v_error = 'already_answered', format('ahead: %s', v_error);
  v_error := tests.g3_sr(format($q$select public.game_quiz_answer_for(%L, 1, 4, %L)$q$, p, t));
  assert v_error = 'invalid_option', format('option 4: %s', v_error);
  v_error := tests.g3_sr(format($q$select public.game_quiz_answer_for(%L, 1, null, %L)$q$, p, t));
  assert v_error = 'invalid_option', format('no option: %s', v_error);
  v_error := tests.g3_sr(format($q$select public.game_guess_for(%L, 'quiz', 'Q9511', %L)$q$, p, t));
  assert v_error = 'wrong_game', format('G1 guess on the quiz: %s', v_error);
  v_error := tests.g3_sr(format($q$select public.game_next_clue_for(%L, 'quiz', %L)$q$, p, t));
  assert v_error = 'wrong_game', format('next clue on the quiz: %s', v_error);
  v_error := tests.g3_sr(format($q$select public.game_grid_guess_for(%L, 0, 'Q9599', %L)$q$, p, t));
  assert v_error = 'not_started', format('the grid is another game: %s', v_error);

  -- Wrong (question 1's answer is option 1): a life.
  v := tests.g3_json(format($q$select public.game_quiz_answer_for(%L, 1, 0, %L)$q$, p, t));
  assert (v->'quiz'->>'score')::integer = 1 and (v->>'livesLeft')::integer = 2, 'wrong: no point, a life';
  assert (v->'quiz'->'questions'->1->>'chosen')::integer = 0 and (v->'quiz'->'questions'->1->>'answer')::integer = 1,
    'shows the right answer';

  -- Questions 2..9: right except question 6. Score 8 of 10, finished: won.
  for i in 2..9 loop
    v := tests.g3_json(format($q$select public.game_quiz_answer_for(%L, %s, %s, %L)$q$, p, i, case when i = 6 then (i + 1) % 4 else i % 4 end, t));
  end loop;
  assert v->>'status' = 'won', 'every question answered: finished';
  assert (v->'quiz'->>'score')::integer = 8 and (v->'quiz'->>'answered')::integer = 10, 'score 8 of 10';
  assert (v->>'livesLeft')::integer = 1, 'two wrong: one life left';
  assert jsonb_array_length(v->'quiz'->'questions') = 10, 'all ten shown';
  v_error := tests.g3_sr(format($q$select public.game_quiz_answer_for(%L, 10, 0, %L)$q$, p, t));
  assert v_error = 'already_played', format('after the end: %s', v_error);
  v := tests.g3_json(format($q$select public.games_today_for(%L, %L)$q$, p, t));
  assert (select g->>'status' from jsonb_array_elements(v->'games') g where g->>'id' = 'quiz') = 'won', 'hub: done';
  assert (select array_agg(g->>'id' order by o) from jsonb_array_elements(v->'games') with ordinality x(g, o))
    = array['grid', 'quiz'], 'Grid then Quiz (G1, G2 off in this test)';

  -- Three wrong in a row: lost at the third, score 0; every answer shown.
  perform tests.g3_json(format($q$select public.game_start_for(%L, 'quiz', %L)$q$, q, t));
  for i in 0..2 loop
    v := tests.g3_json(format($q$select public.game_quiz_answer_for(%L, %s, %s, %L)$q$, q, i, (i + 1) % 4, t));
  end loop;
  assert v->>'status' = 'lost' and (v->>'livesLeft')::integer = 0, 'no lives: lost';
  assert (v->'quiz'->>'score')::integer = 0 and (v->'quiz'->>'answered')::integer = 3, 'score 0 after 3';
  assert jsonb_array_length(v->'quiz'->'questions') = 10, 'finished: all questions';
  assert v->'quiz'->'questions'->5->'chosen' = 'null'::jsonb and (v->'quiz'->'questions'->5->>'answer')::integer = 1,
    'unanswered: no choice, the answer shown';

  -- Premium Plus: ten wrong answers, still finishes with 0.
  update public.profiles set premium_tier = 'premium_plus' where id = plus;
  perform tests.g3_json(format($q$select public.game_start_for(%L, 'quiz', %L)$q$, plus, t));
  for i in 0..9 loop
    v := tests.g3_json(format($q$select public.game_quiz_answer_for(%L, %s, %s, %L)$q$, plus, i, (i + 1) % 4, t));
  end loop;
  assert v->>'status' = 'won' and (v->'quiz'->>'score')::integer = 0 and v->'livesLeft' = 'null'::jsonb, 'unlimited lives';
end;
$$;

-- ---- Who can call what --------------------------------------------------------------------
do $$
declare
  p uuid := tests.g3_user('g3-who@futty.test');
  kid uuid := tests.create_user('g3-kid@futty.test');
  v_fn text;
  v_error text;
  v jsonb;
begin
  foreach v_fn in array array['game_grid_guess(0, ''Q9511'')', 'game_quiz_answer(0, 0)'] loop
    v_error := tests.g3_as(null, 'select public.' || v_fn);
    assert v_error like '%permission denied%', format('anon %s: %s', v_fn, v_error);
  end loop;

  foreach v_fn in array array[
    $q$games_grid_valid('{}')$q$, 'games_make_grid()', 'games_make_quiz()',
    $q$games_grid_fits(null::public.footballers, '{}')$q$,
    format($q$game_grid_guess_for(%L, 0, 'Q9511', now())$q$, p),
    format($q$game_quiz_answer_for(%L, 0, 0, now())$q$, p)] loop
    v_error := tests.g3_as(p, 'select public.' || v_fn);
    assert v_error like '%permission denied%', format('authenticated %s: %s', v_fn, v_error);
  end loop;
  v_error := tests.g3_as(p, 'select board from public.daily_puzzles');
  assert v_error like '%permission denied%', format('boards hidden: %s', v_error);

  -- The app's functions work for a signed-in player (on today's real date).
  insert into public.daily_puzzles (game_id, day, board) values
    ('grid', public.cyprus_date(now()), tests.g3_board()),
    ('quiz', public.cyprus_date(now()), tests.g3_quiz_board())
  on conflict (game_id, day) do update set board = excluded.board;
  perform tests.act_as(p);
  v := public.game_start('grid');
  v := public.game_grid_guess(0, 'Q9511');
  assert v->'grid'->'cells'->0->>'id' = 'Q9511', 'game_grid_guess as a player';
  v := public.game_start('quiz');
  v := public.game_quiz_answer(0, 0);
  assert (v->'quiz'->>'score')::integer = 1, 'game_quiz_answer as a player';
  perform tests.act_as_postgres();

  -- A locked account (under 14) can't play.
  -- (Set directly: tests.create_user gives him an adult date of birth, which
  -- set_date_of_birth can't change.)
  update public.profiles set date_of_birth = (current_date - interval '10 years')::date where id = kid;
  v_error := tests.g3_as(kid, $q$select public.game_grid_guess(0, 'Q9511')$q$);
  assert v_error = 'too_young', format('too young, grid: %s', v_error);
  v_error := tests.g3_as(kid, 'select public.game_quiz_answer(0, 0)');
  assert v_error = 'too_young', format('too young, quiz: %s', v_error);
end;
$$;

rollback;
