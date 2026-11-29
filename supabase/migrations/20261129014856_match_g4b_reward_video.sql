-- G4b: the reward video for an extra life (decided 22 November 2026; how the
-- last life works: Dimitris, 29 November 2026).
--
-- The ONLY full-screen ad. A player who has used their lives in a game may
-- CHOOSE to watch a video for one extra life in that game. The life comes
-- only from AdMob's verified reward callback (server-side verification, the
-- admob-reward Edge Function), never from the app. At most
-- app_rules.games_reward_lives_per_day (3) a day from videos, across all
-- games. Premium Plus (ads_allowed false, P1) never sees one: unlimited lives.
--
-- The last life: the play is lost, but while a video could still bring it
-- back the answer is held (not sent to the app), so a player can't see it and
-- then play on. Held = lost, the answer not asked for ("Show answer"), ads
-- allowed, a video left today, and something left to play (a quiz with every
-- question answered is over). Otherwise the answer shows as before.
--
--   1. game_reward_start(game): a pending grant for today's held play (one
--      at a time per play). Its id goes to AdMob as the callback's custom data
--      and the player's id as its user id.
--   2. AdMob calls admob-reward, which checks Google's signature and calls
--      games_credit_reward (service role): one life on that play, back to
--      playing. AdMob's transaction id makes a repeat callback do nothing.
--   3. The app reads game_state until the play is back to playing.
--
-- Re-created from their latest definitions, each with a note on what changed:
-- game_play_json, game_guess_for, game_grid_guess_for, game_quiz_answer_for
-- (20261129004920_match_g3_grid_and_quiz.sql) and games_today_for
-- (20261128205607_match_g1_games.sql). Lives everywhere are now
-- games_lives_per_day + extra_lives.

-- ---- Rules and tables ------------------------------------------------------------

alter table public.app_rules
  add column games_reward_lives_per_day integer not null default 3 check (games_reward_lives_per_day between 0 and 10);

alter table public.game_plays
  -- Lives from reward videos on this play.
  add column extra_lives integer not null default 0,
  -- The player asked for the answer instead of a video: no video after that.
  add column answer_shown boolean not null default false,
  add constraint game_plays_extra_lives check (extra_lives >= 0);

create table public.game_reward_grants (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles (id) on delete cascade,
  play_id uuid not null references public.game_plays (id) on delete cascade,
  -- The play's Cyprus day: the daily limit counts credited grants per day.
  day date not null,
  status text not null default 'pending',
  created_at timestamptz not null default now(),
  -- From AdMob's verified callback.
  transaction_id text,
  ad_unit text,
  settled_at timestamptz,
  refused_reason text,
  constraint game_reward_grants_status check (status in ('pending', 'credited', 'refused')),
  constraint game_reward_grants_settled check ((status = 'pending') = (settled_at is null)),
  constraint game_reward_grants_transaction unique (transaction_id)
);

create unique index game_reward_grants_one_pending on public.game_reward_grants (play_id) where status = 'pending';
create index game_reward_grants_credited on public.game_reward_grants (profile_id, day) where status = 'credited';

-- Own grants only; written only through the functions below.
alter table public.game_reward_grants enable row level security;
create policy "Players read their own reward grants" on public.game_reward_grants
  for select to authenticated using (profile_id = auth.uid());
revoke all on public.game_reward_grants from anon;
revoke insert, update, delete, truncate on public.game_reward_grants from authenticated;

-- ---- Helpers -----------------------------------------------------------------------

-- Lives from videos a player has had on a Cyprus day.
create or replace function public.games_reward_used(p_profile_id uuid, p_day date)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::integer from public.game_reward_grants g
  where g.profile_id = p_profile_id and g.day = p_day and g.status = 'credited';
$$;

-- Why a play can't get a video now, or null when it can (the answer is held).
create or replace function public.games_reward_refusal(p_play public.game_plays)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_board jsonb;
begin
  if (p_play).status <> 'lost' then
    return 'not_out_of_lives';
  end if;
  if (p_play).answer_shown then
    return 'answer_shown';
  end if;
  -- Premium Plus: unlimited lives and no ads (P1's ads_allowed).
  if public.games_unlimited_lives((p_play).profile_id) or not public.ads_allowed((p_play).profile_id) then
    return 'no_ads';
  end if;
  if public.games_reward_used((p_play).profile_id, (p_play).day) >= (public.app_rules_now()).games_reward_lives_per_day then
    return 'daily_limit';
  end if;
  if (p_play).game_id = 'quiz' then
    select d.board into v_board from public.daily_puzzles d where d.id = (p_play).puzzle_id;
    if cardinality((p_play).quiz_answers) >= jsonb_array_length(v_board->'questions') then
      return 'game_over';
    end if;
  end if;
  return null;
end;
$$;

-- ---- Re-created --------------------------------------------------------------------

-- Re-created from G3 (20261129004920_match_g3_grid_and_quiz.sql). Changed
-- (G4b): lives count extra_lives; a held play (lost, a video still possible)
-- keeps the answer, the grid's solutions and the quiz's unanswered questions
-- back; adds 'answerShown' and 'reward' (canWatch, usedToday, perDay; null
-- with unlimited lives).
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
  v_can_watch boolean := public.games_reward_refusal(p_play) is null;
  v_finished boolean := (p_play).status <> 'playing' and not v_can_watch;
  v_cells text[];
  v_grid jsonb;
  v_quiz jsonb;
  v_answered integer;
begin
  select * into v_puzzle from public.daily_puzzles d where d.id = (p_play).puzzle_id;
  if v_finished and v_puzzle.footballer_id is not null then
    select public.footballer_json(f) into v_answer from public.footballers f where f.id = v_puzzle.footballer_id;
  end if;

  -- G3: Grid.
  if (p_play).game_id = 'grid' then
    v_cells := coalesce((p_play).grid_cells, array_fill(null::text, array[9]));
    v_grid := jsonb_build_object(
      'rows', v_puzzle.board->'rows',
      'cols', v_puzzle.board->'cols',
      'cells', (
        select jsonb_agg((select public.footballer_json(f) from public.footballers f where f.id = c.id) order by c.ord)
        from unnest(v_cells) with ordinality c(id, ord)),
      'filled', cardinality(array_remove(v_cells, null)),
      'solutions', case when v_finished then (
        select jsonb_agg((
            select public.footballer_json(f)
            from public.footballer_clubs fc
            join public.footballers f on f.id = fc.footballer_id
            where v_cells[s + 1] is null
              and fc.club_id = v_puzzle.board->'rows'->(s / 3)->>'id'
              and public.games_grid_fits(f, v_puzzle.board->'cols'->(s % 3))
              and f.id <> all (array_remove(v_cells, null))
            order by f.fame desc, f.id
            limit 1)
          order by s)
        from generate_series(0, 8) s) end);
  end if;

  -- G3: Quiz.
  if (p_play).game_id = 'quiz' then
    v_answered := cardinality((p_play).quiz_answers);
    v_quiz := jsonb_build_object(
      'total', jsonb_array_length(v_puzzle.board->'questions'),
      'answered', v_answered,
      'score', (
        select count(*)
        from unnest((p_play).quiz_answers) with ordinality a(chosen, i)
        where a.chosen = (v_puzzle.board->'questions'->(a.i::integer - 1)->>'answer')::smallint),
      'questions', coalesce((
        select jsonb_agg(jsonb_build_object(
            'kind', q.value->'kind',
            'subject', q.value->'subject',
            'options', q.value->'options',
            'chosen', case when q.i <= v_answered then (p_play).quiz_answers[q.i] end,
            'answer', case when q.i <= v_answered or v_finished then q.value->'answer' end)
          order by q.i)
        from jsonb_array_elements(v_puzzle.board->'questions') with ordinality q(value, i)
        where q.i <= v_answered + 1 or v_finished), '[]'::jsonb));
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
    'livesLeft', case when v_unlimited then null else greatest(v_lives + (p_play).extra_lives - (p_play).wrong_guesses, 0) end,
    'answer', v_answer,
    'answerShown', (p_play).answer_shown,
    'reward', case when not v_unlimited then jsonb_build_object(
      'canWatch', v_can_watch,
      'usedToday', public.games_reward_used((p_play).profile_id, (p_play).day),
      'perDay', (public.app_rules_now()).games_reward_lives_per_day) end,
    'grid', v_grid,
    'quiz', v_quiz);
end;
$$;

-- Re-created from G1 (20261128205607_match_g1_games.sql). Changed (G4b):
-- livesLeft counts extra_lives.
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
      'livesLeft', case when v_unlimited then null
        else greatest(v_lives + coalesce(gp.extra_lives, 0) - coalesce(gp.wrong_guesses, 0), 0) end)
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

-- Re-created from G3 (20261129004920_match_g3_grid_and_quiz.sql). Changed
-- (G4b): lost at games_lives_per_day + extra_lives wrong guesses.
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
  select d.* into v_puzzle from public.daily_puzzles d where d.id = v_play.puzzle_id;
  if v_puzzle.footballer_id is null then
    raise exception 'wrong_game';
  end if;
  if p_footballer_id is null or not exists (select 1 from public.footballers f where f.id = p_footballer_id) then
    raise exception 'unknown_footballer';
  end if;
  if p_footballer_id = any (v_play.guesses) then
    raise exception 'already_guessed';
  end if;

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
        status = case when not v_unlimited and gp.wrong_guesses + 1 >= v_lives + gp.extra_lives then 'lost' else 'playing' end,
        finished_at = case when not v_unlimited and gp.wrong_guesses + 1 >= v_lives + gp.extra_lives then p_now end
    where gp.id = v_play.id
    returning gp.* into v_play;
  end if;
  return public.game_play_json(v_play);
end;
$$;

-- Re-created from G3 (20261129004920_match_g3_grid_and_quiz.sql). Changed
-- (G4b): lost at games_lives_per_day + extra_lives wrong guesses.
create or replace function public.game_grid_guess_for(p_profile_id uuid, p_square integer, p_footballer_id text, p_now timestamptz)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_play public.game_plays := public.games_open_play(p_profile_id, 'grid', p_now);
  v_board jsonb;
  v_footballer public.footballers;
  v_cells text[];
  v_lives integer := (public.app_rules_now()).games_lives_per_day;
  v_unlimited boolean := public.games_unlimited_lives(p_profile_id);
begin
  if p_square is null or p_square not between 0 and 8 then
    raise exception 'invalid_square';
  end if;
  select f.* into v_footballer from public.footballers f where f.id = p_footballer_id;
  if v_footballer.id is null then
    raise exception 'unknown_footballer';
  end if;
  v_cells := coalesce(v_play.grid_cells, array_fill(null::text, array[9]));
  if v_cells[p_square + 1] is not null then
    raise exception 'square_filled';
  end if;
  select d.board into v_board from public.daily_puzzles d where d.id = v_play.puzzle_id;

  if array_position(v_cells, p_footballer_id) is null
    and public.games_grid_fits(v_footballer, v_board->'rows'->(p_square / 3))
    and public.games_grid_fits(v_footballer, v_board->'cols'->(p_square % 3)) then
    v_cells[p_square + 1] := p_footballer_id;
    update public.game_plays gp
    set grid_cells = v_cells,
        guesses = gp.guesses || p_footballer_id,
        status = case when array_position(v_cells, null) is null then 'won' else 'playing' end,
        finished_at = case when array_position(v_cells, null) is null then p_now end
    where gp.id = v_play.id
    returning gp.* into v_play;
  else
    update public.game_plays gp
    set grid_cells = v_cells,
        guesses = gp.guesses || p_footballer_id,
        wrong_guesses = gp.wrong_guesses + 1,
        status = case when not v_unlimited and gp.wrong_guesses + 1 >= v_lives + gp.extra_lives then 'lost' else 'playing' end,
        finished_at = case when not v_unlimited and gp.wrong_guesses + 1 >= v_lives + gp.extra_lives then p_now end
    where gp.id = v_play.id
    returning gp.* into v_play;
  end if;
  return public.game_play_json(v_play);
end;
$$;

-- Re-created from G3 (20261129004920_match_g3_grid_and_quiz.sql). Changed
-- (G4b): lost at games_lives_per_day + extra_lives wrong answers.
create or replace function public.game_quiz_answer_for(p_profile_id uuid, p_question integer, p_option integer, p_now timestamptz)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_play public.game_plays := public.games_open_play(p_profile_id, 'quiz', p_now);
  v_board jsonb;
  v_answered integer := cardinality(v_play.quiz_answers);
  v_total integer;
  v_right boolean;
  v_lives integer := (public.app_rules_now()).games_lives_per_day;
  v_unlimited boolean := public.games_unlimited_lives(p_profile_id);
begin
  if p_question is distinct from v_answered then
    raise exception 'already_answered';
  end if;
  if p_option is null or p_option not between 0 and 3 then
    raise exception 'invalid_option';
  end if;
  select d.board into v_board from public.daily_puzzles d where d.id = v_play.puzzle_id;
  v_total := jsonb_array_length(v_board->'questions');
  v_right := p_option = (v_board->'questions'->v_answered->>'answer')::integer;

  update public.game_plays gp
  set quiz_answers = gp.quiz_answers || p_option::smallint,
      wrong_guesses = gp.wrong_guesses + case when v_right then 0 else 1 end,
      status = case
        when not v_right and not v_unlimited and gp.wrong_guesses + 1 >= v_lives + gp.extra_lives then 'lost'
        when v_answered + 1 >= v_total then 'won'
        else 'playing' end,
      finished_at = case
        when (not v_right and not v_unlimited and gp.wrong_guesses + 1 >= v_lives + gp.extra_lives)
          or v_answered + 1 >= v_total then p_now end
  where gp.id = v_play.id
  returning gp.* into v_play;
  return public.game_play_json(v_play);
end;
$$;

-- ---- The reward ----------------------------------------------------------------------

-- Today's play of a game, locked; errors when there's none.
create or replace function public.games_today_play(p_profile_id uuid, p_game_id text, p_now timestamptz)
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
  where gp.profile_id = p_profile_id and gp.puzzle_id = v_puzzle_id
  for update;
  if v_play.id is null then
    raise exception 'not_started';
  end if;
  return v_play;
end;
$$;

-- Before the video: a pending grant for today's held play (the same one again
-- while it's pending). Refused with the reason when no video is possible.
create or replace function public.game_reward_start_for(p_profile_id uuid, p_game_id text, p_now timestamptz)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_play public.game_plays := public.games_today_play(p_profile_id, p_game_id, p_now);
  v_refusal text := public.games_reward_refusal(v_play);
  v_grant_id uuid;
begin
  if v_refusal is not null then
    raise exception '%', v_refusal;
  end if;
  select g.id into v_grant_id from public.game_reward_grants g where g.play_id = v_play.id and g.status = 'pending';
  if v_grant_id is null then
    insert into public.game_reward_grants (profile_id, play_id, day, created_at)
    values (p_profile_id, v_play.id, v_play.day, p_now)
    returning id into v_grant_id;
  end if;
  return jsonb_build_object('grantId', v_grant_id);
end;
$$;

-- "Show answer": no video for this play after that; the answer shows.
create or replace function public.game_show_answer_for(p_profile_id uuid, p_game_id text, p_now timestamptz)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_play public.game_plays := public.games_today_play(p_profile_id, p_game_id, p_now);
begin
  if v_play.status <> 'lost' then
    raise exception 'not_out_of_lives';
  end if;
  update public.game_plays gp set answer_shown = true where gp.id = v_play.id returning gp.* into v_play;
  update public.game_reward_grants g
  set status = 'refused', refused_reason = 'answer_shown', settled_at = p_now
  where g.play_id = v_play.id and g.status = 'pending';
  return public.game_play_json(v_play);
end;
$$;

-- AdMob's verified reward callback (admob-reward, service role only): one
-- life on the grant's play, back to playing. Returns 'credited', 'duplicate'
-- (this transaction was seen before) or why it was refused. A refusal is
-- kept on the grant; the player keeps the held play and can try again.
create or replace function public.games_credit_reward(
  p_grant_id uuid, p_user_id text, p_transaction_id text, p_ad_unit text, p_now timestamptz default now())
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_grant public.game_reward_grants;
  v_play public.game_plays;
  v_refusal text;
begin
  if p_transaction_id is null or p_transaction_id = '' then
    raise exception 'missing_transaction';
  end if;
  if exists (select 1 from public.game_reward_grants g where g.transaction_id = p_transaction_id) then
    return 'duplicate';
  end if;

  select g.* into v_grant from public.game_reward_grants g where g.id = p_grant_id for update;
  if v_grant.id is null then
    return 'unknown_grant';
  end if;
  if v_grant.profile_id::text is distinct from p_user_id then
    return 'wrong_user';
  end if;
  if v_grant.status <> 'pending' then
    return 'not_pending';
  end if;

  -- One player's videos one at a time, so the daily limit holds across games.
  perform pg_advisory_xact_lock(hashtextextended('games_reward:' || v_grant.profile_id::text, 0));
  select gp.* into v_play from public.game_plays gp where gp.id = v_grant.play_id for update;
  v_refusal := case
    when v_play.day <> public.cyprus_date(p_now) then 'day_over'
    else public.games_reward_refusal(v_play) end;

  if v_refusal is not null then
    update public.game_reward_grants g
    set status = 'refused', refused_reason = v_refusal, transaction_id = p_transaction_id,
        ad_unit = p_ad_unit, settled_at = p_now
    where g.id = v_grant.id;
    return v_refusal;
  end if;

  update public.game_plays gp
  set extra_lives = gp.extra_lives + 1, status = 'playing', finished_at = null
  where gp.id = v_play.id;
  update public.game_reward_grants g
  set status = 'credited', transaction_id = p_transaction_id, ad_unit = p_ad_unit, settled_at = p_now
  where g.id = v_grant.id;
  return 'credited';
end;
$$;

-- ---- What the app calls ------------------------------------------------------------

create or replace function public.game_reward_start(p_game_id text)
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
  return public.game_reward_start_for(v_me, p_game_id, now());
end;
$$;

create or replace function public.game_show_answer(p_game_id text)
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
  return public.game_show_answer_for(v_me, p_game_id, now());
end;
$$;

-- ---- Grants ------------------------------------------------------------------------

-- Internal: service_role only.
revoke all on function public.games_reward_used(uuid, date) from public, anon, authenticated;
grant execute on function public.games_reward_used(uuid, date) to service_role;
revoke all on function public.games_reward_refusal(public.game_plays) from public, anon, authenticated;
grant execute on function public.games_reward_refusal(public.game_plays) to service_role;
revoke all on function public.game_play_json(public.game_plays) from public, anon, authenticated;
grant execute on function public.game_play_json(public.game_plays) to service_role;
revoke all on function public.games_today_for(uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.games_today_for(uuid, timestamptz) to service_role;
revoke all on function public.game_guess_for(uuid, text, text, timestamptz) from public, anon, authenticated;
grant execute on function public.game_guess_for(uuid, text, text, timestamptz) to service_role;
revoke all on function public.game_grid_guess_for(uuid, integer, text, timestamptz) from public, anon, authenticated;
grant execute on function public.game_grid_guess_for(uuid, integer, text, timestamptz) to service_role;
revoke all on function public.game_quiz_answer_for(uuid, integer, integer, timestamptz) from public, anon, authenticated;
grant execute on function public.game_quiz_answer_for(uuid, integer, integer, timestamptz) to service_role;
revoke all on function public.games_today_play(uuid, text, timestamptz) from public, anon, authenticated;
grant execute on function public.games_today_play(uuid, text, timestamptz) to service_role;
revoke all on function public.game_reward_start_for(uuid, text, timestamptz) from public, anon, authenticated;
grant execute on function public.game_reward_start_for(uuid, text, timestamptz) to service_role;
revoke all on function public.game_show_answer_for(uuid, text, timestamptz) from public, anon, authenticated;
grant execute on function public.game_show_answer_for(uuid, text, timestamptz) to service_role;
revoke all on function public.games_credit_reward(uuid, text, text, text, timestamptz) from public, anon, authenticated;
grant execute on function public.games_credit_reward(uuid, text, text, text, timestamptz) to service_role;

-- Signed-in players.
revoke all on function public.game_reward_start(text) from public, anon;
grant execute on function public.game_reward_start(text) to authenticated, service_role;
revoke all on function public.game_show_answer(text) from public, anon;
grant execute on function public.game_show_answer(text) to authenticated, service_role;
