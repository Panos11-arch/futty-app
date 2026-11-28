-- G1: Futty Games, the daily engine. Decisions: Panos, Dimitris and Anghelo,
-- 22 November 2026; lives, scope and points: Dimitris, 28 November 2026.
--
--   games          The games on the hub. G1 has one: Guess the player.
--   daily_puzzles  One puzzle per game per Cyprus day, the same for every
--                  player, chosen ahead by games_pick_puzzles (a job) from
--                  the footballers table (S21), never repeating within
--                  app_rules.games_no_repeat_days. Holds the answer, so the
--                  app can't read it: only the functions below do.
--   game_plays     One play per player per game per day. Guesses are
--                  checked here, on the server; the answer reaches the app
--                  only once the play is finished.
--
-- Lives: app_rules.games_lives_per_day (3) per game per day. A wrong guess
-- costs one; at none left the play is lost. Premium Plus has unlimited lives
-- (spec 13); Basic and Premium earn more only through G4's reward video.
-- Streak: consecutive Cyprus days with at least one finished (won or lost)
-- play. Points: none in G1 (G5 scores plays and adds the leaderboard).
-- A5: G1 shows no other player's name; G5's leaderboard names players
-- through get_public_profiles.
--
-- Schedule (Panos, at deployment; docs/release-checklist.md):
--   select cron.schedule('games-pick-puzzles', '5 * * * *', $$ select public.games_pick_puzzles(now()) $$);
-- Every read also makes today's puzzle if the job is late, so a player never
-- finds none.

-- ---- Rules -----------------------------------------------------------------------

alter table public.app_rules
  add column games_lives_per_day integer not null default 3 check (games_lives_per_day between 1 and 10),
  add column games_no_repeat_days integer not null default 7 check (games_no_repeat_days between 1 and 60),
  -- Puzzles are chosen among this many of the most famous footballers.
  add column games_pool_size integer not null default 200 check (games_pool_size between 10 and 5000);

-- ---- Tables ----------------------------------------------------------------------

create table public.games (
  id text primary key,
  title text not null,
  subtitle text not null,
  sort_order integer not null default 0,
  active boolean not null default true,
  constraint games_id check (id ~ '^[a-z][a-z0-9_]{1,30}$')
);

alter table public.games enable row level security;
create policy "Signed-in players read games" on public.games
  for select to authenticated using (true);
revoke all on public.games from anon;
revoke insert, update, delete, truncate on public.games from authenticated;

insert into public.games (id, title, subtitle, sort_order)
values ('guess_player', 'Guess the player', 'Six clues, one footballer', 1);

create table public.daily_puzzles (
  id uuid primary key default gen_random_uuid(),
  game_id text not null references public.games (id) on delete cascade,
  day date not null,
  footballer_id text not null references public.footballers (id) on delete restrict,
  -- Guess the player: the six clues, as they were on the day it was chosen.
  clues jsonb not null default '[]',
  created_at timestamptz not null default now(),
  constraint daily_puzzles_one_a_day unique (game_id, day),
  constraint daily_puzzles_clues check (jsonb_typeof(clues) = 'array')
);

create index daily_puzzles_footballer on public.daily_puzzles (game_id, footballer_id, day);

-- No policy: the answer is never readable by the app.
alter table public.daily_puzzles enable row level security;
revoke all on public.daily_puzzles from anon, authenticated;

create table public.game_plays (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles (id) on delete cascade,
  puzzle_id uuid not null references public.daily_puzzles (id) on delete cascade,
  game_id text not null references public.games (id) on delete cascade,
  day date not null,
  status text not null default 'playing',
  clues_shown integer not null default 1,
  wrong_guesses integer not null default 0,
  guesses text[] not null default '{}',
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  constraint game_plays_once unique (profile_id, puzzle_id),
  constraint game_plays_status check (status in ('playing', 'won', 'lost')),
  constraint game_plays_finished check ((status = 'playing') = (finished_at is null)),
  constraint game_plays_clues check (clues_shown between 1 and 6),
  constraint game_plays_wrong check (wrong_guesses >= 0)
);

create index game_plays_profile_day on public.game_plays (profile_id, day desc);

-- Own plays only; written only through the functions below.
alter table public.game_plays enable row level security;
create policy "Players read their own plays" on public.game_plays
  for select to authenticated using (profile_id = auth.uid());
revoke all on public.game_plays from anon;
revoke insert, update, delete, truncate on public.game_plays from authenticated;

-- ---- Choosing puzzles ------------------------------------------------------------

-- Guess the player's six clues, hardest first: position, years active, year
-- of birth, the flag's colours (shirt_colours), nationality, first letter.
create or replace function public.games_guess_player_clues(p_footballer public.footballers)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_build_array(
    jsonb_build_object('kind', 'position', 'value', (p_footballer).position),
    jsonb_build_object('kind', 'active', 'value',
      jsonb_build_object('from', (p_footballer).active_from, 'to', (p_footballer).active_to)),
    jsonb_build_object('kind', 'born', 'value', (p_footballer).birth_year),
    jsonb_build_object('kind', 'shirt', 'value', to_jsonb((p_footballer).shirt_colours)),
    jsonb_build_object('kind', 'nationality', 'value', (p_footballer).nationality_name),
    jsonb_build_object('kind', 'initial', 'value', upper(left((p_footballer).name, 1))));
$$;

-- Makes the game's puzzle for p_day if it has none. The answer is a random
-- footballer among the most famous whose clues are all known, not used for
-- this game within games_no_repeat_days of p_day (either side, so a late
-- pick never repeats a day already chosen ahead). Only when the pool is
-- smaller than that does one repeat. Returns the puzzle id, or null when
-- there are no footballers.
create or replace function public.games_ensure_puzzle(p_game_id text, p_day date)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_rules public.app_rules := public.app_rules_now();
  v_id uuid;
  v_footballer public.footballers;
begin
  select d.id into v_id from public.daily_puzzles d where d.game_id = p_game_id and d.day = p_day;
  if v_id is not null then
    return v_id;
  end if;

  select pool.* into v_footballer
  from (
    select f.*
    from public.footballers f
    where f.nationality_name is not null
      and f.birth_year is not null
      and f.active_from is not null
      and cardinality(f.shirt_colours) > 0
    order by f.fame desc, f.id
    limit v_rules.games_pool_size
  ) pool
  order by exists (
      select 1 from public.daily_puzzles d
      where d.game_id = p_game_id
        and d.footballer_id = pool.id
        and abs(d.day - p_day) < v_rules.games_no_repeat_days),
    random()
  limit 1;

  if v_footballer.id is null then
    return null;
  end if;

  insert into public.daily_puzzles (game_id, day, footballer_id, clues)
  values (p_game_id, p_day, v_footballer.id,
    case p_game_id when 'guess_player' then public.games_guess_player_clues(v_footballer) else '[]'::jsonb end)
  on conflict (game_id, day) do nothing;

  -- Another call may have made it first: everyone gets that one.
  select d.id into v_id from public.daily_puzzles d where d.game_id = p_game_id and d.day = p_day;
  return v_id;
end;
$$;

-- The job: today's and the next p_days_ahead days' puzzles for every active
-- game. Safe to run any number of times. Returns how many it made.
create or replace function public.games_pick_puzzles(p_now timestamptz default now(), p_days_ahead integer default 1)
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_today date := public.cyprus_date(p_now);
  v_game record;
  v_day date;
  v_made integer := 0;
  v_had boolean;
begin
  for v_game in select g.id from public.games g where g.active order by g.sort_order, g.id loop
    for v_day in select generate_series(v_today, v_today + greatest(coalesce(p_days_ahead, 0), 0), interval '1 day')::date loop
      v_had := exists (select 1 from public.daily_puzzles d where d.game_id = v_game.id and d.day = v_day);
      if not v_had and public.games_ensure_puzzle(v_game.id, v_day) is not null then
        v_made := v_made + 1;
      end if;
    end loop;
  end loop;
  return v_made;
end;
$$;

-- ---- Playing ---------------------------------------------------------------------

create or replace function public.games_unlimited_lives(p_profile_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select p.premium_tier = 'premium_plus' from public.profiles p where p.id = p_profile_id), false);
$$;

-- A play as the app sees it. The answer only once it's finished.
create or replace function public.game_play_json(p_play public.game_plays)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_puzzle public.daily_puzzles;
  v_unlimited boolean := public.games_unlimited_lives((p_play).profile_id);
  v_lives integer := (public.app_rules_now()).games_lives_per_day;
  v_answer jsonb;
begin
  select * into v_puzzle from public.daily_puzzles d where d.id = (p_play).puzzle_id;
  if (p_play).status <> 'playing' then
    select public.footballer_json(f) into v_answer from public.footballers f where f.id = v_puzzle.footballer_id;
  end if;
  return jsonb_build_object(
    'gameId', (p_play).game_id,
    'day', (p_play).day,
    'status', (p_play).status,
    'clues', coalesce((
      select jsonb_agg(c.value order by c.ord)
      from jsonb_array_elements(v_puzzle.clues) with ordinality c(value, ord)
      where c.ord <= (p_play).clues_shown), '[]'::jsonb),
    'cluesShown', (p_play).clues_shown,
    'cluesTotal', jsonb_array_length(v_puzzle.clues),
    'guesses', coalesce((
      select jsonb_agg(public.footballer_json(f) order by g.ord)
      from unnest((p_play).guesses) with ordinality g(id, ord)
      join public.footballers f on f.id = g.id), '[]'::jsonb),
    'unlimitedLives', v_unlimited,
    'livesPerDay', v_lives,
    'livesLeft', case when v_unlimited then null else greatest(v_lives - (p_play).wrong_guesses, 0) end,
    'answer', v_answer);
end;
$$;

-- Consecutive Cyprus days, up to today, with at least one finished play.
-- Counts from today, or from yesterday while today has none yet.
create or replace function public.games_streak_for(p_profile_id uuid, p_now timestamptz)
returns integer
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_today date := public.cyprus_date(p_now);
  v_start date;
  v_count integer;
begin
  select max(gp.day) into v_start
  from public.game_plays gp
  where gp.profile_id = p_profile_id
    and gp.status in ('won', 'lost')
    and gp.day in (v_today, v_today - 1);
  if v_start is null then
    return 0;
  end if;

  select count(*) into v_count
  from (
    select d.day, row_number() over (order by d.day desc) as rn
    from (
      select distinct gp.day
      from public.game_plays gp
      where gp.profile_id = p_profile_id
        and gp.status in ('won', 'lost')
        and gp.day <= v_start
    ) d
  ) x
  where v_start - x.day = x.rn - 1;
  return v_count;
end;
$$;

-- The hub: today's games with your status, your lives and your streak.
create or replace function public.games_today_for(p_profile_id uuid, p_now timestamptz)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_today date := public.cyprus_date(p_now);
  v_unlimited boolean := public.games_unlimited_lives(p_profile_id);
  v_lives integer := (public.app_rules_now()).games_lives_per_day;
  v_games jsonb;
begin
  perform public.games_pick_puzzles(p_now, 0);

  select coalesce(jsonb_agg(jsonb_build_object(
      'id', g.id,
      'title', g.title,
      'subtitle', g.subtitle,
      'available', d.id is not null,
      'status', coalesce(gp.status, 'play'),
      'livesLeft', case when v_unlimited then null else greatest(v_lives - coalesce(gp.wrong_guesses, 0), 0) end)
    order by g.sort_order, g.id), '[]'::jsonb)
  into v_games
  from public.games g
  left join public.daily_puzzles d on d.game_id = g.id and d.day = v_today
  left join public.game_plays gp on gp.puzzle_id = d.id and gp.profile_id = p_profile_id
  where g.active;

  return jsonb_build_object(
    'day', v_today,
    'resetsAt', ((v_today + 1)::timestamp at time zone 'Asia/Nicosia'),
    'livesPerDay', v_lives,
    'unlimitedLives', v_unlimited,
    'streak', public.games_streak_for(p_profile_id, p_now),
    'playedToday', exists (
      select 1 from public.game_plays gp
      where gp.profile_id = p_profile_id and gp.day = v_today and gp.status in ('won', 'lost')),
    'games', v_games);
end;
$$;

-- Today's puzzle of a game (made if the job is late), or an error.
create or replace function public.games_today_puzzle(p_game_id text, p_now timestamptz)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if not exists (select 1 from public.games g where g.id = p_game_id and g.active) then
    raise exception 'unknown_game';
  end if;
  v_id := public.games_ensure_puzzle(p_game_id, public.cyprus_date(p_now));
  if v_id is null then
    raise exception 'no_puzzle';
  end if;
  return v_id;
end;
$$;

-- Your play of today's puzzle, locked for an update; errors when there's
-- none or it's finished.
create or replace function public.games_open_play(p_profile_id uuid, p_game_id text, p_now timestamptz)
returns public.game_plays
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_puzzle_id uuid := public.games_today_puzzle(p_game_id, p_now);
  v_play public.game_plays;
begin
  select gp.* into v_play
  from public.game_plays gp
  where gp.profile_id = p_profile_id
    and gp.puzzle_id = v_puzzle_id
  for update;
  if v_play.id is null then
    raise exception 'not_started';
  end if;
  if v_play.status <> 'playing' then
    raise exception 'already_played';
  end if;
  return v_play;
end;
$$;

-- Starts today's play, or carries on one in progress. A finished game
-- can't be played again the same day.
create or replace function public.game_start_for(p_profile_id uuid, p_game_id text, p_now timestamptz)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_puzzle_id uuid := public.games_today_puzzle(p_game_id, p_now);
  v_play public.game_plays;
begin
  insert into public.game_plays (profile_id, puzzle_id, game_id, day, started_at)
  values (p_profile_id, v_puzzle_id, p_game_id, public.cyprus_date(p_now), p_now)
  on conflict (profile_id, puzzle_id) do nothing;

  select gp.* into v_play from public.game_plays gp
  where gp.profile_id = p_profile_id and gp.puzzle_id = v_puzzle_id;
  if v_play.status <> 'playing' then
    raise exception 'already_played';
  end if;
  return public.game_play_json(v_play);
end;
$$;

-- Your play of today's puzzle as it stands (the answer once finished), or
-- null before you start.
create or replace function public.game_state_for(p_profile_id uuid, p_game_id text, p_now timestamptz)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_puzzle_id uuid := public.games_today_puzzle(p_game_id, p_now);
  v_play public.game_plays;
begin
  select gp.* into v_play from public.game_plays gp
  where gp.profile_id = p_profile_id
    and gp.puzzle_id = v_puzzle_id;
  if v_play.id is null then
    return null;
  end if;
  return public.game_play_json(v_play);
end;
$$;

-- One more clue, up to the last.
create or replace function public.game_next_clue_for(p_profile_id uuid, p_game_id text, p_now timestamptz)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_play public.game_plays := public.games_open_play(p_profile_id, p_game_id, p_now);
  v_total integer;
begin
  select jsonb_array_length(d.clues) into v_total from public.daily_puzzles d where d.id = v_play.puzzle_id;
  update public.game_plays gp
  set clues_shown = least(gp.clues_shown + 1, greatest(v_total, 1))
  where gp.id = v_play.id
  returning gp.* into v_play;
  return public.game_play_json(v_play);
end;
$$;

-- A guess, checked against the answer here. Right: won. Wrong: one life
-- gone (none for Premium Plus) and the next clue shown; with no lives left
-- the play is lost.
create or replace function public.game_guess_for(p_profile_id uuid, p_game_id text, p_footballer_id text, p_now timestamptz)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_play public.game_plays := public.games_open_play(p_profile_id, p_game_id, p_now);
  v_puzzle public.daily_puzzles;
  v_lives integer := (public.app_rules_now()).games_lives_per_day;
  v_unlimited boolean := public.games_unlimited_lives(p_profile_id);
begin
  if p_footballer_id is null or not exists (select 1 from public.footballers f where f.id = p_footballer_id) then
    raise exception 'unknown_footballer';
  end if;
  if p_footballer_id = any (v_play.guesses) then
    raise exception 'already_guessed';
  end if;
  select d.* into v_puzzle from public.daily_puzzles d where d.id = v_play.puzzle_id;

  if p_footballer_id = v_puzzle.footballer_id then
    update public.game_plays gp
    set guesses = gp.guesses || p_footballer_id, status = 'won', finished_at = p_now
    where gp.id = v_play.id
    returning gp.* into v_play;
  else
    update public.game_plays gp
    set guesses = gp.guesses || p_footballer_id,
        wrong_guesses = gp.wrong_guesses + 1,
        clues_shown = least(gp.clues_shown + 1, greatest(jsonb_array_length(v_puzzle.clues), 1)),
        status = case when not v_unlimited and gp.wrong_guesses + 1 >= v_lives then 'lost' else 'playing' end,
        finished_at = case when not v_unlimited and gp.wrong_guesses + 1 >= v_lives then p_now end
    where gp.id = v_play.id
    returning gp.* into v_play;
  end if;
  return public.game_play_json(v_play);
end;
$$;

-- Yesterday's answers (that day is over in Cyprus), with how you did.
create or replace function public.games_yesterday_for(p_profile_id uuid, p_now timestamptz)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'gameId', g.id,
      'title', g.title,
      'day', d.day,
      'answer', public.footballer_json(f),
      'yourStatus', gp.status)
    order by g.sort_order, g.id), '[]'::jsonb)
  from public.games g
  join public.daily_puzzles d on d.game_id = g.id and d.day = public.cyprus_date(p_now) - 1
  join public.footballers f on f.id = d.footballer_id
  left join public.game_plays gp on gp.puzzle_id = d.id and gp.profile_id = p_profile_id
  where g.active;
$$;

-- ---- What the app calls ------------------------------------------------------------
-- Always the caller and the server's clock: the app never sends a time.

create or replace function public.games_me()
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'not_signed_in';
  end if;
  return auth.uid();
end;
$$;

create or replace function public.games_today()
returns jsonb
language sql
volatile
security definer
set search_path = ''
as $$ select public.games_today_for(public.games_me(), now()); $$;

create or replace function public.games_yesterday()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$ select public.games_yesterday_for(public.games_me(), now()); $$;

create or replace function public.game_state(p_game_id text)
returns jsonb
language sql
volatile
security definer
set search_path = ''
as $$ select public.game_state_for(public.games_me(), p_game_id, now()); $$;

create or replace function public.game_start(p_game_id text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_me uuid := public.games_me();
begin
  perform public.assert_age_ok();
  return public.game_start_for(v_me, p_game_id, now());
end;
$$;

create or replace function public.game_next_clue(p_game_id text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_me uuid := public.games_me();
begin
  perform public.assert_age_ok();
  return public.game_next_clue_for(v_me, p_game_id, now());
end;
$$;

create or replace function public.game_guess(p_game_id text, p_footballer_id text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_me uuid := public.games_me();
begin
  perform public.assert_age_ok();
  return public.game_guess_for(v_me, p_game_id, p_footballer_id, now());
end;
$$;

-- ---- Grants ------------------------------------------------------------------------

-- Internal: service_role only.
revoke all on function public.games_guess_player_clues(public.footballers) from public, anon, authenticated;
grant execute on function public.games_guess_player_clues(public.footballers) to service_role;
revoke all on function public.games_ensure_puzzle(text, date) from public, anon, authenticated;
grant execute on function public.games_ensure_puzzle(text, date) to service_role;
revoke all on function public.games_pick_puzzles(timestamptz, integer) from public, anon, authenticated;
grant execute on function public.games_pick_puzzles(timestamptz, integer) to service_role;
revoke all on function public.games_unlimited_lives(uuid) from public, anon, authenticated;
grant execute on function public.games_unlimited_lives(uuid) to service_role;
revoke all on function public.game_play_json(public.game_plays) from public, anon, authenticated;
grant execute on function public.game_play_json(public.game_plays) to service_role;
revoke all on function public.games_streak_for(uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.games_streak_for(uuid, timestamptz) to service_role;
revoke all on function public.games_today_for(uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.games_today_for(uuid, timestamptz) to service_role;
revoke all on function public.games_today_puzzle(text, timestamptz) from public, anon, authenticated;
grant execute on function public.games_today_puzzle(text, timestamptz) to service_role;
revoke all on function public.games_open_play(uuid, text, timestamptz) from public, anon, authenticated;
grant execute on function public.games_open_play(uuid, text, timestamptz) to service_role;
revoke all on function public.game_start_for(uuid, text, timestamptz) from public, anon, authenticated;
grant execute on function public.game_start_for(uuid, text, timestamptz) to service_role;
revoke all on function public.game_state_for(uuid, text, timestamptz) from public, anon, authenticated;
grant execute on function public.game_state_for(uuid, text, timestamptz) to service_role;
revoke all on function public.game_next_clue_for(uuid, text, timestamptz) from public, anon, authenticated;
grant execute on function public.game_next_clue_for(uuid, text, timestamptz) to service_role;
revoke all on function public.game_guess_for(uuid, text, text, timestamptz) from public, anon, authenticated;
grant execute on function public.game_guess_for(uuid, text, text, timestamptz) to service_role;
revoke all on function public.games_yesterday_for(uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.games_yesterday_for(uuid, timestamptz) to service_role;
revoke all on function public.games_me() from public, anon, authenticated;
grant execute on function public.games_me() to service_role;

-- Signed-in players.
revoke all on function public.games_today() from public, anon;
grant execute on function public.games_today() to authenticated, service_role;
revoke all on function public.games_yesterday() from public, anon;
grant execute on function public.games_yesterday() to authenticated, service_role;
revoke all on function public.game_state(text) from public, anon;
grant execute on function public.game_state(text) to authenticated, service_role;
revoke all on function public.game_start(text) from public, anon;
grant execute on function public.game_start(text) to authenticated, service_role;
revoke all on function public.game_next_clue(text) from public, anon;
grant execute on function public.game_next_clue(text) to authenticated, service_role;
revoke all on function public.game_guess(text, text) from public, anon;
grant execute on function public.game_guess(text, text) to authenticated, service_role;
