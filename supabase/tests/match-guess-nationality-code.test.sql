-- Guess the player: clue 5 (Nationality) carries the footballer's flag code;
-- clue 4 (Flag colours) never does; a footballer with no code gets no key.
-- The back-fill finds the nationality clue by its kind, never by its place,
-- and changes nothing else. Phone test, 11 December 2026 (Anghelo).
begin;

insert into public.footballers (id, name, position, search_text, nationality_id, nationality_name, birth_year,
                                active_from, active_to, fame, shirt_colours, country_code)
values
  ('Q99001', 'Sample Argentine', 'FWD', 'sample argentine', 'Q414', 'Argentina', 1987, 2003, null, 1,
   array['#77B5FE', '#FFFFFF', '#FFFF00'], 'AR'),
  ('Q99002', 'Sample Nowhere', 'MID', 'sample nowhere', 'Q99', 'Nowhere', 1990, 2008, 2020, 1,
   array['#FF0000'], null);

do $$
declare
  v_clues jsonb;
  v_none jsonb;
  v_changed integer;
  v_after jsonb;
begin
  -- 1. New puzzles.
  select public.games_guess_player_clues(f) into v_clues from public.footballers f where f.id = 'Q99001';
  assert jsonb_array_length(v_clues) = 6, 'six clues';
  assert v_clues->4 = '{"kind": "nationality", "value": "Argentina", "code": "AR"}'::jsonb,
    format('clue 5 has the code: %s', v_clues->4);
  assert v_clues->3 = '{"kind": "shirt", "value": ["#77B5FE", "#FFFFFF", "#FFFF00"]}'::jsonb,
    format('clue 4 has no code: %s', v_clues->3);
  assert not exists (select 1 from jsonb_array_elements(v_clues) c where c->>'kind' <> 'nationality' and c ? 'code'),
    'only the nationality clue has a code';

  select public.games_guess_player_clues(f) into v_none from public.footballers f where f.id = 'Q99002';
  assert v_none->4 = '{"kind": "nationality", "value": "Nowhere"}'::jsonb,
    format('no code: no key at all: %s', v_none->4);

  -- 2. Puzzles stored the old way, the nationality clue moved to another
  -- place so a back-fill by position would miss it.
  insert into public.daily_puzzles (game_id, day, footballer_id, clues)
  values
    ('guess_player', '2031-01-01', 'Q99001', jsonb_build_array(
      '{"kind": "nationality", "value": "Argentina"}'::jsonb,
      '{"kind": "shirt", "value": ["#77B5FE", "#FFFFFF", "#FFFF00"]}'::jsonb,
      '{"kind": "initial", "value": "S"}'::jsonb)),
    ('guess_player', '2031-01-02', 'Q99002', jsonb_build_array(
      '{"kind": "shirt", "value": ["#FF0000"]}'::jsonb,
      '{"kind": "nationality", "value": "Nowhere"}'::jsonb));

  v_changed := public.games_backfill_nationality_codes();
  assert v_changed >= 1, format('the Argentine puzzle changed: %s', v_changed);

  select clues into v_after from public.daily_puzzles where game_id = 'guess_player' and day = '2031-01-01';
  assert v_after = jsonb_build_array(
      '{"kind": "nationality", "value": "Argentina", "code": "AR"}'::jsonb,
      '{"kind": "shirt", "value": ["#77B5FE", "#FFFFFF", "#FFFF00"]}'::jsonb,
      '{"kind": "initial", "value": "S"}'::jsonb),
    format('the nationality clue by its kind; clue 4 and the order unchanged: %s', v_after);

  select clues into v_after from public.daily_puzzles where game_id = 'guess_player' and day = '2031-01-02';
  assert v_after = jsonb_build_array(
      '{"kind": "shirt", "value": ["#FF0000"]}'::jsonb,
      '{"kind": "nationality", "value": "Nowhere"}'::jsonb),
    format('a footballer with no code: unchanged: %s', v_after);

  -- Run again: nothing left to change.
  assert public.games_backfill_nationality_codes() = 0, 'the back-fill runs once';
end;
$$;

-- Both functions are internal: refused to anon and signed-in players.
do $$
declare
  v_user uuid := tests.create_user('guess-code@example.com');
begin
  perform tests.act_as_anon();
  assert tests.error_of('select public.games_backfill_nationality_codes()') like '%permission denied%', 'anon: refused';
  assert tests.error_of($q$ select public.games_guess_player_clues(f) from public.footballers f limit 1 $q$) like '%permission denied%',
    'anon: clues refused';
  perform tests.act_as(v_user);
  assert tests.error_of('select public.games_backfill_nationality_codes()') like '%permission denied%', 'signed in: refused';
  assert tests.error_of($q$ select public.games_guess_player_clues(f) from public.footballers f limit 1 $q$) like '%permission denied%',
    'signed in: clues refused';
  perform tests.act_as_service_role();
  assert tests.error_of('select public.games_backfill_nationality_codes()') is null, 'service role: allowed';
  perform tests.act_as_postgres();
end;
$$;

select 'guess nationality code passed' as result;

rollback;
