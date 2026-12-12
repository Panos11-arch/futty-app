-- Same-name footballers (match_games_same_name, 12 December).
-- The guess list shows one row per name; the server accepts a guessed name
-- if ANY footballer with that name is right (Anghelo, 12 December):
--  - Guess the player and Career path: the answer has that name.
--  - Grid and Grid for two: any footballer with that name fits both of the
--    square's categories; the square takes the most famous one who fits.
-- Grid "used already" is per name, in both Grid modes, whichever player
-- placed it (Panos, 12 December). Points are unchanged.
begin;

create function tests.gs_user(p_email text)
returns uuid
language sql
as $$
  select tests.create_user(p_email, jsonb_build_object('date_of_birth', '1995-05-05', 'full_name', 'Test Player'));
$$;

-- p_sql's jsonb result as service_role (the internal *_for functions).
create function tests.gs_sr(p_sql text)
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

create function tests.gs_sr_error(p_sql text)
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

-- p_sql's jsonb result as p_user.
create function tests.gs_as(p_user uuid, p_sql text)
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

create function tests.gs_error(p_user uuid, p_sql text)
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

create function tests.gs_footballer(p_id text, p_name text, p_nation_id text, p_nation text, p_fame integer)
returns jsonb
language sql
as $$
  select jsonb_build_object('id', p_id, 'name', p_name, 'nationalityId', p_nation_id, 'nationalityName', p_nation,
    'position', 'MID', 'birthYear', 1980, 'activeFrom', 1998, 'activeTo', 2012,
    'fame', p_fame, 'shirtColours', jsonb_build_array('#AA151B'));
$$;

create function tests.gs_clubs(p_id text, p_club integer)
returns jsonb
language sql
as $$
  select jsonb_build_object('footballerId', p_id, 'clubs', jsonb_build_array(
    jsonb_build_object('clubId', 'Q760' || p_club, 'name', (array['Alpha FC', 'Beta FC', 'Gamma FC'])[p_club],
                       'from', 2000, 'to', 2005)));
$$;

-- Rows Alpha, Beta, Gamma; columns Spain, France, Brazil.
create function tests.gs_board()
returns jsonb
language sql
as $$
  select jsonb_build_object(
    'rows', jsonb_build_array(
      jsonb_build_object('kind', 'club', 'id', 'Q7601', 'name', 'Alpha FC'),
      jsonb_build_object('kind', 'club', 'id', 'Q7602', 'name', 'Beta FC'),
      jsonb_build_object('kind', 'club', 'id', 'Q7603', 'name', 'Gamma FC')),
    'cols', jsonb_build_array(
      jsonb_build_object('kind', 'nation', 'id', 'Q29', 'name', 'Spain'),
      jsonb_build_object('kind', 'nation', 'id', 'Q142', 'name', 'France'),
      jsonb_build_object('kind', 'nation', 'id', 'Q155', 'name', 'Brazil')));
$$;

-- Fixtures, only this test's:
--   Q97kjn  three footballers per club k (Alpha, Beta, Gamma) and nation j
--           (Spain, France, Brazil), so every square has 3 answers.
--   "Pepe": Q9801 Brazil at Alpha (fame 300, square 2) and Q9802 Spain at
--           Beta (fame 200, square 3). Q9803 "Pépe" (same name, accents
--           ignored) Portugal, no club here (fame 100).
--   "Fred": Q9811 France (fame 250) and Q9812 Brazil (fame 150), no club.
do $$
begin
  delete from public.grid_duo_games;
  delete from public.game_plays;
  delete from public.daily_puzzles;
  delete from public.footballers;
  update public.games set active = true where id in ('guess_player', 'career_path', 'grid');
  -- No reward videos here: a lost play shows its answer at once.
  update public.app_rules set games_reward_lives_per_day = 0;
  perform tests.act_as_service_role();
  perform public.import_footballers((
    select jsonb_agg(tests.gs_footballer('Q97' || k || j || n, 'Player ' || k || '-' || j || '-' || n,
      (array['Q29', 'Q142', 'Q155'])[j], (array['Spain', 'France', 'Brazil'])[j], 500 - k * 10 - j * 3 - n))
    from generate_series(1, 3) k, generate_series(1, 3) j, generate_series(1, 3) n));
  perform public.import_footballers(jsonb_build_array(
    tests.gs_footballer('Q9801', 'Pepe', 'Q155', 'Brazil', 300),
    tests.gs_footballer('Q9802', 'Pepe', 'Q29', 'Spain', 200),
    tests.gs_footballer('Q9803', 'Pépe', 'Q45', 'Portugal', 100),
    tests.gs_footballer('Q9811', 'Fred', 'Q142', 'France', 250),
    tests.gs_footballer('Q9812', 'Fred', 'Q155', 'Brazil', 150)));
  perform public.import_footballer_clubs((
    select jsonb_agg(tests.gs_clubs('Q97' || k || j || n, k))
    from generate_series(1, 3) k, generate_series(1, 3) j, generate_series(1, 3) n));
  perform public.import_footballer_clubs(jsonb_build_array(tests.gs_clubs('Q9801', 1), tests.gs_clubs('Q9802', 2)));
  perform public.footballers_refresh_display_names();
  perform tests.act_as_postgres();
end;
$$;

-- ---- The guess list: one row per name -----------------------------------------------
do $$
declare
  me uuid := tests.gs_user('gs-search@futty.test');
  v jsonb;
begin
  assert tests.gs_error(null, $q$ select public.search_guess_footballers('pepe') $q$) like '%permission denied%',
    'anon can''t search';
  assert tests.gs_sr_error($q$ select public.search_guess_footballers('pepe') $q$) like '%not_authenticated%',
    'no user: not_authenticated';

  v := tests.gs_as(me, $q$ select jsonb_agg(x) from public.search_guess_footballers('pepe') x $q$);
  assert jsonb_array_length(v) = 1, format('one row for Pepe, Pepe and Pépe: %s', v);
  assert v->0->>'id' = 'Q9801', 'the most famous Pepe stands for the name';

  v := tests.gs_as(me, $q$ select jsonb_agg(x) from public.search_guess_footballers('fred') x $q$);
  assert jsonb_array_length(v) = 1 and v->0->>'id' = 'Q9811', 'one row for Fred';

  -- Every Player k-j-n has its own name: one row each (up to the limit).
  v := tests.gs_as(me, $q$ select jsonb_agg(x) from public.search_guess_footballers('player', 50) x $q$);
  assert jsonb_array_length(v) = 27, format('different names stay separate rows: %s', jsonb_array_length(v));

  -- The Dream team search is unchanged: every footballer.
  v := tests.gs_as(me, $q$ select jsonb_agg(x) from public.search_footballers('pepe') x $q$);
  assert jsonb_array_length(v) = 3, 'search_footballers still lists each Pepe';

  assert tests.gs_error(me, $q$ select public.footballer_name_key(f) from public.footballers f limit 1 $q$)
    like '%permission denied%', 'footballer_name_key is internal';
end;
$$;

-- ---- Guess the player and Career path ------------------------------------------------
do $$
declare
  p uuid := tests.gs_user('gs-guess@futty.test');
  q uuid := tests.gs_user('gs-guess-wrong@futty.test');
  c uuid := tests.gs_user('gs-career@futty.test');
  v jsonb;
  v_error text;
  t text := '2026-12-22 10:00+02';
begin
  -- The answer is the Spanish Pepe; the list stands for the name with the Brazilian one.
  insert into public.daily_puzzles (game_id, day, footballer_id) values ('guess_player', '2026-12-22', 'Q9802');
  insert into public.daily_puzzles (game_id, day, footballer_id) values ('career_path', '2026-12-22', 'Q9802');

  -- A shared name, guessed through the wrong footballer's id: right.
  perform tests.gs_sr(format($q$select public.game_start_for(%L, 'guess_player', %L)$q$, p, t));
  v := tests.gs_sr(format($q$select public.game_guess_for(%L, 'guess_player', 'Q9801', %L)$q$, p, t));
  assert v->>'status' = 'won', format('Pepe through Q9801 wins: %s', v->>'status');
  assert (select guesses from public.game_plays where profile_id = p and game_id = 'guess_player') = array['Q9802'],
    'the answer''s id is kept';
  assert v->'answer'->>'id' = 'Q9802', 'the answer is shown';
  -- Points unchanged: one clue, no wrong guess.
  assert (select score from public.game_plays where profile_id = p and game_id = 'guess_player') = 1000, '1000 points';

  -- A name with no right footballer: wrong.
  perform tests.gs_sr(format($q$select public.game_start_for(%L, 'guess_player', %L)$q$, q, t));
  v := tests.gs_sr(format($q$select public.game_guess_for(%L, 'guess_player', 'Q9811', %L)$q$, q, t));
  assert v->>'status' = 'playing' and (v->>'livesLeft')::integer = 2, 'Fred is wrong: a life';
  -- The same name again, through the other Fred: already guessed, no life.
  v_error := tests.gs_sr_error(format($q$select public.game_guess_for(%L, 'guess_player', 'Q9812', %L)$q$, q, t));
  assert v_error like '%already_guessed%', format('Fred again: %s', v_error);
  v_error := tests.gs_sr_error(format($q$select public.game_guess_for(%L, 'guess_player', 'Q9811', %L)$q$, q, t));
  assert v_error like '%already_guessed%', 'the same footballer again';
  assert (select wrong_guesses from public.game_plays where profile_id = q and game_id = 'guess_player') = 1,
    'still one wrong guess';
  -- Accents ignored: Pépe is the answer's name.
  v := tests.gs_sr(format($q$select public.game_guess_for(%L, 'guess_player', 'Q9803', %L)$q$, q, t));
  assert v->>'status' = 'won', 'Pépe is Pepe';
  -- Points as before: this puzzle has no clues to reveal, so one clue shown, one wrong guess.
  assert (select score from public.game_plays where profile_id = q and game_id = 'guess_player') = 900,
    format('points as before: 1 clue, 1 wrong: %s', (select score from public.game_plays where profile_id = q and game_id = 'guess_player'));

  -- Career path: the same rule.
  perform tests.gs_sr(format($q$select public.game_start_for(%L, 'career_path', %L)$q$, c, t));
  v := tests.gs_sr(format($q$select public.game_guess_for(%L, 'career_path', 'Q9801', %L)$q$, c, t));
  assert v->>'status' = 'won', 'Career path: Pepe through Q9801 wins';
  assert (select guesses from public.game_plays where profile_id = c and game_id = 'career_path') = array['Q9802'],
    'Career path keeps the answer''s id';
  assert (select score from public.game_plays where profile_id = c and game_id = 'career_path') = 1000, '1000 points';
end;
$$;

-- ---- Grid (daily) ------------------------------------------------------------------
do $$
declare
  p uuid := tests.gs_user('gs-grid@futty.test');
  v jsonb;
  t text := '2026-12-23 10:00+02';
  v_score integer;
begin
  insert into public.daily_puzzles (game_id, day, board) values ('grid', '2026-12-23', tests.gs_board());
  perform tests.gs_sr(format($q$select public.game_start_for(%L, 'grid', %L)$q$, p, t));

  -- No Pepe fits Beta × France (square 4): wrong.
  v := tests.gs_sr(format($q$select public.game_grid_guess_for(%L, 4, 'Q9801', %L)$q$, p, t));
  assert v->'grid'->'cells'->4 = 'null'::jsonb and (v->>'livesLeft')::integer = 2, 'no Pepe fits: wrong';

  -- Beta × Spain (square 3): only the second Pepe fits; guessed through the first: right.
  v := tests.gs_sr(format($q$select public.game_grid_guess_for(%L, 3, 'Q9801', %L)$q$, p, t));
  assert v->'grid'->'cells'->3->>'id' = 'Q9802' and (v->>'livesLeft')::integer = 2,
    format('the fitting Pepe is placed: %s', v->'grid'->'cells'->3);
  -- Points unchanged: one square, one wrong guess (as before).
  assert (select grid_cells[4] from public.game_plays where profile_id = p and game_id = 'grid') = 'Q9802', 'stored';

  -- Alpha × Brazil (square 2): the first Pepe fits, but the name is on the
  -- board: refused, no life (re-check, Panos 12 December). Points unchanged.
  v_score := (select score from public.game_plays where profile_id = p and game_id = 'grid');
  assert tests.gs_sr_error(format($q$select public.game_grid_guess_for(%L, 2, 'Q9801', %L)$q$, p, t))
    like '%name_on_board%', 'Pepe again: on the board';
  assert tests.gs_sr_error(format($q$select public.game_grid_guess_for(%L, 2, 'Q9803', %L)$q$, p, t))
    like '%name_on_board%', 'Pépe is the same name: on the board';
  assert (select wrong_guesses from public.game_plays where profile_id = p and game_id = 'grid') = 1
    and (select grid_cells[3] from public.game_plays where profile_id = p and game_id = 'grid') is null,
    'no life lost, nothing placed';
  assert (select score from public.game_plays where profile_id = p and game_id = 'grid') is not distinct from v_score,
    'points unchanged';
  assert (select guesses from public.game_plays where profile_id = p and game_id = 'grid') = array['Q9801', 'Q9802'],
    'the refused name isn''t a guess';
end;
$$;

-- ---- Grid for two ------------------------------------------------------------------
do $$
declare
  me uuid := tests.gs_user('gs-duo@futty.test');
  v jsonb;
  v_id text;
begin
  insert into public.grid_duo_next_boards (profile_id, board) values (me, tests.gs_board());
  v_id := tests.gs_as(me, $q$ select public.grid_duo_start('friend') $q$)->>'gameId';

  -- No Pepe fits square 4: wrong.
  v := tests.gs_as(me, format($q$ select public.grid_duo_answer(%L, 4, 'Q9801', 'x') $q$, v_id));
  assert (v->>'right')::boolean = false and v->>'reason' = 'wrong', 'no Pepe fits: wrong';

  -- Square 3 through the first Pepe: the second one is placed.
  v := tests.gs_as(me, format($q$ select public.grid_duo_answer(%L, 3, 'Q9801', 'x') $q$, v_id));
  assert (v->>'right')::boolean and v->'footballer'->>'id' = 'Q9802', format('right, the fitting Pepe: %s', v);
  assert (select cells[4] from public.grid_duo_games where id = v_id::uuid) = 'Q9802', 'stored';

  -- The other player answers Pepe for square 2 (the first Pepe fits): on the
  -- board, refused (re-check: not a miss, the app keeps the turn).
  assert tests.gs_error(me, format($q$ select public.grid_duo_answer(%L, 2, 'Q9801', 'o') $q$, v_id))
    like '%name_on_board%', 'Pepe again: on the board';
  assert (select cells[3] from public.grid_duo_games where id = v_id::uuid) is null, 'nothing placed';
end;
$$;

rollback;
