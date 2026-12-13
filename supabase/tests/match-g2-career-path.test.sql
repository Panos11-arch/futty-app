-- G2: Career path. A footballer's clubs in order, one at a time from the
-- first; Next club shows one more; a wrong guess costs a life and shows the
-- next club. Same engine, lives and streak as G1 (match-g1-games.test.sql).
-- Clubs: senior first teams only (no national, reserve, youth or academy sides),
-- loans kept, back-to-back spells merged by the import; a puzzle needs at least 3 clubs.
-- No points until G5. Decisions: Dimitris, 28 November 2026.
begin;

create function tests.g2_as(p_user uuid, p_sql text)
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

create function tests.g2_sr(p_sql text)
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

create function tests.g2_json(p_sql text)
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

create function tests.g2_user(p_email text)
returns uuid
language sql
as $$
  select tests.create_user(p_email, jsonb_build_object('date_of_birth', '1995-05-05', 'full_name', 'Test Player'));
$$;

create function tests.g2_answer(p_day date, p_game text default 'career_path')
returns text
language sql
as $$ select footballer_id from public.daily_puzzles where game_id = p_game and day = p_day $$;

create function tests.g2_wrong(p_day date, p_not text[] default '{}')
returns text
language sql
as $$
  select id from public.footballers
  where id <> tests.g2_answer(p_day) and id <> all (p_not)
  order by id limit 1;
$$;

-- n clubs for a footballer: "Club <k>.<last two digits of id>", one season each from 2000.
create function tests.g2_clubs(p_id text, p_n integer)
returns jsonb
language sql
as $$
  select jsonb_build_object('footballerId', p_id, 'clubs', coalesce(jsonb_agg(jsonb_build_object(
      'clubId', 'Q7' || k, 'name', 'Club ' || k || '.' || right(p_id, 2), 'from', 1999 + k, 'to', 2000 + k) order by k), '[]'))
  from generate_series(1, p_n) k;
$$;

-- Only this test's footballers. Q9001..Q9008 have 3..10 clubs; Q9009 has 2
-- and Q9010 none: never a Career path answer.
do $$
begin
  delete from public.game_plays;
  delete from public.daily_puzzles;
  delete from public.footballers;
  -- G3's games have their own tests (match-g3-grid-and-quiz.test.sql).
  update public.games set active = false where id in ('grid', 'quiz');
  -- No reward videos here: a lost play shows its answer at once (G4b has its own tests).
  update public.app_rules set games_reward_lives_per_day = 0;
  perform tests.act_as_service_role();
  perform public.import_footballers((
    select jsonb_agg(jsonb_build_object(
      'id', 'Q90' || lpad(i::text, 2, '0'), 'name', 'Player ' || i, 'nationalityId', 'Q29',
      'nationalityName', 'Spain', 'position', 'MID', 'birthYear', 1980 + i,
      'activeFrom', 2000, 'activeTo', 2015, 'fame', case when i >= 9 then 900 + i else 100 + i end,
      'shirtColours', jsonb_build_array('#AA151B')))
    from generate_series(1, 10) i));
  perform public.import_footballer_clubs((
    select jsonb_agg(tests.g2_clubs('Q90' || lpad(i::text, 2, '0'), case when i = 9 then 2 else i + 2 end))
    from generate_series(1, 9) i));
  perform tests.act_as_postgres();
  assert (select count(*) from public.footballer_clubs) = 2 + (select sum(i + 2) from generate_series(1, 8) i),
    'clubs loaded';
  assert exists (select 1 from public.games where id = 'career_path' and title = 'Career path'
    and subtitle = 'Clubs in order' and sort_order = 2 and active), 'the game is on the hub, second';
end;
$$;

-- ---- The import: replaces a footballer's clubs, service_role only -----------------
do $$
declare
  p uuid := tests.g2_user('g2-import@futty.test');
  v_count integer;
  v_error text;
begin
  perform tests.act_as_service_role();
  v_count := public.import_footballer_clubs(jsonb_build_array(jsonb_build_object('footballerId', 'Q9010',
    'clubs', jsonb_build_array(
      jsonb_build_object('clubId', 'Q1', 'name', 'Old', 'from', 1990, 'to', 1991),
      jsonb_build_object('clubId', 'Q2', 'name', 'Older', 'from', 1992, 'to', null)))));
  assert v_count = 2, format('two clubs written: %s', v_count);
  -- A re-import replaces them (nothing left over), in the order given.
  v_count := public.import_footballer_clubs(jsonb_build_array(jsonb_build_object('footballerId', 'Q9010',
    'clubs', jsonb_build_array(jsonb_build_object('clubId', 'Q3', 'name', 'New', 'from', 1995, 'to', 1996)))));
  perform tests.act_as_postgres();
  assert v_count = 1, 'one club written';
  assert (select array_agg(club_name order by ord) from public.footballer_clubs where footballer_id = 'Q9010')
    = array['New'], 'replaced, not added';
  -- An unknown footballer, or bad rows, are refused; nothing is half written.
  v_error := tests.g2_sr($q$select public.import_footballer_clubs('[{"footballerId": "Q1", "clubs": []}]')$q$);
  assert v_error like '%foreign key%' or v_error = 'unknown_footballer', format('unknown footballer: %s', v_error);
  v_error := tests.g2_sr($q$select public.import_footballer_clubs('{}')$q$);
  assert v_error = 'invalid_rows', format('not an array: %s', v_error);
  v_error := tests.g2_sr($q$select public.import_footballer_clubs('[{"footballerId": "Q9010", "clubs": [{"clubId": "x", "name": "Bad", "from": 1990}]}]')$q$);
  assert v_error is not null, 'a club id that is not a Wikidata id is refused';
  v_error := tests.g2_sr($q$select public.import_footballer_clubs('[{"footballerId": "Q9010", "clubs": [{"clubId": "Q5", "name": " ", "from": 1990}]}]')$q$);
  assert v_error is not null, 'a club with no name is refused';
  assert (select array_agg(club_name order by ord) from public.footballer_clubs where footballer_id = 'Q9010')
    = array['New'], 'a refused import changes nothing';

  -- Players can't import, and can't read anyone's clubs (that would give
  -- the answer away): only the game functions read them.
  v_error := tests.g2_as(p, $q$select public.import_footballer_clubs('[]')$q$);
  assert v_error like '%permission denied%', format('authenticated import: %s', v_error);
  v_error := tests.g2_as(null, $q$select public.import_footballer_clubs('[]')$q$);
  assert v_error like '%permission denied%', format('anon import: %s', v_error);
  v_error := tests.g2_as(p, 'select * from public.footballer_clubs');
  assert v_error like '%permission denied%', format('clubs hidden: %s', v_error);
  v_error := tests.g2_as(null, 'select * from public.footballer_clubs');
  assert v_error like '%permission denied%', format('clubs hidden from anon: %s', v_error);
  v_error := tests.g2_as(p, $q$select public.games_career_path_clues('Q9001')$q$);
  assert v_error like '%permission denied%', format('clues are internal: %s', v_error);

  -- A footballer's clubs go with them.
  perform tests.act_as_service_role();
  perform public.import_footballer_clubs(jsonb_build_array(jsonb_build_object('footballerId', 'Q9010', 'clubs', '[]'::jsonb)));
  perform tests.act_as_postgres();
  assert not exists (select 1 from public.footballer_clubs where footballer_id = 'Q9010'), 'an empty list clears them';
end;
$$;

-- ---- Picking: only footballers with 3+ clubs; clues are the clubs in order ----------
do $$
declare
  v_puzzle public.daily_puzzles;
  v_day date;
  v_a text;
begin
  perform tests.act_as_service_role();
  for v_day in select generate_series('2026-12-01'::date, '2026-12-31'::date, interval '1 day')::date loop
    perform public.games_pick_puzzles(v_day::timestamp at time zone 'Asia/Nicosia', 0);
  end loop;
  perform tests.act_as_postgres();

  for v_day in select generate_series('2026-12-01'::date, '2026-12-31'::date, interval '1 day')::date loop
    v_a := tests.g2_answer(v_day);
    assert v_a is not null, format('a career puzzle on %s', v_day);
    assert v_a not in ('Q9009', 'Q9010'), format('fewer than 3 clubs is never an answer (%s)', v_a);
    assert not exists (
      select 1 from public.daily_puzzles d
      where d.game_id = 'career_path' and d.footballer_id = v_a
        and d.day <> v_day and abs(d.day - v_day) < 7), format('%s repeats within 7 days of %s', v_a, v_day);
    -- Guess the player is unchanged: still five clues, and Q9009/Q9010 (the
    -- most famous, all clues known) are in its pool.
    assert jsonb_array_length((select clues from public.daily_puzzles where game_id = 'guess_player' and day = v_day)) = 5,
      'Guess the player keeps its five clues';
  end loop;
  assert exists (select 1 from public.daily_puzzles where game_id = 'guess_player' and footballer_id in ('Q9009', 'Q9010')),
    'Guess the player''s pool doesn''t need clubs';

  select * into v_puzzle from public.daily_puzzles where game_id = 'career_path' and day = '2026-12-10';
  assert jsonb_array_length(v_puzzle.clues) = (select count(*) from public.footballer_clubs where footballer_id = v_puzzle.footballer_id),
    'one clue per club';
  assert (select array_agg(c->>'kind' order by o) filter (where c->>'kind' <> 'club') from jsonb_array_elements(v_puzzle.clues) with ordinality t(c, o)) is null,
    'every clue is a club';
  assert (select array_agg(c->'value'->>'name' order by o) from jsonb_array_elements(v_puzzle.clues) with ordinality t(c, o))
    = (select array_agg(club_name order by ord) from public.footballer_clubs where footballer_id = v_puzzle.footballer_id),
    'the clubs in career order';
  assert v_puzzle.clues->0->'value' = jsonb_build_object('name', 'Club 1.' || right(v_puzzle.footballer_id, 2), 'from', 2000, 'to', 2001),
    format('the first club with its years: %s', v_puzzle.clues->0);
  assert v_puzzle.clues::text not like '%clubId%', 'no Wikidata ids in clues';
end;
$$;

-- ---- One club at a time; wrong guesses cost a life and show the next club -----------
-- The player sees 3 clubs before winning (first, Next club, a wrong guess), so
-- "the whole career once won" needs more than 3: the first December day whose
-- random answer has at least 4 clubs (one clue per club, checked above).
do $$
declare
  p uuid := tests.g2_user('g2-play@futty.test');
  v jsonb;
  v_day date := (select d.day from public.daily_puzzles d
    where d.game_id = 'career_path' and d.day between '2026-12-01' and '2026-12-31'
      and jsonb_array_length(d.clues) >= 4 order by d.day limit 1);
  v_answer text := tests.g2_answer(v_day);
  v_wrong text := tests.g2_wrong(v_day);
  v_first jsonb := (select clues->0 from public.daily_puzzles where game_id = 'career_path' and day = v_day);
begin
  assert v_day is not null, 'a December puzzle with at least 4 clubs';
  v := tests.g2_json(format($q$select public.game_start_for(%L, 'career_path', %L)$q$, p, v_day + time '10:00' at time zone 'Asia/Nicosia'));
  assert v->>'gameId' = 'career_path' and v->>'status' = 'playing', 'started';
  -- Futty Games v2 adds the club's badge (clubId, shortName, colours) to each club.
  assert jsonb_array_length(v->'clues') = 1 and v->'clues'->0 @> v_first, 'only the first club at the start';
  assert (v->>'livesLeft')::integer = 3, '3 lives';
  assert v->'answer' = 'null'::jsonb, 'no answer while playing';
  assert v::text not like '%' || v_answer || '%', 'the answer id is nowhere in the play';

  v := tests.g2_json(format($q$select public.game_next_clue_for(%L, 'career_path', %L)$q$, p, v_day + time '10:01' at time zone 'Asia/Nicosia'));
  assert jsonb_array_length(v->'clues') = 2 and (v->>'cluesShown')::integer = 2, 'Next club shows one more';
  assert (v->>'livesLeft')::integer = 3, 'Next club costs no life';

  v := tests.g2_json(format($q$select public.game_guess_for(%L, 'career_path', %L, %L)$q$, p, v_wrong, v_day + time '10:02' at time zone 'Asia/Nicosia'));
  assert v->>'status' = 'playing', 'still playing';
  assert (v->>'livesLeft')::integer = 2, 'a wrong guess costs a life';
  assert jsonb_array_length(v->'clues') = 3, 'and shows the next club';

  v := tests.g2_json(format($q$select public.game_guess_for(%L, 'career_path', %L, %L)$q$, p, v_answer, v_day + time '10:03' at time zone 'Asia/Nicosia'));
  assert v->>'status' = 'won', 'the right footballer wins';
  assert v->'answer'->>'id' = v_answer, 'the answer once finished';
  -- Android bug hunt 12 Dec (bug 19): once won, the whole career, every club.
  assert jsonb_array_length(v->'clues') = jsonb_array_length((select clues from public.daily_puzzles where game_id = 'career_path' and day = v_day))
         and jsonb_array_length(v->'clues') > (v->>'cluesShown')::integer,
    format('the whole career once won: %s clubs', jsonb_array_length(v->'clues'));

  -- Lives are per game: Guess the player still has all three.
  v := tests.g2_json(format($q$select public.games_today_for(%L, %L)$q$, p, v_day + time '10:05' at time zone 'Asia/Nicosia'));
  assert (select g->>'status' from jsonb_array_elements(v->'games') g where g->>'id' = 'career_path') = 'won', 'hub: won';
  assert (select (g->>'livesLeft')::integer from jsonb_array_elements(v->'games') g where g->>'id' = 'guess_player') = 3,
    'lives are per game';
  assert (select array_agg(g->>'id' order by o) from jsonb_array_elements(v->'games') with ordinality t(g, o))
    = array['guess_player', 'career_path'], 'both games, Career path second';
  assert v::text not like '%Q90%', 'no footballer on the hub';
  assert (v->>'streak')::integer = 1, 'a finished Career path counts for the streak';
end;
$$;

-- ---- Three wrong guesses lose; Premium Plus goes past six clubs ---------------------
do $$
declare
  basic uuid := tests.g2_user('g2-basic@futty.test');
  plus uuid := tests.g2_user('g2-plus@futty.test');
  v jsonb;
  v_guessed text[] := '{}';
  v_wrong text;
  v_day date;
  v_total integer;
  i integer;
begin
  perform tests.g2_json(format($q$select public.game_start_for(%L, 'career_path', '2026-12-10 10:00+02')$q$, basic));
  for i in 1..3 loop
    v_wrong := tests.g2_wrong('2026-12-10', v_guessed);
    v_guessed := v_guessed || v_wrong;
    v := tests.g2_json(format($q$select public.game_guess_for(%L, 'career_path', %L, '2026-12-10 10:0%s+02')$q$, basic, v_wrong, i));
  end loop;
  assert v->>'status' = 'lost' and (v->>'livesLeft')::integer = 0, 'three wrong guesses lose';
  -- Lost with a reward video still to watch: not finished, so no extra clubs (bug hunt 12 Dec).
  assert v->'reward'->>'canWatch' <> 'true' or jsonb_array_length(v->'clues') = (v->>'cluesShown')::integer,
    'a play that can still go on shows only the clubs revealed';
  assert v->'answer'->>'id' = tests.g2_answer('2026-12-10'), 'the answer once lost';
  assert tests.g2_sr(format($q$select public.game_guess_for(%L, 'career_path', %L, '2026-12-10 11:00+02')$q$, basic, tests.g2_answer('2026-12-10')))
    = 'already_played', 'no second go the same day';

  -- A day whose answer has more than six clubs: every club can be shown.
  select d.day into v_day from public.daily_puzzles d
  where d.game_id = 'career_path' and jsonb_array_length(d.clues) > 6 order by d.day limit 1;
  assert v_day is not null, 'a puzzle with more than six clubs';
  v_total := jsonb_array_length((select clues from public.daily_puzzles where game_id = 'career_path' and day = v_day));
  update public.profiles set premium_tier = 'premium_plus' where id = plus;
  perform tests.g2_json(format($q$select public.game_start_for(%L, 'career_path', %L)$q$, plus, v_day + time '09:00' at time zone 'Asia/Nicosia'));
  v_guessed := '{}';
  -- One wrong guess per club shows every club (the first is shown at the
  -- start); the 9 other footballers are enough for up to 10 clubs.
  for i in 1..least(v_total, 9) loop
    v_wrong := tests.g2_wrong(v_day, v_guessed);
    v_guessed := v_guessed || v_wrong;
    v := tests.g2_json(format($q$select public.game_guess_for(%L, 'career_path', %L, %L)$q$, plus, v_wrong, v_day + time '09:30' at time zone 'Asia/Nicosia'));
  end loop;
  assert v->>'status' = 'playing', 'Premium Plus is never out of lives';
  assert v->'livesLeft' = 'null'::jsonb, 'unlimited';
  assert jsonb_array_length(v->'clues') = v_total and (v->>'cluesTotal')::integer = v_total,
    format('all %s clubs, never more', v_total);
  v := tests.g2_json(format($q$select public.game_next_clue_for(%L, 'career_path', %L)$q$, plus, v_day + time '09:40' at time zone 'Asia/Nicosia'));
  assert (v->>'cluesShown')::integer = v_total, 'Next club stops at the last';
end;
$$;

-- ---- Yesterday's answers include Career path; none when nobody qualifies ------------
do $$
declare
  p uuid := tests.g2_user('g2-yesterday@futty.test');
  v jsonb;
begin
  v := tests.g2_json(format($q$select public.games_yesterday_for(%L, '2026-12-11 08:00+02')$q$, p));
  assert (select g->'answer'->>'id' from jsonb_array_elements(v) g where g->>'gameId' = 'career_path')
    = tests.g2_answer('2026-12-10'), 'yesterday''s career answer';

  -- No footballer with 3 clubs: Career path has nothing to play; Guess the
  -- player still does.
  delete from public.footballer_clubs;
  v := tests.g2_json(format($q$select public.games_today_for(%L, '2027-02-01 08:00+02')$q$, p));
  assert not (select (g->>'available')::boolean from jsonb_array_elements(v->'games') g where g->>'id' = 'career_path'),
    'no career puzzle';
  assert (select (g->>'available')::boolean from jsonb_array_elements(v->'games') g where g->>'id' = 'guess_player'),
    'Guess the player still has one';
  assert tests.g2_sr(format($q$select public.game_start_for(%L, 'career_path', '2027-02-01 08:00+02')$q$, p)) = 'no_puzzle',
    'a clear error';
end;
$$;

-- ---- A signed-in player plays it through the app's functions ------------------------
do $$
declare
  p uuid := tests.g2_user('g2-app@futty.test');
  v jsonb;
begin
  delete from public.game_plays;
  delete from public.daily_puzzles;
  perform tests.act_as_service_role();
  perform public.import_footballer_clubs(jsonb_build_array(tests.g2_clubs('Q9001', 3)));
  perform tests.act_as_postgres();
  perform tests.act_as(p);
  v := public.game_start('career_path');
  assert v->>'status' = 'playing' and jsonb_array_length(v->'clues') = 1, 'game_start';
  v := public.game_next_clue('career_path');
  assert jsonb_array_length(v->'clues') = 2, 'game_next_clue';
  v := public.game_guess('career_path', 'Q9001');
  assert v->>'status' = 'won', 'the only footballer with 3 clubs is the answer';
  perform tests.act_as_postgres();
end;
$$;

rollback;
