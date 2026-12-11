-- Guess the player loses its "Flag colours" clue (Panos, 11 December): five
-- clues, position, years active, year of birth, nationality, first letter.
-- A new puzzle has five; a stored puzzle nobody has played loses its 'shirt'
-- clue, found by its kind and never by its place; a played puzzle keeps its
-- six, so a player's revealed clues never shift. The games list says five.
begin;

insert into public.footballers (id, name, position, search_text, nationality_id, nationality_name, birth_year,
                                active_from, active_to, fame, shirt_colours, country_code)
values
  ('Q99101', 'Sample Argentine', 'FWD', 'sample argentine', 'Q414', 'Argentina', 1987, 2003, null, 1,
   array['#77B5FE', '#FFFFFF', '#FFFF00'], 'AR'),
  ('Q99102', 'Sample Nowhere', 'MID', 'sample nowhere', 'Q99', 'Nowhere', 1990, 2008, 2020, 1,
   array['#FF0000'], null);

do $$
declare
  v_user uuid := tests.create_user('guess-five@example.com');
  v_clues jsonb;
  v_six jsonb;
  v_played uuid;
  v_changed integer;
  v_after jsonb;
begin
  -- 1. A new puzzle: five clues, in the new order, no 'shirt'.
  select public.games_guess_player_clues(f) into v_clues from public.footballers f where f.id = 'Q99101';
  assert jsonb_array_length(v_clues) = 5, format('five clues: %s', v_clues);
  assert v_clues = jsonb_build_array(
      '{"kind": "position", "value": "FWD"}'::jsonb,
      '{"kind": "active", "value": {"from": 2003, "to": null}}'::jsonb,
      '{"kind": "born", "value": 1987}'::jsonb,
      '{"kind": "nationality", "value": "Argentina", "code": "AR"}'::jsonb,
      '{"kind": "initial", "value": "S"}'::jsonb),
    format('the five clues in order, the nationality code kept: %s', v_clues);
  assert not exists (select 1 from jsonb_array_elements(v_clues) c where c->>'kind' = 'shirt'), 'no shirt clue';

  select public.games_guess_player_clues(f) into v_clues from public.footballers f where f.id = 'Q99102';
  assert v_clues->3 = '{"kind": "nationality", "value": "Nowhere"}'::jsonb,
    format('no code: still no key: %s', v_clues->3);

  -- 2. Stored puzzles, made with six clues. The unplayed one has its 'shirt'
  -- clue moved to another place, so a removal by position would miss it.
  v_six := jsonb_build_array(
    '{"kind": "position", "value": "FWD"}'::jsonb,
    '{"kind": "active", "value": {"from": 2003, "to": null}}'::jsonb,
    '{"kind": "born", "value": 1987}'::jsonb,
    '{"kind": "shirt", "value": ["#77B5FE", "#FFFFFF", "#FFFF00"]}'::jsonb,
    '{"kind": "nationality", "value": "Argentina", "code": "AR"}'::jsonb,
    '{"kind": "initial", "value": "S"}'::jsonb);
  insert into public.daily_puzzles (game_id, day, footballer_id, clues)
  values
    ('guess_player', '2031-02-01', 'Q99101', jsonb_build_array(
      '{"kind": "shirt", "value": ["#77B5FE", "#FFFFFF", "#FFFF00"]}'::jsonb,
      '{"kind": "position", "value": "FWD"}'::jsonb,
      '{"kind": "active", "value": {"from": 2003, "to": null}}'::jsonb,
      '{"kind": "born", "value": 1987}'::jsonb,
      '{"kind": "nationality", "value": "Argentina", "code": "AR"}'::jsonb,
      '{"kind": "initial", "value": "S"}'::jsonb)),
    ('guess_player', '2031-02-02', 'Q99101', v_six);

  insert into public.daily_puzzles (game_id, day, footballer_id, clues)
  values ('guess_player', '2031-02-03', 'Q99101', v_six)
  returning id into v_played;
  insert into public.game_plays (profile_id, puzzle_id, game_id, day, clues_shown)
  values (v_user, v_played, 'guess_player', '2031-02-03', 4);

  v_changed := public.games_drop_flag_colours_clue();
  assert v_changed >= 2, format('both unplayed puzzles changed: %s', v_changed);

  select clues into v_after from public.daily_puzzles where game_id = 'guess_player' and day = '2031-02-01';
  assert v_after = jsonb_build_array(
      '{"kind": "position", "value": "FWD"}'::jsonb,
      '{"kind": "active", "value": {"from": 2003, "to": null}}'::jsonb,
      '{"kind": "born", "value": 1987}'::jsonb,
      '{"kind": "nationality", "value": "Argentina", "code": "AR"}'::jsonb,
      '{"kind": "initial", "value": "S"}'::jsonb),
    format('unplayed: the shirt clue found by its kind, the rest in order: %s', v_after);

  select clues into v_after from public.daily_puzzles where game_id = 'guess_player' and day = '2031-02-02';
  assert jsonb_array_length(v_after) = 5
     and not exists (select 1 from jsonb_array_elements(v_after) c where c->>'kind' = 'shirt'),
    format('unplayed: five clues: %s', v_after);

  select clues into v_after from public.daily_puzzles where id = v_played;
  assert v_after = v_six, format('played: keeps its six clues: %s', v_after);

  -- Run again: nothing left to change.
  assert public.games_drop_flag_colours_clue() = 0, 'the removal runs once';

  -- 3. The games list no longer says six.
  assert (select g.subtitle from public.games g where g.id = 'guess_player') = 'Five clues, one footballer',
    'the subtitle says five';
end;
$$;

-- 4. The pool no longer asks for flag colours: a footballer with none, every
-- other clue known, is picked; one missing a clue (birth year) still isn't.
do $$
declare
  v_id uuid;
  v_puzzle public.daily_puzzles;
begin
  delete from public.daily_puzzles;
  delete from public.footballers;
  insert into public.footballers (id, name, position, search_text, nationality_id, nationality_name, birth_year,
                                  active_from, active_to, fame, shirt_colours, country_code)
  values
    ('Q99201', 'Colourless Player', 'DEF', 'colourless player', 'Q29', 'Spain', 1990, 2008, null, 10, '{}', 'ES'),
    ('Q99202', 'Mystery Man', 'FWD', 'mystery man', 'Q29', 'Spain', null, 2008, null, 999,
     array['#AA151B'], 'ES');

  v_id := public.games_ensure_puzzle('guess_player', '2031-03-01');
  assert v_id is not null, 'a puzzle is made';
  select * into v_puzzle from public.daily_puzzles where id = v_id;
  assert v_puzzle.footballer_id = 'Q99201', format('no flag colours: picked (%s)', v_puzzle.footballer_id);
  assert jsonb_array_length(v_puzzle.clues) = 5, 'with five clues';
end;
$$;

-- Both functions are internal: refused to anon and signed-in players.
do $$
declare
  v_user uuid := tests.create_user('guess-five-2@example.com');
begin
  perform tests.act_as_anon();
  assert tests.error_of('select public.games_drop_flag_colours_clue()') like '%permission denied%', 'anon: refused';
  assert tests.error_of($q$ select public.games_guess_player_clues(f) from public.footballers f limit 1 $q$) like '%permission denied%',
    'anon: clues refused';
  perform tests.act_as(v_user);
  assert tests.error_of('select public.games_drop_flag_colours_clue()') like '%permission denied%', 'signed in: refused';
  assert tests.error_of($q$ select public.games_guess_player_clues(f) from public.footballers f limit 1 $q$) like '%permission denied%',
    'signed in: clues refused';
  perform tests.act_as_service_role();
  assert tests.error_of('select public.games_drop_flag_colours_clue()') is null, 'service role: allowed';
  perform tests.act_as_postgres();
end;
$$;

select 'guess no flag colours passed' as result;

rollback;
