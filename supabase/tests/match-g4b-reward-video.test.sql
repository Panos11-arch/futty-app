-- G4b: the reward video for an extra life (decided 22 November 2026; the
-- last life: Dimitris, 29 November 2026). A life only from AdMob's verified
-- callback (games_credit_reward, service role only), one per transaction, at
-- most 3 a day from videos across all games, never for Premium Plus. While a
-- video could still bring a lost play back, its answer is held.
begin;

create function tests.g4b_json(p_sql text)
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

create function tests.g4b_text(p_sql text)
returns text
language plpgsql
as $$
declare
  v_result text;
begin
  perform tests.act_as_service_role();
  execute p_sql into v_result;
  perform tests.act_as_postgres();
  return v_result;
end;
$$;

create function tests.g4b_sr(p_sql text)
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

create function tests.g4b_as(p_user uuid, p_sql text)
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

create function tests.g4b_user(p_email text)
returns uuid
language sql
as $$
  select tests.create_user(p_email, jsonb_build_object('date_of_birth', '1995-05-05', 'full_name', 'Test Player'));
$$;

create function tests.g4b_answer(p_day date)
returns text
language sql
as $$ select footballer_id from public.daily_puzzles where game_id = 'guess_player' and day = p_day $$;

-- The n-th footballer that isn't the day's answer.
create function tests.g4b_wrong(p_day date, p_n integer)
returns text
language sql
as $$
  select id from public.footballers
  where id <> tests.g4b_answer(p_day) and id like 'Q84%'
  order by id offset p_n - 1 limit 1;
$$;

-- Starts p_user's Guess the player on p_day and loses it (3 wrong).
create function tests.g4b_lose_guess(p_user uuid, p_day date)
returns jsonb
language plpgsql
as $$
declare
  t text := (p_day::timestamp + interval '10 hours') at time zone 'Asia/Nicosia';
  v jsonb;
begin
  perform tests.g4b_json(format($q$select public.game_start_for(%L, 'guess_player', %L)$q$, p_user, t));
  for i in 1..3 loop
    v := tests.g4b_json(format($q$select public.game_guess_for(%L, 'guess_player', %L, %L)$q$,
      p_user, tests.g4b_wrong(p_day, i), t));
  end loop;
  return v;
end;
$$;

create function tests.g4b_grant(p_user uuid, p_game text, p_now text)
returns uuid
language sql
as $$
  select (tests.g4b_json(format($q$select public.game_reward_start_for(%L, %L, %L)$q$, p_user, p_game, p_now))->>'grantId')::uuid;
$$;

create function tests.g4b_credit(p_grant uuid, p_user uuid, p_txn text, p_now text)
returns text
language sql
as $$
  select tests.g4b_text(format($q$select public.games_credit_reward(%L, %L, %L, '1111111111', %L)$q$,
    p_grant, p_user, p_txn, p_now));
$$;

-- Ten known footballers; Guess the player and Quiz on, the rest off.
do $$
begin
  delete from public.game_plays;
  delete from public.daily_puzzles;
  delete from public.footballers;
  update public.games set active = (id in ('guess_player', 'quiz', 'grid'));
  perform tests.act_as_service_role();
  perform public.import_footballers((
    select jsonb_agg(jsonb_build_object(
      'id', 'Q84' || lpad(i::text, 2, '0'), 'name', 'Player ' || i, 'nationalityId', 'Q29',
      'nationalityName', 'Spain', 'position', 'MID', 'birthYear', 1980 + i,
      'activeFrom', 2000 + i, 'activeTo', 2015 + i, 'fame', 100 + i,
      'shirtColours', jsonb_build_array('#AA151B')))
    from generate_series(1, 10) i));
  perform tests.act_as_postgres();
  assert (select games_reward_lives_per_day from public.app_rules) = 3, '3 lives a day from videos';
  assert (select games_lives_per_day from public.app_rules) = 3, '3 lives per game';
end;
$$;

-- ---- The last life: the answer held, a video offered ----------------------------
do $$
declare
  a uuid := tests.g4b_user('g4b-a@futty.test');
  v jsonb;
  v_grant uuid;
  v_again uuid;
  v_error text;
  t text := '2026-12-10 11:00+02';
begin
  v := tests.g4b_json(format($q$select public.game_start_for(%L, 'guess_player', %L)$q$, a, t));
  assert v->'reward'->>'canWatch' = 'false', 'playing: no video';
  assert (v->'reward'->>'perDay')::integer = 3 and (v->'reward'->>'usedToday')::integer = 0, 'reward counts';
  v_error := tests.g4b_sr(format($q$select public.game_reward_start_for(%L, 'guess_player', %L)$q$, a, t));
  assert v_error = 'not_out_of_lives', format('lives left: %s', v_error);

  v := tests.g4b_lose_guess(a, '2026-12-10');
  assert v->>'status' = 'lost' and (v->>'livesLeft')::integer = 0, 'no lives: lost';
  assert v->'answer' = 'null'::jsonb, 'the answer is held';
  assert v::text not like '%' || tests.g4b_answer('2026-12-10') || '"%', 'the answer id is nowhere in the play';
  assert v->'reward'->>'canWatch' = 'true', 'a video offered';
  assert v->>'answerShown' = 'false', 'answer not asked for';
  v := tests.g4b_json(format($q$select public.game_state_for(%L, 'guess_player', %L)$q$, a, t));
  assert v->'answer' = 'null'::jsonb, 'still held when read again';

  -- A pending grant; asking again gives the same one.
  v_grant := tests.g4b_grant(a, 'guess_player', t);
  v_again := tests.g4b_grant(a, 'guess_player', t);
  assert v_grant is not null and v_grant = v_again, 'one pending grant per play';
  assert (select status from public.game_reward_grants where id = v_grant) = 'pending', 'pending';
  assert (select day from public.game_reward_grants where id = v_grant) = '2026-12-10', 'the Cyprus day';

  -- Starting a grant gives nothing: only the callback does.
  v := tests.g4b_json(format($q$select public.game_state_for(%L, 'guess_player', %L)$q$, a, t));
  assert v->>'status' = 'lost' and (v->>'livesLeft')::integer = 0, 'no life before the callback';

  -- The verified callback: one life, back to playing.
  assert tests.g4b_credit(v_grant, a, 'txn-a-1', t) = 'credited', 'credited';
  v := tests.g4b_json(format($q$select public.game_state_for(%L, 'guess_player', %L)$q$, a, t));
  assert v->>'status' = 'playing' and (v->>'livesLeft')::integer = 1, 'one extra life, playing again';
  assert v->'answer' = 'null'::jsonb, 'no answer while playing';
  assert (v->'reward'->>'usedToday')::integer = 1, '1 of 3 used today';
  assert (select status from public.game_reward_grants where id = v_grant) = 'credited', 'grant credited';
  assert (select transaction_id from public.game_reward_grants where id = v_grant) = 'txn-a-1', 'transaction kept';
  assert (select finished_at from public.game_plays where profile_id = a) is null, 'not finished';

  -- The same callback again (AdMob retries): nothing more.
  assert tests.g4b_credit(v_grant, a, 'txn-a-1', t) = 'duplicate', 'same transaction: duplicate';
  -- The same grant with another transaction: refused.
  assert tests.g4b_credit(v_grant, a, 'txn-a-2', t) = 'not_pending', 'a grant gives one life';
  v := tests.g4b_json(format($q$select public.game_state_for(%L, 'guess_player', %L)$q$, a, t));
  assert (v->>'livesLeft')::integer = 1, 'still one life';

  -- The hub counts the extra life.
  v := tests.g4b_json(format($q$select public.games_today_for(%L, %L)$q$, a, t));
  assert (select (g->>'livesLeft')::integer from jsonb_array_elements(v->'games') g where g->>'id' = 'guess_player') = 1,
    'hub: one life left';

  -- One more wrong guess: lost again, held again.
  v := tests.g4b_json(format($q$select public.game_guess_for(%L, 'guess_player', %L, %L)$q$, a, tests.g4b_wrong('2026-12-10', 4), t));
  assert v->>'status' = 'lost' and (v->>'livesLeft')::integer = 0, 'the extra life used: lost';
  assert v->'answer' = 'null'::jsonb and v->'reward'->>'canWatch' = 'true', 'held again, 2 videos left';

  -- A right guess after a video wins.
  v_grant := tests.g4b_grant(a, 'guess_player', t);
  assert v_grant <> v_again, 'a new grant';
  assert tests.g4b_credit(v_grant, a, 'txn-a-3', t) = 'credited', 'second video';
  v := tests.g4b_json(format($q$select public.game_guess_for(%L, 'guess_player', %L, %L)$q$, a, tests.g4b_answer('2026-12-10'), t));
  assert v->>'status' = 'won' and v->'answer'->>'id' = tests.g4b_answer('2026-12-10'), 'won, answer shown';
  assert v->'reward'->>'canWatch' = 'false', 'won: no video';
end;
$$;

-- ---- Wrong grant, wrong player, unknown grant, no transaction -------------------------
do $$
declare
  a uuid := tests.g4b_user('g4b-owner@futty.test');
  b uuid := tests.g4b_user('g4b-other@futty.test');
  v_grant uuid;
  v_error text;
  t text := '2026-12-11 11:00+02';
begin
  perform tests.g4b_lose_guess(a, '2026-12-11');
  v_grant := tests.g4b_grant(a, 'guess_player', t);
  assert tests.g4b_credit(v_grant, b, 'txn-w-1', t) = 'wrong_user', 'another player''s grant';
  assert tests.g4b_credit(gen_random_uuid(), a, 'txn-w-2', t) = 'unknown_grant', 'unknown grant';
  v_error := tests.g4b_sr(format($q$select public.games_credit_reward(%L, %L, null, 'u', %L)$q$, v_grant, a, t));
  assert v_error = 'missing_transaction', format('no transaction: %s', v_error);
  assert (select status from public.game_reward_grants where id = v_grant) = 'pending', 'still pending';
  assert (select extra_lives from public.game_plays where profile_id = a) = 0, 'no life';

  -- Not started.
  v_error := tests.g4b_sr(format($q$select public.game_reward_start_for(%L, 'guess_player', %L)$q$, b, t));
  assert v_error = 'not_started', format('not started: %s', v_error);
end;
$$;

-- ---- At most 3 a day from videos, across games ----------------------------------------
do $$
declare
  a uuid := tests.g4b_user('g4b-cap@futty.test');
  v jsonb;
  v_grant uuid;
  v_error text;
  t text := '2026-12-12 11:00+02';
begin
  insert into public.daily_puzzles (game_id, day, board)
  select 'quiz', '2026-12-12', jsonb_build_object('questions', jsonb_agg(jsonb_build_object(
      'kind', 'position', 'subject', jsonb_build_object('name', 'Subject ' || i),
      'options', jsonb_build_array('GK', 'DEF', 'MID', 'FWD'), 'answer', i % 4) order by i))
  from generate_series(0, 9) i;

  -- Two videos in Guess the player.
  perform tests.g4b_lose_guess(a, '2026-12-12');
  assert tests.g4b_credit(tests.g4b_grant(a, 'guess_player', t), a, 'txn-c-1', t) = 'credited', 'video 1';
  perform tests.g4b_json(format($q$select public.game_guess_for(%L, 'guess_player', %L, %L)$q$, a, tests.g4b_wrong('2026-12-12', 4), t));
  assert tests.g4b_credit(tests.g4b_grant(a, 'guess_player', t), a, 'txn-c-2', t) = 'credited', 'video 2';
  perform tests.g4b_json(format($q$select public.game_guess_for(%L, 'guess_player', %L, %L)$q$, a, tests.g4b_wrong('2026-12-12', 5), t));

  -- The quiz: lost at the third wrong answer, held; the unanswered questions hidden.
  perform tests.g4b_json(format($q$select public.game_start_for(%L, 'quiz', %L)$q$, a, t));
  for i in 0..2 loop
    v := tests.g4b_json(format($q$select public.game_quiz_answer_for(%L, %s, %s, %L)$q$, a, i, (i + 1) % 4, t));
  end loop;
  assert v->>'status' = 'lost' and v->'reward'->>'canWatch' = 'true', 'quiz held';
  assert jsonb_array_length(v->'quiz'->'questions') = 4, 'held: only the answered and the next question';
  assert v->'quiz'->'questions'->3->'answer' = 'null'::jsonb, 'the next answer hidden';

  -- The third video goes to the quiz: one more answer.
  v_grant := tests.g4b_grant(a, 'quiz', t);
  assert tests.g4b_credit(v_grant, a, 'txn-c-3', t) = 'credited', 'video 3, another game';
  v := tests.g4b_json(format($q$select public.game_quiz_answer_for(%L, 3, 3, %L)$q$, a, t));
  assert v->>'status' = 'playing' and (v->'quiz'->>'score')::integer = 1 and (v->>'livesLeft')::integer = 1,
    'right after the video';
  assert (v->'reward'->>'usedToday')::integer = 3, '3 of 3 used today';

  -- Guess the player is still lost, but no video is left: the answer shows.
  v := tests.g4b_json(format($q$select public.game_state_for(%L, 'guess_player', %L)$q$, a, t));
  assert v->>'status' = 'lost' and v->'reward'->>'canWatch' = 'false', 'the daily limit';
  assert v->'answer'->>'id' = tests.g4b_answer('2026-12-12'), 'answer shown at the limit';
  v_error := tests.g4b_sr(format($q$select public.game_reward_start_for(%L, 'guess_player', %L)$q$, a, t));
  assert v_error = 'daily_limit', format('fourth video: %s', v_error);
  assert (select count(*) from public.game_reward_grants where profile_id = a and status = 'credited') = 3, 'three credited';
end;
$$;

-- ---- A grant started before the limit is refused after it ------------------------------
do $$
declare
  a uuid := tests.g4b_user('g4b-race@futty.test');
  v_g1 uuid;
  v_g2 uuid;
  t text := '2026-12-13 11:00+02';
begin
  update public.app_rules set games_reward_lives_per_day = 1;
  insert into public.daily_puzzles (game_id, day, board)
  select 'quiz', '2026-12-13', jsonb_build_object('questions', jsonb_agg(jsonb_build_object(
      'kind', 'position', 'subject', jsonb_build_object('name', 'S' || i),
      'options', jsonb_build_array('GK', 'DEF', 'MID', 'FWD'), 'answer', i % 4) order by i))
  from generate_series(0, 9) i;
  perform tests.g4b_lose_guess(a, '2026-12-13');
  perform tests.g4b_json(format($q$select public.game_start_for(%L, 'quiz', %L)$q$, a, t));
  for i in 0..2 loop
    perform tests.g4b_json(format($q$select public.game_quiz_answer_for(%L, %s, %s, %L)$q$, a, i, (i + 1) % 4, t));
  end loop;
  v_g1 := tests.g4b_grant(a, 'guess_player', t);
  v_g2 := tests.g4b_grant(a, 'quiz', t);
  assert tests.g4b_credit(v_g1, a, 'txn-r-1', t) = 'credited', 'first';
  assert tests.g4b_credit(v_g2, a, 'txn-r-2', t) = 'daily_limit', 'second refused: limit 1';
  assert (select status || '/' || refused_reason from public.game_reward_grants where id = v_g2) = 'refused/daily_limit',
    'refusal kept';
  assert (select extra_lives from public.game_plays where profile_id = a and game_id = 'quiz') = 0, 'no life on the quiz';
  update public.app_rules set games_reward_lives_per_day = 3;
end;
$$;

-- ---- The day is over: no life on yesterday's play -------------------------------------
do $$
declare
  a uuid := tests.g4b_user('g4b-late@futty.test');
  v_grant uuid;
begin
  perform tests.g4b_lose_guess(a, '2026-12-14');
  v_grant := tests.g4b_grant(a, 'guess_player', '2026-12-14 23:59+02');
  -- 00:01 in Cyprus is still the 14th in UTC: Cyprus time decides.
  assert tests.g4b_credit(v_grant, a, 'txn-l-1', '2026-12-15 00:01+02') = 'day_over', 'next Cyprus day';
  assert (select status from public.game_plays where profile_id = a) = 'lost', 'stays lost';
  assert (select extra_lives from public.game_plays where profile_id = a) = 0, 'no life';
end;
$$;

-- ---- Show answer: no video after that ---------------------------------------------------
do $$
declare
  a uuid := tests.g4b_user('g4b-show@futty.test');
  v jsonb;
  v_grant uuid;
  v_error text;
  t text := '2026-12-16 11:00+02';
begin
  v_error := tests.g4b_sr(format($q$select public.game_show_answer_for(%L, 'guess_player', %L)$q$, a, t));
  assert v_error = 'not_started', format('not started: %s', v_error);
  perform tests.g4b_json(format($q$select public.game_start_for(%L, 'guess_player', %L)$q$, a, t));
  v_error := tests.g4b_sr(format($q$select public.game_show_answer_for(%L, 'guess_player', %L)$q$, a, t));
  assert v_error = 'not_out_of_lives', format('still playing: %s', v_error);

  perform tests.g4b_lose_guess(a, '2026-12-16');
  v_grant := tests.g4b_grant(a, 'guess_player', t);
  v := tests.g4b_json(format($q$select public.game_show_answer_for(%L, 'guess_player', %L)$q$, a, t));
  assert v->'answer'->>'id' = tests.g4b_answer('2026-12-16'), 'the answer';
  assert v->>'answerShown' = 'true' and v->'reward'->>'canWatch' = 'false', 'no video now';
  assert (select status from public.game_reward_grants where id = v_grant) = 'refused', 'the pending grant closed';
  v_error := tests.g4b_sr(format($q$select public.game_reward_start_for(%L, 'guess_player', %L)$q$, a, t));
  assert v_error = 'answer_shown', format('video after the answer: %s', v_error);
  assert tests.g4b_credit(v_grant, a, 'txn-s-1', t) = 'not_pending', 'a late callback gives nothing';
end;
$$;

-- ---- Premium Plus: no videos, no held answer ---------------------------------------------
do $$
declare
  a uuid := tests.g4b_user('g4b-plus@futty.test');
  v jsonb;
  v_grant uuid;
  v_error text;
  t text := '2026-12-17 11:00+02';
begin
  -- Lost as Basic, then Premium Plus: the answer shows, no video.
  perform tests.g4b_lose_guess(a, '2026-12-17');
  v_grant := tests.g4b_grant(a, 'guess_player', t);
  update public.profiles set premium_tier = 'premium_plus' where id = a;
  v := tests.g4b_json(format($q$select public.game_state_for(%L, 'guess_player', %L)$q$, a, t));
  assert v->'reward' = 'null'::jsonb and v->'answer'->>'id' = tests.g4b_answer('2026-12-17'), 'answer, no reward';
  v_error := tests.g4b_sr(format($q$select public.game_reward_start_for(%L, 'guess_player', %L)$q$, a, t));
  assert v_error = 'no_ads', format('Premium Plus: %s', v_error);
  assert tests.g4b_credit(v_grant, a, 'txn-p-1', t) = 'no_ads', 'a callback started before: refused';
end;
$$;

-- ---- A quiz lost on its last question is over ----------------------------------------------
do $$
declare
  a uuid := tests.g4b_user('g4b-quiz-end@futty.test');
  v jsonb;
  v_error text;
  t text := '2026-12-18 11:00+02';
begin
  insert into public.daily_puzzles (game_id, day, board)
  select 'quiz', '2026-12-18', jsonb_build_object('questions', jsonb_agg(jsonb_build_object(
      'kind', 'position', 'subject', jsonb_build_object('name', 'S' || i),
      'options', jsonb_build_array('GK', 'DEF', 'MID', 'FWD'), 'answer', i % 4) order by i))
  from generate_series(0, 9) i;
  perform tests.g4b_json(format($q$select public.game_start_for(%L, 'quiz', %L)$q$, a, t));
  for i in 0..9 loop
    -- Wrong at 7, 8 and 9: lost on the last question.
    v := tests.g4b_json(format($q$select public.game_quiz_answer_for(%L, %s, %s, %L)$q$, a, i,
      case when i >= 7 then (i + 1) % 4 else i % 4 end, t));
  end loop;
  assert v->>'status' = 'lost' and v->'reward'->>'canWatch' = 'false', 'nothing left to answer';
  v_error := tests.g4b_sr(format($q$select public.game_reward_start_for(%L, 'quiz', %L)$q$, a, t));
  assert v_error = 'game_over', format('quiz over: %s', v_error);
end;
$$;

-- ---- Grid: lives count the video too --------------------------------------------------------
do $$
declare
  a uuid := tests.g4b_user('g4b-grid@futty.test');
  v jsonb;
  t text := '2026-12-19 11:00+02';
begin
  -- A board without club data: every footballer misses (the board check is G3's).
  alter table public.daily_puzzles disable trigger daily_puzzles_check_grid;
  insert into public.daily_puzzles (game_id, day, board) values ('grid', '2026-12-19', jsonb_build_object(
    'rows', jsonb_build_array(
      jsonb_build_object('kind', 'club', 'id', 'Q7001', 'name', 'Alpha FC'),
      jsonb_build_object('kind', 'club', 'id', 'Q7002', 'name', 'Beta FC'),
      jsonb_build_object('kind', 'club', 'id', 'Q7003', 'name', 'Gamma FC')),
    'cols', jsonb_build_array(
      jsonb_build_object('kind', 'nation', 'id', 'Q29', 'name', 'Spain'),
      jsonb_build_object('kind', 'nation', 'id', 'Q142', 'name', 'France'),
      jsonb_build_object('kind', 'nation', 'id', 'Q155', 'name', 'Brazil'))));
  alter table public.daily_puzzles enable trigger daily_puzzles_check_grid;

  perform tests.g4b_json(format($q$select public.game_start_for(%L, 'grid', %L)$q$, a, t));
  for i in 1..3 loop
    v := tests.g4b_json(format($q$select public.game_grid_guess_for(%L, 0, %L, %L)$q$, a, 'Q840' || i, t));
  end loop;
  assert v->>'status' = 'lost' and v->'reward'->>'canWatch' = 'true', 'grid held';
  assert v->'grid'->'solutions' = 'null'::jsonb, 'held: no solutions';
  assert tests.g4b_credit(tests.g4b_grant(a, 'grid', t), a, 'txn-g-1', t) = 'credited', 'video';
  v := tests.g4b_json(format($q$select public.game_grid_guess_for(%L, 0, 'Q8404', %L)$q$, a, t));
  assert v->>'status' = 'lost' and (v->>'livesLeft')::integer = 0, 'fourth miss: lost again';
end;
$$;

-- ---- What the app calls; who may call what ---------------------------------------------------
do $$
declare
  a uuid := tests.g4b_user('g4b-app@futty.test');
  b uuid := tests.g4b_user('g4b-app-other@futty.test');
  v_today date := (now() at time zone 'Asia/Nicosia')::date;
  v_wrong text[];
  v_grant uuid;
  v_error text;
  v jsonb;
begin
  perform tests.g4b_text($q$select public.games_pick_puzzles(now(), 0)::text$q$);
  v_wrong := array[tests.g4b_wrong(v_today, 1), tests.g4b_wrong(v_today, 2), tests.g4b_wrong(v_today, 3)];
  -- Today's game, as the player.
  perform tests.act_as(a);
  perform public.game_start('guess_player');
  for i in 1..3 loop
    perform public.game_guess('guess_player', v_wrong[i]);
  end loop;
  v := public.game_reward_start('guess_player');
  v_grant := (v->>'grantId')::uuid;
  -- Their own grant is readable, not writable.
  assert (select count(*) from public.game_reward_grants) = 1, 'reads own grant';
  perform tests.act_as_postgres();
  assert v_grant is not null, 'a grant for the app';

  v_error := tests.g4b_as(a, format($q$update public.game_reward_grants set status = 'credited' where id = %L$q$, v_grant));
  assert v_error like '%permission denied%', format('no writing grants: %s', v_error);
  v_error := tests.g4b_as(a, format($q$insert into public.game_reward_grants (profile_id, play_id, day) select %L, id, day from public.game_plays where profile_id = %L$q$, a, a));
  assert v_error like '%permission denied%', format('no inserting grants: %s', v_error);
  v_error := tests.g4b_as(a, $q$update public.game_plays set extra_lives = 5$q$);
  assert v_error like '%permission denied%', format('no writing plays: %s', v_error);

  -- The player can't credit their own life.
  v_error := tests.g4b_as(a, format($q$select public.games_credit_reward(%L, %L, 'txn-x', 'u', now())$q$, v_grant, a));
  assert v_error like '%permission denied%', format('credit is service role only: %s', v_error);
  v_error := tests.g4b_as(a, format($q$select public.game_reward_start_for(%L, 'guess_player', now())$q$, a));
  assert v_error like '%permission denied%', format('internal start: %s', v_error);
  v_error := tests.g4b_as(a, format($q$select public.game_show_answer_for(%L, 'guess_player', now())$q$, a));
  assert v_error like '%permission denied%', format('internal show answer: %s', v_error);

  -- Another player sees no grant of theirs and can't start one on their play.
  perform tests.act_as(b);
  assert (select count(*) from public.game_reward_grants) = 0, 'others'' grants hidden';
  perform tests.act_as_postgres();
  v_error := tests.g4b_as(b, $q$select public.game_reward_start('guess_player')$q$);
  assert v_error = 'not_started', format('other player: %s', v_error);

  -- Signed out.
  v_error := tests.g4b_as(null, $q$select public.game_reward_start('guess_player')$q$);
  assert v_error like '%permission denied%', format('anon: %s', v_error);
  v_error := tests.g4b_as(null, $q$select public.game_show_answer('guess_player')$q$);
  assert v_error like '%permission denied%', format('anon show answer: %s', v_error);

  -- Show answer, as the player.
  perform tests.act_as(a);
  v := public.game_show_answer('guess_player');
  perform tests.act_as_postgres();
  assert v->'answer'->>'id' = tests.g4b_answer(v_today), 'answer shown';
end;
$$;

rollback;
