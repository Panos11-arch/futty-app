-- G1: Futty Games, the daily engine. One puzzle per game per Cyprus day, the
-- same for everyone, never repeating within 7 days; one play per player per
-- game per day; guesses checked on the server and the answer kept from the
-- app until the play is finished; 3 lives per game per day (Premium Plus
-- unlimited); a streak of Cyprus days with a finished game.
-- Decisions: Panos, Dimitris and Anghelo, 22 November 2026; Dimitris,
-- 28 November 2026.
begin;

-- Runs p_sql as p_user (null: anon) and returns the error it raised, or null.
create function tests.g1_as(p_user uuid, p_sql text)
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

-- Runs p_sql as the service role (the internal functions) and returns the
-- error it raised, or null.
create function tests.g1_sr(p_sql text)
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

-- As the service role, returns jsonb.
create function tests.g1_json(p_sql text)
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

create function tests.g1_user(p_email text, p_dob date default '1995-05-05')
returns uuid
language sql
as $$
  select tests.create_user(p_email, jsonb_build_object('date_of_birth', p_dob, 'full_name', 'Test Player'));
$$;

-- The answer of a game's puzzle on a day (as postgres: no player can).
create function tests.g1_answer(p_day date, p_game text default 'guess_player')
returns text
language sql
as $$ select footballer_id from public.daily_puzzles where game_id = p_game and day = p_day $$;

-- Any footballer that isn't the answer and isn't in p_not.
create function tests.g1_wrong(p_day date, p_not text[] default '{}')
returns text
language sql
as $$
  select id from public.footballers
  where id <> tests.g1_answer(p_day) and id <> all (p_not) and id like 'Q80%'
  order by id limit 1;
$$;

-- Only this test's footballers, so the pool is known.
do $$
begin
  delete from public.daily_puzzles;
  delete from public.footballers;
  -- G3's games have their own tests (match-g3-grid-and-quiz.test.sql).
  update public.games set active = false where id in ('grid', 'quiz');
  -- No reward videos here: a lost play shows its answer at once (G4b has its own tests).
  update public.app_rules set games_reward_lives_per_day = 0;
  perform tests.act_as_service_role();
  perform public.import_footballers((
    select jsonb_agg(jsonb_build_object(
      'id', 'Q80' || lpad(i::text, 2, '0'), 'name', 'Player ' || i, 'nationalityId', 'Q29',
      'nationalityName', 'Spain', 'position', 'MID', 'birthYear', 1980 + i,
      'activeFrom', 2000 + i, 'activeTo', 2015 + i, 'fame', 100 + i,
      'shirtColours', jsonb_build_array('#AA151B')))
    from generate_series(1, 10) i));
  -- Unknown year of birth: never an answer.
  perform public.import_footballers(jsonb_build_array(jsonb_build_object(
    'id', 'Q8099', 'name', 'Mystery Man', 'nationalityName', 'Spain', 'position', 'FWD',
    'activeFrom', 2000, 'fame', 999, 'shirtColours', jsonb_build_array('#FFFFFF'))));
  perform tests.act_as_postgres();
  assert (select count(*) from public.footballers) = 11, 'fixtures loaded';
  assert (select games_lives_per_day from public.app_rules) = 3, '3 lives per game per day';
  assert (select games_no_repeat_days from public.app_rules) = 7, 'no repeat within 7 days';
end;
$$;

-- ---- Picking: one puzzle per game per Cyprus day, made ahead, idempotent -------
do $$
declare
  v_made integer;
  v_puzzle public.daily_puzzles;
begin
  perform tests.act_as_service_role();
  v_made := public.games_pick_puzzles('2026-12-10 12:00+02', 1);
  perform tests.act_as_postgres();
  assert v_made = 2, format('today and tomorrow: %s', v_made);
  assert (select count(*) from public.daily_puzzles where game_id = 'guess_player') = 2, 'two puzzles';
  assert exists (select 1 from public.daily_puzzles where day = '2026-12-10'), 'today';
  assert exists (select 1 from public.daily_puzzles where day = '2026-12-11'), 'tomorrow';

  perform tests.act_as_service_role();
  v_made := public.games_pick_puzzles('2026-12-10 18:00+02', 1);
  perform tests.act_as_postgres();
  assert v_made = 0, 'running the job again makes nothing';
  assert (select count(*) from public.daily_puzzles) = 2, 'still two';

  select * into v_puzzle from public.daily_puzzles where day = '2026-12-10';
  assert v_puzzle.footballer_id <> 'Q8099', 'a footballer with a missing clue is never the answer';
  assert jsonb_array_length(v_puzzle.clues) = 5, 'five clues (no Flag colours since 11 December)';
  assert (select array_agg(c->>'kind' order by o) from jsonb_array_elements(v_puzzle.clues) with ordinality t(c, o))
    = array['position', 'active', 'born', 'nationality', 'initial'], 'the five clues in order';
  assert v_puzzle.clues->4->>'value' = 'P', 'the first letter';

  -- The Cyprus day, not UTC: 00:30 in Cyprus on the 12th is still the 11th in UTC.
  perform tests.act_as_service_role();
  perform public.games_pick_puzzles('2026-12-12 00:30+02', 0);
  perform tests.act_as_postgres();
  assert exists (select 1 from public.daily_puzzles where day = '2026-12-12'), 'the Cyprus day 12th';
end;
$$;

-- ---- Never the same answer within 7 days ------------------------------------------
do $$
declare
  v_day date;
  v_a text;
  v_b text;
begin
  perform tests.act_as_service_role();
  for v_day in select generate_series('2026-12-13'::date, '2026-12-31'::date, interval '1 day')::date loop
    perform public.games_pick_puzzles(v_day::timestamp at time zone 'Asia/Nicosia', 0);
  end loop;
  perform tests.act_as_postgres();

  for v_day in select generate_series('2026-12-10'::date, '2026-12-31'::date, interval '1 day')::date loop
    v_a := tests.g1_answer(v_day);
    assert v_a is not null, format('a puzzle on %s', v_day);
    assert not exists (
      select 1 from public.daily_puzzles d
      where d.game_id = 'guess_player' and d.footballer_id = v_a
        and d.day <> v_day and abs(d.day - v_day) < 7), format('%s repeats within 7 days of %s', v_a, v_day);
  end loop;

  -- A late pick between days already chosen doesn't repeat them either.
  delete from public.daily_puzzles where day = '2026-12-20';
  perform tests.act_as_service_role();
  perform public.games_ensure_puzzle('guess_player', '2026-12-20');
  perform tests.act_as_postgres();
  v_b := tests.g1_answer('2026-12-20');
  assert not exists (
    select 1 from public.daily_puzzles d
    where d.game_id = 'guess_player' and d.footballer_id = v_b and d.day <> '2026-12-20'
      and abs(d.day - '2026-12-20'::date) < 7), 'a late pick looks both ways';
end;
$$;

-- ---- The same puzzle for everyone; the app never reads the answer ------------------
do $$
declare
  a uuid := tests.g1_user('g1-a@futty.test');
  b uuid := tests.g1_user('g1-b@futty.test');
  v_a jsonb;
  v_b jsonb;
  v_error text;
  v_count integer;
begin
  v_a := tests.g1_json(format($q$select public.game_start_for(%L, 'guess_player', '2026-12-10 09:00+02')$q$, a));
  v_b := tests.g1_json(format($q$select public.game_start_for(%L, 'guess_player', '2026-12-10 21:00+02')$q$, b));
  assert v_a->'clues' = v_b->'clues', 'both players get the same puzzle';
  assert (select count(*) from public.game_plays gp
          join public.daily_puzzles d on d.id = gp.puzzle_id where d.day = '2026-12-10') = 2, 'one puzzle, two plays';
  assert jsonb_array_length(v_a->'clues') = 1, 'one clue at the start';
  assert v_a->'answer' = 'null'::jsonb, 'no answer while playing';
  assert v_a::text not like '%' || tests.g1_answer('2026-12-10') || '%', 'the answer id is nowhere in the play';

  -- Players can't read puzzles at all.
  v_error := tests.g1_as(a, 'select * from public.daily_puzzles');
  assert v_error like '%permission denied%', format('puzzles hidden: %s', v_error);
  -- Nor write plays directly.
  v_error := tests.g1_as(a, format($q$update public.game_plays set status = 'won' where profile_id = %L$q$, a));
  assert v_error like '%permission denied%', format('no direct writes: %s', v_error);
  -- Nor see another player's plays.
  perform tests.act_as(a);
  select count(*) into v_count from public.game_plays;
  perform tests.act_as_postgres();
  assert v_count = 1, format('own plays only: %s', v_count);
end;
$$;

-- ---- Guesses are checked on the server; wrong ones cost a life -----------------------
do $$
declare
  p uuid := tests.g1_user('g1-guess@futty.test');
  v jsonb;
  v_answer text := tests.g1_answer('2026-12-10');
  v_wrong1 text := tests.g1_wrong('2026-12-10');
  v_error text;
begin
  perform tests.g1_json(format($q$select public.game_start_for(%L, 'guess_player', '2026-12-10 10:00+02')$q$, p));

  v := tests.g1_json(format($q$select public.game_guess_for(%L, 'guess_player', %L, '2026-12-10 10:01+02')$q$, p, v_wrong1));
  assert v->>'status' = 'playing', 'still playing after one wrong guess';
  assert (v->>'livesLeft')::integer = 2, 'a wrong guess costs a life';
  assert jsonb_array_length(v->'clues') = 2, 'and shows the next clue';
  assert v->'answer' = 'null'::jsonb, 'no answer yet';
  assert v->'guesses'->0->>'id' = v_wrong1, 'the guess is kept';

  v_error := tests.g1_sr(format($q$select public.game_guess_for(%L, 'guess_player', %L, '2026-12-10 10:02+02')$q$, p, v_wrong1));
  assert v_error = 'already_guessed', format('same guess twice: %s', v_error);
  v_error := tests.g1_sr(format($q$select public.game_guess_for(%L, 'guess_player', 'Q1', '2026-12-10 10:02+02')$q$, p));
  assert v_error = 'unknown_footballer', format('unknown footballer: %s', v_error);

  v := tests.g1_json(format($q$select public.game_next_clue_for(%L, 'guess_player', '2026-12-10 10:03+02')$q$, p));
  assert jsonb_array_length(v->'clues') = 3, 'next clue';
  assert (v->>'livesLeft')::integer = 2, 'a clue costs no life';

  v := tests.g1_json(format($q$select public.game_guess_for(%L, 'guess_player', %L, '2026-12-10 10:04+02')$q$, p, v_answer));
  assert v->>'status' = 'won', 'the right answer wins';
  assert v->'answer'->>'id' = v_answer, 'the answer once finished';
  -- Bug hunt 12 Dec (bug 19): only Career path shows every clue once over;
  -- Guess the player's unrevealed clues stay hidden.
  assert jsonb_array_length(v->'clues') = (v->>'cluesShown')::integer, 'Guess the player: only the clues revealed';
  assert (select finished_at from public.game_plays where profile_id = p) = '2026-12-10 10:04+02', 'finished then';

  -- No double play.
  v_error := tests.g1_sr(format($q$select public.game_start_for(%L, 'guess_player', '2026-12-10 11:00+02')$q$, p));
  assert v_error = 'already_played', format('start again: %s', v_error);
  v_error := tests.g1_sr(format($q$select public.game_guess_for(%L, 'guess_player', %L, '2026-12-10 11:00+02')$q$, p, v_wrong1));
  assert v_error = 'already_played', format('guess again: %s', v_error);
  v_error := tests.g1_sr(format($q$select public.game_next_clue_for(%L, 'guess_player', '2026-12-10 11:00+02')$q$, p));
  assert v_error = 'already_played', format('clue again: %s', v_error);
  assert (select count(*) from public.game_plays where profile_id = p) = 1, 'one play';

  -- Its state still reads, with the answer.
  v := tests.g1_json(format($q$select public.game_state_for(%L, 'guess_player', '2026-12-10 12:00+02')$q$, p));
  assert v->>'status' = 'won' and v->'answer'->>'id' = v_answer, 'finished state';

  -- Next Cyprus day: a new puzzle to play.
  v := tests.g1_json(format($q$select public.game_state_for(%L, 'guess_player', '2026-12-11 00:00+02')$q$, p));
  assert v is null, 'not started tomorrow';
  v_error := tests.g1_sr(format($q$select public.game_guess_for(%L, 'guess_player', %L, '2026-12-11 00:00+02')$q$, p, v_wrong1));
  assert v_error = 'not_started', format('guess before start: %s', v_error);
  v_error := tests.g1_sr(format($q$select public.game_start_for(%L, 'nope', '2026-12-11 00:00+02')$q$, p));
  assert v_error = 'unknown_game', format('unknown game: %s', v_error);
end;
$$;

-- ---- Three wrong guesses lose; Premium has 3; Premium Plus is unlimited --------------
do $$
declare
  basic uuid := tests.g1_user('g1-basic@futty.test');
  prem uuid := tests.g1_user('g1-prem@futty.test');
  plus uuid := tests.g1_user('g1-plus@futty.test');
  v_user uuid;
  v jsonb;
  v_guessed text[];
  v_wrong text;
  i integer;
begin
  update public.profiles set is_premium = true where id = prem;
  update public.profiles set premium_tier = 'premium_plus' where id = plus;

  foreach v_user in array array[basic, prem] loop
    perform tests.g1_json(format($q$select public.game_start_for(%L, 'guess_player', '2026-12-10 10:00+02')$q$, v_user));
    v_guessed := '{}';
    for i in 1..3 loop
      v_wrong := tests.g1_wrong('2026-12-10', v_guessed);
      v_guessed := v_guessed || v_wrong;
      v := tests.g1_json(format($q$select public.game_guess_for(%L, 'guess_player', %L, '2026-12-10 10:0%s+02')$q$, v_user, v_wrong, i));
    end loop;
    assert v->>'status' = 'lost', 'three wrong guesses lose';
    assert (v->>'livesLeft')::integer = 0, 'no lives left';
    assert v->'answer'->>'id' = tests.g1_answer('2026-12-10'), 'the answer once lost';
    assert (tests.g1_json(format($q$select public.games_today_for(%L, '2026-12-10 12:00+02')$q$, v_user))
      ->'games'->0->>'status') = 'lost', 'the hub shows it lost';
  end loop;

  perform tests.g1_json(format($q$select public.game_start_for(%L, 'guess_player', '2026-12-10 10:00+02')$q$, plus));
  v_guessed := '{}';
  for i in 1..5 loop
    v_wrong := tests.g1_wrong('2026-12-10', v_guessed);
    v_guessed := v_guessed || v_wrong;
    v := tests.g1_json(format($q$select public.game_guess_for(%L, 'guess_player', %L, '2026-12-10 10:0%s+02')$q$, plus, v_wrong, i));
  end loop;
  assert v->>'status' = 'playing', 'Premium Plus keeps playing after 5 wrong guesses';
  assert v->'livesLeft' = 'null'::jsonb and (v->>'unlimitedLives')::boolean, 'unlimited lives';
  assert jsonb_array_length(v->'clues') = 5, 'never more than five clues';

  v := tests.g1_json(format($q$select public.games_today_for(%L, '2026-12-10 12:00+02')$q$, basic));
  assert (v->>'livesPerDay')::integer = 3 and not (v->>'unlimitedLives')::boolean, 'Basic: 3';
end;
$$;

-- ---- The hub, yesterday's answers and the streak at the Cyprus day change -----------
do $$
declare
  p uuid := tests.g1_user('g1-streak@futty.test');
  v jsonb;
  v_day date;
begin
  v := tests.g1_json(format($q$select public.games_today_for(%L, '2026-12-10 08:00+02')$q$, p));
  assert v->>'day' = '2026-12-10', 'the Cyprus day';
  assert (v->>'resetsAt')::timestamptz = '2026-12-11 00:00+02', 'resets at midnight in Cyprus';
  assert (v->>'streak')::integer = 0 and not (v->>'playedToday')::boolean, 'no streak yet';
  assert v->'games'->0->>'id' = 'guess_player' and v->'games'->0->>'status' = 'play', 'Play';
  assert (v->'games'->0->>'livesLeft')::integer = 3, '3 lives';
  assert v::text not like '%' || tests.g1_answer('2026-12-10') || '%', 'no answer on the hub';

  -- Win on the 10th, 11th and 12th.
  foreach v_day in array array['2026-12-10', '2026-12-11', '2026-12-12']::date[] loop
    perform tests.g1_json(format($q$select public.game_start_for(%L, 'guess_player', %L)$q$, p, v_day + time '20:00' at time zone 'Asia/Nicosia'));
    perform tests.g1_json(format($q$select public.game_guess_for(%L, 'guess_player', %L, %L)$q$, p, tests.g1_answer(v_day), v_day + time '20:01' at time zone 'Asia/Nicosia'));
  end loop;

  v := tests.g1_json(format($q$select public.games_today_for(%L, '2026-12-12 23:59+02')$q$, p));
  assert (v->>'streak')::integer = 3 and (v->>'playedToday')::boolean, 'three days in a row';

  -- 00:30 Cyprus on the 13th is 22:30 UTC on the 12th: a new Cyprus day, the
  -- streak still kept (today isn't over), and nothing played yet.
  v := tests.g1_json(format($q$select public.games_today_for(%L, '2026-12-13 00:30+02')$q$, p));
  assert (v->>'streak')::integer = 3, 'kept through the day after';
  assert not (v->>'playedToday')::boolean, 'not played on the 13th yet';
  assert v->'games'->0->>'status' = 'play', 'a new game to play';
  v := tests.g1_json(format($q$select public.games_today_for(%L, '2026-12-13 23:59+02')$q$, p));
  assert (v->>'streak')::integer = 3, 'kept until 23:59 in Cyprus';

  -- Missed the 13th: broken at 00:00 on the 14th.
  v := tests.g1_json(format($q$select public.games_today_for(%L, '2026-12-14 00:00+02')$q$, p));
  assert (v->>'streak')::integer = 0, 'broken after a missed Cyprus day';

  -- A lost game counts too.
  perform tests.g1_json(format($q$select public.game_start_for(%L, 'guess_player', '2026-12-14 09:00+02')$q$, p));
  perform tests.g1_json(format($q$select public.game_guess_for(%L, 'guess_player', %L, '2026-12-14 09:01+02')$q$, p, tests.g1_wrong('2026-12-14')));
  v := tests.g1_json(format($q$select public.games_today_for(%L, '2026-12-14 09:02+02')$q$, p));
  assert (v->>'streak')::integer = 0, 'a started game is not a finished one';
  perform tests.g1_json(format($q$select public.game_guess_for(%L, 'guess_player', %L, '2026-12-14 09:03+02')$q$, p, tests.g1_wrong('2026-12-14', array[tests.g1_wrong('2026-12-14')])));
  perform tests.g1_json(format($q$select public.game_guess_for(%L, 'guess_player', %L, '2026-12-14 09:04+02')$q$, p,
    tests.g1_wrong('2026-12-14', array[tests.g1_wrong('2026-12-14'), tests.g1_wrong('2026-12-14', array[tests.g1_wrong('2026-12-14')])])));
  v := tests.g1_json(format($q$select public.games_today_for(%L, '2026-12-14 09:05+02')$q$, p));
  assert v->'games'->0->>'status' = 'lost', 'lost';
  assert (v->>'streak')::integer = 1, 'a lost game keeps a streak';

  -- Yesterday's answers: only days already over in Cyprus.
  v := tests.g1_json(format($q$select public.games_yesterday_for(%L, '2026-12-13 00:00+02')$q$, p));
  assert jsonb_array_length(v) = 1, 'one game';
  assert v->0->>'day' = '2026-12-12' and v->0->'answer'->>'id' = tests.g1_answer('2026-12-12'), 'the 12th';
  assert v->0->>'yourStatus' = 'won', 'how you did';
  v := tests.g1_json(format($q$select public.games_yesterday_for(%L, '2026-12-12 23:59+02')$q$, p));
  assert v->0->>'day' = '2026-12-11', 'the 12th is not over at 23:59';
  assert v::text not like '%' || tests.g1_answer('2026-12-12') || '%'
    or tests.g1_answer('2026-12-12') = tests.g1_answer('2026-12-11'), 'today''s answer never in yesterday''s list';
end;
$$;

-- ---- The job makes today's puzzle on the first read if it's late -------------------
do $$
declare
  p uuid := tests.g1_user('g1-late@futty.test');
  v jsonb;
begin
  assert tests.g1_answer('2027-01-05') is null, 'no puzzle yet';
  v := tests.g1_json(format($q$select public.games_today_for(%L, '2027-01-05 07:00+02')$q$, p));
  assert tests.g1_answer('2027-01-05') is not null, 'made on the first read';
  assert (v->'games'->0->>'available')::boolean, 'available';

  -- No footballers: no puzzle, and a clear error.
  delete from public.game_plays;
  delete from public.daily_puzzles;
  delete from public.footballers;
  v := tests.g1_json(format($q$select public.games_today_for(%L, '2027-01-06 07:00+02')$q$, p));
  assert not (v->'games'->0->>'available')::boolean, 'nothing to play';
  assert tests.g1_sr(format($q$select public.game_start_for(%L, 'guess_player', '2027-01-06 07:00+02')$q$, p)) = 'no_puzzle',
    'no puzzle';
end;
$$;

-- ---- Who may call what --------------------------------------------------------------
do $$
declare
  p uuid := tests.g1_user('g1-who@futty.test');
  kid uuid := tests.create_user('g1-kid@futty.test');
  v_fn text;
  v_error text;
  v jsonb;
begin
  -- The app's functions: signed in only; the time is always the server's.
  foreach v_fn in array array['games_today()', 'games_yesterday()', $q$game_state('guess_player')$q$,
    $q$game_start('guess_player')$q$, $q$game_next_clue('guess_player')$q$, $q$game_guess('guess_player', 'Q8001')$q$] loop
    v_error := tests.g1_as(null, 'select public.' || v_fn);
    assert v_error like '%permission denied%', format('anon %s: %s', v_fn, v_error);
  end loop;

  -- Internal functions: service_role only.
  foreach v_fn in array array[
    $q$games_pick_puzzles(now(), 1)$q$, $q$games_ensure_puzzle('guess_player', current_date)$q$,
    format($q$games_today_for(%L, now())$q$, p), format($q$game_start_for(%L, 'guess_player', now())$q$, p),
    format($q$game_guess_for(%L, 'guess_player', 'Q8001', now())$q$, p),
    format($q$game_next_clue_for(%L, 'guess_player', now())$q$, p),
    format($q$game_state_for(%L, 'guess_player', now())$q$, p),
    format($q$games_yesterday_for(%L, now())$q$, p), format($q$games_streak_for(%L, now())$q$, p),
    format($q$games_unlimited_lives(%L)$q$, p), 'games_me()'] loop
    v_error := tests.g1_as(p, 'select public.' || v_fn);
    assert v_error like '%permission denied%', format('authenticated %s: %s', v_fn, v_error);
  end loop;

  -- The app's functions work for a signed-in player (on today's real date).
  perform tests.act_as_service_role();
  perform public.import_footballers(jsonb_build_array(jsonb_build_object(
    'id', 'Q8050', 'name', 'Real Today', 'nationalityName', 'Spain', 'position', 'MID',
    'birthYear', 1990, 'activeFrom', 2008, 'fame', 5, 'shirtColours', jsonb_build_array('#AA151B'))));
  perform tests.act_as(p);
  v := public.games_today();
  assert v->'games'->0->>'status' = 'play', 'games_today as a player';
  v := public.game_start('guess_player');
  assert v->>'status' = 'playing', 'game_start as a player';
  v := public.game_guess('guess_player', 'Q8050');
  assert v->>'status' = 'won', 'the only footballer is the answer';
  perform tests.act_as_postgres();

  -- A locked account (under 14, A2: an existing player whose date of birth
  -- says so) can't play.
  -- (Set directly: tests.create_user gives him an adult date of birth, which
  -- set_date_of_birth can't change.)
  update public.profiles set date_of_birth = (current_date - interval '10 years')::date where id = kid;
  v_error := tests.g1_as(kid, $q$select public.game_start('guess_player')$q$);
  assert v_error = 'too_young', format('too young: %s', v_error);
end;
$$;

rollback;
