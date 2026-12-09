-- G5: Futty Games points, leaderboards and reminders (match_g5_games_leaderboards).
-- Scores per game, ranking order and shared ties, day and week, the four
-- scopes and their refusals, minors' names (A5), the held flag on the hub,
-- the reminders (off by default, quiet hours, at most 2 a day) and friend
-- beat your score (passes only, at most 1 a day, quiet hours, setting off).
begin;

create function tests.g5_json(p_sql text)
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

create function tests.g5_as(p_user uuid, p_sql text)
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

create function tests.g5_sr(p_sql text)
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

-- A player of this age, with a name and a city.
create function tests.g5_user(p_email text, p_age integer, p_name text, p_city text default null)
returns uuid
language plpgsql
as $$
declare
  v uuid := tests.create_user(p_email, jsonb_build_object(
    'date_of_birth', (tests.cyprus_today() - make_interval(years => p_age) - interval '60 days')::date,
    'full_name', p_name));
begin
  update public.profiles set city = p_city where id = v;
  return v;
end;
$$;

-- p_time on p_day, Cyprus time.
create function tests.g5_at(p_day date, p_time time)
returns timestamptz
language sql
stable
as $$ select (p_day + p_time) at time zone 'Asia/Nicosia' $$;

-- A Guess the player or Career path puzzle on p_day (made here, not picked).
create function tests.g5_puzzle(p_game text, p_day date)
returns uuid
language plpgsql
as $$
declare
  v uuid;
begin
  insert into public.daily_puzzles (game_id, day, footballer_id) values (p_game, p_day, 'Q8501')
  on conflict (game_id, day) do nothing;
  select id into v from public.daily_puzzles where game_id = p_game and day = p_day;
  return v;
end;
$$;

-- A finished play put straight in (no notifications: those are on update).
create function tests.g5_play(p_user uuid, p_game text, p_day date, p_status text, p_clues integer default 1, p_wrong integer default 0)
returns void
language sql
as $$
  insert into public.game_plays (profile_id, puzzle_id, game_id, day, status, clues_shown, wrong_guesses, finished_at)
  values (p_user, tests.g5_puzzle(p_game, p_day), p_game, p_day, p_status, p_clues, p_wrong,
    case when p_status <> 'playing' then tests.g5_at(p_day, '10:00') end);
$$;

create function tests.g5_answer(p_day date)
returns text
language sql
as $$ select footballer_id from public.daily_puzzles where game_id = 'guess_player' and day = p_day $$;

create function tests.g5_wrong(p_day date, p_n integer)
returns text
language sql
as $$
  select id from public.footballers
  where id <> tests.g5_answer(p_day) and id like 'Q85%'
  order by id offset p_n - 1 limit 1;
$$;

-- Guess the player through the real functions at p_time on p_day: p_wrong
-- wrong guesses, then the answer when p_win.
create function tests.g5_guess(p_user uuid, p_day date, p_time time, p_wrong integer, p_win boolean)
returns jsonb
language plpgsql
as $$
declare
  t text := tests.g5_at(p_day, p_time)::text;
  v jsonb;
begin
  v := tests.g5_json(format($q$select public.game_start_for(%L, 'guess_player', %L)$q$, p_user, t));
  for i in 1..p_wrong loop
    v := tests.g5_json(format($q$select public.game_guess_for(%L, 'guess_player', %L, %L)$q$,
      p_user, tests.g5_wrong(p_day, i), t));
  end loop;
  if p_win then
    v := tests.g5_json(format($q$select public.game_guess_for(%L, 'guess_player', %L, %L)$q$,
      p_user, tests.g5_answer(p_day), t));
  end if;
  return v;
end;
$$;

create function tests.g5_board(p_user uuid, p_game text, p_period text, p_scope text, p_team uuid, p_now timestamptz)
returns jsonb
language sql
as $$
  select tests.g5_json(format($q$select public.games_leaderboard_for(%L, %L, %L, %L, %L, %L)$q$,
    p_user, p_game, p_period, p_scope, p_team, p_now));
$$;

-- p_user's row on a board, or null.
create function tests.g5_row(p_board jsonb, p_user uuid)
returns jsonb
language sql
immutable
as $$ select r from jsonb_array_elements(p_board->'rows') r where r->>'profileId' = p_user::text $$;

create function tests.g5_switch_on(p_user uuid)
returns void
language sql
as $$
  insert into public.notification_settings (profile_id, type, enabled) values (p_user, 'futty_games', true)
  on conflict (profile_id, type) do update set enabled = true;
$$;

create function tests.g5_sent(p_user uuid, p_kind text)
returns integer
language sql
as $$
  select count(*)::integer from public.notifications
  where profile_id = p_user and type = 'futty_games' and data->>'kind' = p_kind;
$$;

create function tests.g5_friends(p_a uuid, p_b uuid)
returns void
language sql
as $$
  insert into public.friendships (requester_id, addressee_id, status, accepted_at) values (p_a, p_b, 'accepted', now());
$$;

create temporary table g5 (k text primary key, v uuid) on commit drop;
create temporary table g5d (k text primary key, d date) on commit drop;

-- Ten known footballers; Guess the player only (the others come in by hand).
do $$
declare
  mon date := tests.next_weekday(1) + 7;
begin
  delete from public.game_plays;
  delete from public.daily_puzzles;
  delete from public.footballers;
  update public.games set active = (id = 'guess_player');
  perform tests.act_as_service_role();
  perform public.import_footballers((
    select jsonb_agg(jsonb_build_object(
      'id', 'Q85' || lpad(i::text, 2, '0'), 'name', 'Player ' || i, 'nationalityId', 'Q29',
      'nationalityName', 'Spain', 'position', 'MID', 'birthYear', 1980 + i,
      'activeFrom', 2000 + i, 'activeTo', 2015 + i, 'fame', 100 + i,
      'shirtColours', jsonb_build_array('#AA151B')))
    from generate_series(1, 10) i));
  perform tests.act_as_postgres();
  insert into g5d values ('mon', mon), ('wed', mon + 2), ('thu', mon + 3), ('fri', mon + 4), ('sat', mon + 5);
  assert extract(isodow from mon) = 1, 'a Monday';
end;
$$;

-- ---- Scores ------------------------------------------------------------------------
do $$
declare
  q uuid;
begin
  -- Guess the player: 1000 - 150 per extra clue - 100 per wrong guess, min 100; lost 0.
  assert public.games_play_score(jsonb_populate_record(null::public.game_plays,
    '{"game_id":"guess_player","status":"won","clues_shown":1,"wrong_guesses":0}')) = 1000, 'guess: first clue';
  assert public.games_play_score(jsonb_populate_record(null::public.game_plays,
    '{"game_id":"guess_player","status":"won","clues_shown":3,"wrong_guesses":1}')) = 600, 'guess: 2 extra clues, 1 wrong';
  assert public.games_play_score(jsonb_populate_record(null::public.game_plays,
    '{"game_id":"guess_player","status":"won","clues_shown":6,"wrong_guesses":5}')) = 100, 'guess: never under 100';
  assert public.games_play_score(jsonb_populate_record(null::public.game_plays,
    '{"game_id":"guess_player","status":"lost","clues_shown":4,"wrong_guesses":3}')) = 0, 'guess: lost is 0';
  assert public.games_play_score(jsonb_populate_record(null::public.game_plays,
    '{"game_id":"guess_player","status":"playing","clues_shown":1,"wrong_guesses":0}')) = 0, 'nothing while playing';

  -- Career path: 1000 - 100 per extra club - 100 per wrong guess, min 100; lost 0.
  assert public.games_play_score(jsonb_populate_record(null::public.game_plays,
    '{"game_id":"career_path","status":"won","clues_shown":1,"wrong_guesses":0}')) = 1000, 'career: first club';
  assert public.games_play_score(jsonb_populate_record(null::public.game_plays,
    '{"game_id":"career_path","status":"won","clues_shown":4,"wrong_guesses":2}')) = 500, 'career: 3 extra clubs, 2 wrong';
  assert public.games_play_score(jsonb_populate_record(null::public.game_plays,
    '{"game_id":"career_path","status":"won","clues_shown":12,"wrong_guesses":2}')) = 100, 'career: never under 100';
  assert public.games_play_score(jsonb_populate_record(null::public.game_plays,
    '{"game_id":"career_path","status":"lost","clues_shown":4,"wrong_guesses":3}')) = 0, 'career: lost is 0';

  -- Grid: 100 a square, +100 for all 9, -50 per wrong guess, min 0; a lost grid keeps its squares.
  assert public.games_play_score(jsonb_populate_record(null::public.game_plays,
    '{"game_id":"grid","status":"won","wrong_guesses":0,"grid_cells":["a","b","c","d","e","f","g","h","i"]}')) = 1000, 'grid: all 9';
  assert public.games_play_score(jsonb_populate_record(null::public.game_plays,
    '{"game_id":"grid","status":"won","wrong_guesses":2,"grid_cells":["a","b","c","d","e","f","g","h","i"]}')) = 900, 'grid: all 9, 2 wrong';
  assert public.games_play_score(jsonb_populate_record(null::public.game_plays,
    '{"game_id":"grid","status":"lost","wrong_guesses":3,"grid_cells":["a","b",null,"d",null,null,"g",null,null]}')) = 250, 'grid: lost keeps 4 squares - 3 wrong';
  assert public.games_play_score(jsonb_populate_record(null::public.game_plays,
    '{"game_id":"grid","status":"lost","wrong_guesses":3,"grid_cells":["a",null,null,null,null,null,null,null,null]}')) = 0, 'grid: never under 0';

  -- Quiz: 100 per right answer, won or lost.
  insert into public.daily_puzzles (game_id, day, board) values ('quiz', (select d from g5d where k = 'sat') + 30,
    jsonb_build_object('questions', (select jsonb_agg(jsonb_build_object('answer', i % 4)) from generate_series(0, 9) i)))
  returning id into q;
  assert public.games_play_score(jsonb_populate_record(null::public.game_plays, jsonb_build_object(
    'game_id', 'quiz', 'status', 'won', 'puzzle_id', q, 'quiz_answers', array[0,1,2,3,0,1,2,3,0,1]))) = 1000, 'quiz: 10 right';
  assert public.games_play_score(jsonb_populate_record(null::public.game_plays, jsonb_build_object(
    'game_id', 'quiz', 'status', 'won', 'puzzle_id', q, 'quiz_answers', array[0,1,2,3,0,1,2,0,1,0]))) = 700, 'quiz: 7 right';
  assert public.games_play_score(jsonb_populate_record(null::public.game_plays, jsonb_build_object(
    'game_id', 'quiz', 'status', 'lost', 'puzzle_id', q, 'quiz_answers', array[0,1,3,3,1,0]))) = 300, 'quiz: lost keeps its 3 right answers';
end;
$$;

-- ---- Leaderboards: order, ties, day and week, scopes, names -------------------------
do $$
declare
  mon date := (select d from g5d where k = 'mon');
  wed date := (select d from g5d where k = 'wed');
  at_wed timestamptz := tests.g5_at(wed, '12:00');
  me uuid := tests.g5_user('g5-me@futty.test', 30, 'Ana Lead', 'Limassol');
  fa uuid := tests.g5_user('g5-fa@futty.test', 31, 'Fay Friend', 'Nicosia');
  fb uuid := tests.g5_user('g5-fb@futty.test', 32, 'Bob Friend', 'Nicosia');
  bl uuid := tests.g5_user('g5-bl@futty.test', 33, 'Blo Blocked', 'Limassol');
  st uuid := tests.g5_user('g5-st@futty.test', 34, 'Stan Stranger', ' limassol ');
  mi uuid := tests.g5_user('g5-mi@futty.test', 16, 'Mia Minor', 'Limassol');
  tm uuid := tests.g5_user('g5-tm@futty.test', 35, 'Tom Team', 'Paphos');
  del uuid := tests.g5_user('g5-del@futty.test', 36, 'Del Deleted', 'Limassol');
  nc uuid := tests.g5_user('g5-nc@futty.test', 37, 'Nic NoCity');
  team uuid;
  other_team uuid;
  b jsonb;
begin
  insert into g5 values ('me', me), ('mi', mi);
  perform tests.g5_friends(me, fa);
  perform tests.g5_friends(fb, me);
  perform tests.g5_friends(me, bl);
  insert into public.blocked_users (blocker_id, blocked_id) values (bl, me);
  insert into public.teams (name, city) values ('Lead FC', 'Limassol') returning id into team;
  insert into public.teams (name, city) values ('Other FC', 'Paphos') returning id into other_team;
  insert into public.team_members (team_id, profile_id, role) values (team, me, 'captain'), (team, tm, 'player'), (other_team, fa, 'captain');
  update auth.users set deleted_at = now() where id = del;

  -- Wednesday, Guess the player.
  perform tests.g5_play(me, 'guess_player', wed, 'won');                 -- 1000
  perform tests.g5_play(fa, 'guess_player', wed, 'won');                 -- 1000
  perform tests.g5_play(fb, 'guess_player', wed, 'won', 2, 1);           -- 750
  perform tests.g5_play(bl, 'guess_player', wed, 'won');                 -- 1000, blocked
  perform tests.g5_play(st, 'guess_player', wed, 'won', 3, 0);           -- 700
  perform tests.g5_play(mi, 'guess_player', wed, 'won');                 -- 1000, a minor
  perform tests.g5_play(del, 'guess_player', wed, 'won');                -- 1000, deleted
  perform tests.g5_play(tm, 'career_path', wed, 'won');                  -- 1000, Career path
  -- Earlier: Monday counts in the week, last Sunday doesn't.
  perform tests.g5_play(tm, 'guess_player', mon, 'won');                 -- 1000
  perform tests.g5_play(me, 'guess_player', mon - 1, 'won');             -- last week
  -- A play still going counts for nothing.
  perform tests.g5_play(nc, 'guess_player', wed, 'playing');

  -- Friends, today, all games: you and your friends; ties share a rank.
  b := tests.g5_board(me, null, 'day', 'friends', null, at_wed);
  assert jsonb_array_length(b->'rows') = 3, 'me and my two friends (blocked friend left out)';
  assert (tests.g5_row(b, me)->>'rank')::int = 1 and (tests.g5_row(b, fa)->>'rank')::int = 1, 'a tie shares first';
  assert (tests.g5_row(b, fb)->>'rank')::int = 3, 'then third (1, 1, 3)';
  assert (tests.g5_row(b, fb)->>'points')::int = 750, '750 points';
  assert (b->'rows'->0->>'name') = 'Ana Lead' and (b->'rows'->1->>'name') = 'Fay Friend', 'tied rows by name';
  assert (tests.g5_row(b, me)->>'isMe')::boolean and not (tests.g5_row(b, fa)->>'isMe')::boolean, 'isMe';
  assert not (tests.g5_row(b, me)->>'canOpen')::boolean and (tests.g5_row(b, fa)->>'canOpen')::boolean, 'others open, not me';
  assert tests.g5_row(b, bl) is null, 'blocked: left out';
  assert (b->>'from')::date = wed and (b->>'to')::date = wed, 'today only';
  assert (tests.g5_row(b, me)->>'streak')::int = 1, 'streak next to the name';

  -- Per game: none of us played Career path.
  b := tests.g5_board(me, 'career_path', 'day', 'friends', null, at_wed);
  assert jsonb_array_length(b->'rows') = 0, 'nobody in Career path';

  -- Team: one of my teams; this week counts Monday, not last Sunday.
  b := tests.g5_board(me, null, 'day', 'team', team, at_wed);
  assert jsonb_array_length(b->'rows') = 2, 'my team: me and Tom';
  assert (tests.g5_row(b, tm)->>'rank')::int = 1 and (tests.g5_row(b, me)->>'rank')::int = 1, 'tied today';
  b := tests.g5_board(me, null, 'week', 'team', team, at_wed);
  assert (b->>'from')::date = mon, 'the week starts on Monday';
  assert (tests.g5_row(b, tm)->>'points')::int = 2000 and (tests.g5_row(b, tm)->>'rank')::int = 1, 'Tom: Monday + Wednesday';
  assert (tests.g5_row(b, me)->>'points')::int = 1000 and (tests.g5_row(b, me)->>'rank')::int = 2, 'me: last Sunday left out';
  b := tests.g5_board(me, 'guess_player', 'week', 'team', team, at_wed);
  assert (tests.g5_row(b, tm)->>'points')::int = 1000, 'per game: only his Guess the player';
  assert tests.g5_sr(format($q$select public.games_leaderboard_for(%L, null, 'day', 'team', %L, now())$q$, me, other_team)) = 'not_in_team',
    'not my team: refused';
  assert tests.g5_sr(format($q$select public.games_leaderboard_for(%L, null, 'day', 'team', null, now())$q$, me)) = 'not_in_team',
    'no team: refused';

  -- City: same city whatever the case and spaces; a minor's first name only.
  b := tests.g5_board(me, null, 'day', 'city', null, at_wed);
  assert jsonb_array_length(b->'rows') = 3, 'me, Stan and Mia (blocked and deleted left out)';
  assert (tests.g5_row(b, st)->>'rank')::int = 3, 'Stan third';
  assert tests.g5_row(b, mi)->>'name' = 'Mia' and tests.g5_row(b, mi)->>'username' is null, 'a minor: first name only';
  assert not (tests.g5_row(b, mi)->>'canOpen')::boolean, 'an adult does not open a minor (A5)';
  assert (tests.g5_row(b, st)->>'canOpen')::boolean, 'an adult opens an adult';
  assert tests.g5_sr(format($q$select public.games_leaderboard_for(%L, null, 'day', 'city', null, now())$q$, nc)) = 'no_city',
    'no city: refused';

  -- The minor's own view: her name in full, adults open.
  b := tests.g5_board(mi, null, 'day', 'city', null, at_wed);
  assert tests.g5_row(b, mi)->>'name' = 'Mia Minor', 'your own name in full';
  assert (tests.g5_row(b, st)->>'canOpen')::boolean, 'a minor opens an adult';

  -- Futty: everyone who played, minus blocked and deleted.
  b := tests.g5_board(me, null, 'day', 'futty', null, at_wed);
  assert jsonb_array_length(b->'rows') = 6, 'me, Fay, Bob, Stan, Mia, Tom';
  assert tests.g5_row(b, del) is null and tests.g5_row(b, bl) is null and tests.g5_row(b, nc) is null,
    'not deleted, blocked or still playing';
  assert (tests.g5_row(b, fb)->>'rank')::int = 5 and (tests.g5_row(b, st)->>'rank')::int = 6, '4 tied first, then 750, 700';

  -- Bad input.
  assert tests.g5_sr(format($q$select public.games_leaderboard_for(%L, 'chess', 'day', 'futty', null, now())$q$, me)) = 'unknown_game', 'unknown game';
  assert tests.g5_sr(format($q$select public.games_leaderboard_for(%L, null, 'year', 'futty', null, now())$q$, me)) = 'invalid_period', 'period';
  assert tests.g5_sr(format($q$select public.games_leaderboard_for(%L, null, 'day', 'world', null, now())$q$, me)) = 'invalid_scope', 'scope';

  -- The picker: my teams and my city.
  b := tests.g5_json(format('select public.games_leaderboard_scopes_for(%L)', me));
  assert jsonb_array_length(b->'teams') = 1 and b->'teams'->0->>'name' = 'Lead FC', 'my team';
  assert b->>'city' = 'Limassol', 'my city';
  b := tests.g5_json(format('select public.games_leaderboard_scopes_for(%L)', nc));
  assert jsonb_array_length(b->'teams') = 0 and b->'city' = 'null'::jsonb, 'no team, no city';
  update public.teams set deleted_at = now() where id = team;
  b := tests.g5_json(format('select public.games_leaderboard_scopes_for(%L)', tm));
  assert jsonb_array_length(b->'teams') = 0, 'a deleted team is not offered';
end;
$$;

-- ---- Who can call what ---------------------------------------------------------------
do $$
declare
  me uuid := (select v from g5 where k = 'me');
begin
  assert tests.g5_as(me, $q$select public.games_leaderboard('guess_player', 'day', 'friends')$q$) is null, 'signed in: allowed';
  assert tests.g5_as(me, $q$select public.games_leaderboard_scopes()$q$) is null, 'scopes: allowed';
  assert tests.g5_as(null, $q$select public.games_leaderboard(null, 'day', 'futty')$q$) like 'permission denied%', 'anon: refused';
  assert tests.g5_as(me, format($q$select public.games_leaderboard_for(%L, null, 'day', 'futty', null, now())$q$, me)) like 'permission denied%',
    'internal: refused';
  assert tests.g5_as(me, $q$select public.games_reminders_tick(now())$q$) like 'permission denied%', 'the tick: refused';
  assert tests.g5_as(me, format($q$select public.games_notify_once(%L, current_date, 'ready', '{}', now())$q$, me)) like 'permission denied%',
    'notify: refused';
  assert tests.g5_as(me, $q$select count(*) from public.games_notifications_log$q$) like 'permission denied%', 'the log: refused';
  assert (select default_enabled from public.notification_types where type = 'futty_games') = false, 'off by default';
  assert (select always_sent from public.notification_types where type = 'futty_games') = false, 'a switch the player sets';
end;
$$;

-- ---- Held plays: no points until finished, and the hub shows it ---------------------
do $$
declare
  thu date := (select d from g5d where k = 'thu');
  hp uuid := tests.g5_user('g5-hp@futty.test', 30, 'Hal Held');
  hq uuid := tests.g5_user('g5-hq@futty.test', 30, 'Hue Held');
  hx uuid := tests.g5_user('g5-hx@futty.test', 30, 'Hex Capped');
  hz uuid := tests.g5_user('g5-hz@futty.test', 30, 'Zed Plus');
  t text := tests.g5_at(thu, '12:00')::text;
  grant_id uuid;
  b jsonb;
  hub jsonb;
begin
  perform tests.g5_guess(hp, thu, '10:00', 3, false);
  assert (select status from public.game_plays where profile_id = hp) = 'lost', 'lost';
  hub := tests.g5_json(format('select public.games_today_for(%L, %L)', hp, t));
  assert (hub->'games'->0->>'held')::boolean, 'held on the hub: a video is still possible';
  b := tests.g5_board(hp, null, 'day', 'futty', null, t::timestamptz);
  assert tests.g5_row(b, hp) is null, 'a held play is not on the leaderboard';

  -- A video brings it back; won after 3 wrong: 1000 - 3*150 - 3*100.
  grant_id := (tests.g5_json(format($q$select public.game_reward_start_for(%L, 'guess_player', %L)$q$, hp, t))->>'grantId')::uuid;
  perform tests.g5_json(format($q$select to_jsonb(public.games_credit_reward(%L, %L, 'g5-txn-1', '1111111111', %L))$q$, grant_id, hp, t));
  hub := tests.g5_json(format('select public.games_today_for(%L, %L)', hp, t));
  assert not (hub->'games'->0->>'held')::boolean, 'playing again: not held';
  perform tests.g5_json(format($q$select public.game_guess_for(%L, 'guess_player', %L, %L)$q$, hp, tests.g5_answer(thu), t));
  assert (select score from public.game_plays where profile_id = hp) = 250, 'revived then won: 250';
  b := tests.g5_board(hp, null, 'day', 'futty', null, t::timestamptz);
  assert (tests.g5_row(b, hp)->>'points')::int = 250, 'on the leaderboard';

  -- Show answer: finished, 0 points, on the board; not held.
  perform tests.g5_guess(hq, thu, '10:00', 3, false);
  perform tests.g5_json(format($q$select public.game_show_answer_for(%L, 'guess_player', %L)$q$, hq, t));
  hub := tests.g5_json(format('select public.games_today_for(%L, %L)', hq, t));
  assert not (hub->'games'->0->>'held')::boolean, 'answer shown: not held';
  b := tests.g5_board(hq, null, 'day', 'futty', null, t::timestamptz);
  assert (tests.g5_row(b, hq)->>'points')::int = 0, 'lost: 0 points, on the board';

  hub := tests.g5_json(format('select public.games_today_for(%L, %L)', hp, t));
  assert not (hub->'games'->0->>'held')::boolean, 'won: not held';
  hub := tests.g5_json(format('select public.games_today_for(%L, %L)', tests.g5_user('g5-hn@futty.test', 30, 'New Player'), t));
  assert not (hub->'games'->0->>'held')::boolean, 'not started: not held';

  -- No more videos today: a lost play is finished, not held, and counts.
  update public.app_rules set games_reward_lives_per_day = 0;
  perform tests.g5_guess(hx, thu, '11:00', 3, false);
  hub := tests.g5_json(format('select public.games_today_for(%L, %L)', hx, t));
  assert not (hub->'games'->0->>'held')::boolean, 'daily cap: not held';
  b := tests.g5_board(hx, null, 'day', 'futty', null, t::timestamptz);
  assert (tests.g5_row(b, hx)->>'points')::int = 0, 'daily cap: lost, on the board';
  update public.app_rules set games_reward_lives_per_day = 3;

  -- Premium Plus: unlimited lives, never lost, never held.
  update public.profiles set premium_tier = 'premium_plus' where id = hz;
  perform tests.g5_guess(hz, thu, '11:00', 4, false);
  hub := tests.g5_json(format('select public.games_today_for(%L, %L)', hz, t));
  assert hub->'games'->0->>'status' = 'playing' and not (hub->'games'->0->>'held')::boolean, 'Premium Plus: not held';
end;
$$;

-- ---- Friend beat your score ---------------------------------------------------------
do $$
declare
  fri date := (select d from g5d where k = 'fri');
  ra uuid := tests.g5_user('g5-ra@futty.test', 30, 'Rob Receiver');
  pa uuid := tests.g5_user('g5-pa@futty.test', 30, 'Alex Passer');
  pb uuid := tests.g5_user('g5-pb@futty.test', 30, 'Bea Second');
  ah uuid := tests.g5_user('g5-ah@futty.test', 30, 'Ann Ahead');
  tie uuid := tests.g5_user('g5-tie@futty.test', 30, 'Tia Tie');
  off uuid := tests.g5_user('g5-off@futty.test', 30, 'Ola Off');
  stranger uuid := tests.g5_user('g5-str@futty.test', 30, 'Sam Stranger');
  blk uuid := tests.g5_user('g5-blk@futty.test', 30, 'Ben Blocked');
  n public.notifications;
begin
  perform tests.g5_switch_on(ra);
  perform tests.g5_switch_on(ah);
  perform tests.g5_switch_on(tie);
  perform tests.g5_switch_on(stranger);
  perform tests.g5_switch_on(blk);
  perform tests.g5_friends(ra, pa);
  perform tests.g5_friends(pb, ra);
  perform tests.g5_friends(pa, ah);
  perform tests.g5_friends(tie, pb);
  perform tests.g5_friends(off, pa);
  perform tests.g5_friends(blk, pa);
  insert into public.blocked_users (blocker_id, blocked_id) values (blk, pa);

  perform tests.g5_guess(ra, fri, '10:00', 3, false);   -- Rob: lost, 0 (no videos today: finished)
  perform tests.g5_json(format($q$select public.game_show_answer_for(%L, 'guess_player', %L)$q$, ra, tests.g5_at(fri, '10:05')));
  perform tests.g5_guess(ah, fri, '10:00', 0, true);    -- Ann: 1000, ahead of anyone
  perform tests.g5_guess(off, fri, '10:00', 3, false);  -- Ola: setting off
  perform tests.g5_json(format($q$select public.game_show_answer_for(%L, 'guess_player', %L)$q$, off, tests.g5_at(fri, '10:05')));
  perform tests.g5_guess(stranger, fri, '10:00', 3, false);
  perform tests.g5_json(format($q$select public.game_show_answer_for(%L, 'guess_player', %L)$q$, stranger, tests.g5_at(fri, '10:05')));
  perform tests.g5_guess(blk, fri, '10:00', 3, false);
  perform tests.g5_json(format($q$select public.game_show_answer_for(%L, 'guess_player', %L)$q$, blk, tests.g5_at(fri, '10:05')));

  -- Alex passes Rob (0 -> 750): one notification, with his first name.
  perform tests.g5_guess(pa, fri, '11:00', 1, true);
  assert tests.g5_sent(ra, 'friend_beat') = 1, 'Rob: told once';
  n := tests.last_notification(ra, 'futty_games');
  assert n.title = 'Alex beat your score in Guess the player', 'the words: ' || n.title;
  assert n.data->>'gameId' = 'guess_player' and n.data->>'kind' = 'friend_beat', 'opens that game''s leaderboard';
  -- N4c-1b: the variant and values the words are built from.
  assert (n.data->>'words', n.data->>'variant', n.data->>'name', n.data->>'game_code', n.body)
       = ('values', 'friend_beat', 'Alex', 'guess_player', ''), format('N4c-1b values, got %s', n.data);
  assert tests.g5_sent(ah, 'friend_beat') = 0, 'Ann was already ahead: nothing';
  assert (select count(*) from public.notifications where profile_id = off and type = 'futty_games') = 0,
    'setting off: nothing, not even the bell';
  assert tests.g5_sent(stranger, 'friend_beat') = 0, 'not friends: nothing';
  assert tests.g5_sent(blk, 'friend_beat') = 0, 'blocked: nothing';

  -- Bea passes Rob too: at most 1 a day, only the first friend.
  perform tests.g5_guess(pb, fri, '12:00', 0, true);
  assert tests.g5_sent(ra, 'friend_beat') = 1, 'Rob: still once today';

  -- Tia finishes on 1000, the same as Bea: a tie, nothing for Bea.
  perform tests.g5_switch_on(pb);
  perform tests.g5_guess(tie, fri, '13:00', 0, true);
  assert tests.g5_sent(pb, 'friend_beat') = 0, 'a tie: nothing';
end;
$$;

-- ---- Friend beat: quiet hours --------------------------------------------------------
do $$
declare
  sat date := (select d from g5d where k = 'sat');
  qa uuid := tests.g5_user('g5-qa@futty.test', 30, 'Quin Quiet');
  qb uuid := tests.g5_user('g5-qb@futty.test', 30, 'Night Owl');
  qc uuid := tests.g5_user('g5-qc@futty.test', 30, 'Early Bird');
begin
  perform tests.g5_switch_on(qa);
  perform tests.g5_friends(qa, qb);
  perform tests.g5_friends(qa, qc);
  update public.app_rules set games_reward_lives_per_day = 0;
  perform tests.g5_guess(qa, sat, '08:00', 3, false);
  perform tests.g5_guess(qc, sat, '08:30', 0, true);
  assert tests.g5_sent(qa, 'friend_beat') = 0, '08:30: quiet hours, nothing';
  perform tests.g5_guess(qb, sat, '22:30', 0, true);
  assert tests.g5_sent(qa, 'friend_beat') = 0, '22:30: quiet hours, nothing';
  assert (select count(*) from public.notifications where profile_id = qa and type = 'futty_games') = 0, 'not even the bell';
  update public.app_rules set games_reward_lives_per_day = 3;
end;
$$;

-- ---- Reminders ------------------------------------------------------------------------
do $$
declare
  day date := (select d from g5d where k = 'sat') + 7;
  rin uuid := tests.g5_user('g5-rin@futty.test', 30, 'Ria On');
  rof uuid := tests.g5_user('g5-rof@futty.test', 30, 'Rex Off');
  rpl uuid := tests.g5_user('g5-rpl@futty.test', 30, 'Ray Played');
  rst uuid := tests.g5_user('g5-rst@futty.test', 30, 'Rae Streak');
  rsw uuid := tests.g5_user('g5-rsw@futty.test', 30, 'Ron SwitchedOff');
  v jsonb;
begin
  -- Only these players have the setting on in this test.
  delete from public.notification_settings where type = 'futty_games';
  perform tests.g5_switch_on(rin);
  perform tests.g5_switch_on(rpl);
  perform tests.g5_switch_on(rst);
  insert into public.notification_settings (profile_id, type, enabled) values (rsw, 'futty_games', false);
  perform tests.g5_play(rpl, 'guess_player', day, 'won');        -- played today
  perform tests.g5_play(rst, 'guess_player', day - 1, 'won');    -- a streak from yesterday
  perform tests.g5_play(rof, 'guess_player', day - 1, 'won');    -- a streak, but off by default

  v := tests.g5_json(format('select public.games_reminders_tick(%L)', tests.g5_at(day, '08:59')));
  assert (v->>'sent')::int = 0, 'before 09:00: nothing';

  v := tests.g5_json(format('select public.games_reminders_tick(%L)', tests.g5_at(day, '09:00')));
  assert v->>'kind' = 'ready' and (v->>'sent')::int = 2, '09:00: ready to Ria and Rae';
  assert tests.g5_sent(rin, 'ready') = 1 and tests.g5_sent(rst, 'ready') = 1, 'ready sent';
  assert (select title from public.notifications where profile_id = rin and type = 'futty_games' and data->>'kind' = 'ready') = 'Today''s games are ready', 'the words';
  assert (select data from public.notifications where profile_id = rin and type = 'futty_games' and data->>'kind' = 'ready')
    = '{"kind": "ready", "words": "values", "variant": "ready"}'::jsonb, 'N4c-1b: the variant and the marker';
  assert tests.g5_sent(rpl, 'ready') = 0, 'already played: nothing';
  assert (select count(*) from public.notifications where profile_id in (rof, rsw) and type = 'futty_games') = 0,
    'off (by default or switched off): nothing';

  v := tests.g5_json(format('select public.games_reminders_tick(%L)', tests.g5_at(day, '10:00')));
  assert (v->>'sent')::int = 0, 'once a day';

  v := tests.g5_json(format('select public.games_reminders_tick(%L)', tests.g5_at(day, '19:00')));
  assert v->>'kind' = 'streak' and (v->>'sent')::int = 1, '19:00: only Rae has a streak';
  assert (select title from public.notifications where profile_id = rst and type = 'futty_games' and data->>'kind' = 'streak') = 'Don''t lose your streak', 'the words';
  assert (select data from public.notifications where profile_id = rst and type = 'futty_games' and data->>'kind' = 'streak')
    = '{"kind": "streak", "words": "values", "variant": "streak"}'::jsonb, 'N4c-1b: the variant and the marker';
  assert tests.g5_sent(rin, 'streak') = 0, 'no streak: nothing';

  v := tests.g5_json(format('select public.games_reminders_tick(%L)', tests.g5_at(day, '21:45')));
  assert (v->>'sent')::int = 0, 'once a day';
  v := tests.g5_json(format('select public.games_reminders_tick(%L)', tests.g5_at(day, '22:00')));
  assert v->>'kind' is null and (v->>'sent')::int = 0, '22:00: quiet hours';
  v := tests.g5_json(format('select public.games_reminders_tick(%L)', tests.g5_at(day + 1, '03:00')));
  assert (v->>'sent')::int = 0, 'night: quiet hours';

  -- At most 2 a day, even called directly.
  assert not (tests.g5_json(format($q$select to_jsonb(public.games_notify_once(%L, %L, 'ready', '{}', %L))$q$,
    rst, day, tests.g5_at(day, '20:00'))))::boolean, 'no second ready';
  assert (select count(*) from public.notifications where profile_id = rst and type = 'futty_games'
    and data->>'kind' in ('ready', 'streak')) = 2, 'Rae: 2 reminders, no more';

  -- A new day starts again.
  v := tests.g5_json(format('select public.games_reminders_tick(%L)', tests.g5_at(day + 1, '09:15')));
  assert (v->>'sent')::int = 3, 'next day: Ria, Ray and Rae again';
end;
$$;

rollback;
