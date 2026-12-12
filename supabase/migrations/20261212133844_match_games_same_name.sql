-- Follow-up to the 12 December bug hunt (PR 511): footballers who share a
-- name (16 names, e.g. Luis Suárez x3, Pepe, Fred).
--
-- Decision (Anghelo, 12 December): the guess list shows one row per name,
-- with no country or other detail, since every way to tell them apart is a
-- clue. The server accepts a guessed name if ANY footballer with that name
-- is right:
--  - Guess the player and Career path: the answer has that name.
--  - Grid and Grid for two: any footballer with that name fits both of the
--    square's categories.
-- Grid "used already" is per name (Panos, 12 December): once a name is on
-- the board it is used, in the daily Grid and in Grid for two, whichever
-- player placed it.
--
-- "The same name" is footballer_search_key(name), accents and case ignored
-- (my call): the grouping footballers_refresh_display_names already uses
-- for "Ronaldo (Brazil)".
--
-- Points, streaks and the leaderboard are unchanged: they read only
-- clues_shown, wrong_guesses, grid_cells and quiz_answers, which keep their
-- meaning. game_play_json is unchanged.
--
-- New: footballer_name_key, search_guess_footballers.
-- Re-created, word for word apart from the lines marked "-- New:" or
-- "-- Changed:", same signatures (create or replace keeps their grants):
--  - game_guess_for, game_grid_guess_for from 20261129014856_match_g4b_reward_video
--  - grid_duo_answer_for from 20261130210000_match_games_v2

-- ---- New -------------------------------------------------------------------------

-- The key two footballers share when they have the same name.
create function public.footballer_name_key(p_footballer public.footballers)
returns text
language sql
stable
set search_path = ''
as $$
  select public.footballer_search_key((p_footballer).name);
$$;

-- The guess list: one row per name (the most famous footballer of that
-- name stands for it), so nothing in the list tells same-name footballers
-- apart. Same matching and order as search_footballers, which Dream teams
-- keeps using.
create function public.search_guess_footballers(p_query text, p_limit integer default 30)
returns setof jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_key text := public.footballer_search_key(p_query);
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;
  return query
    with matches as (
      select f, public.footballer_name_key(f) as name_key,
        row_number() over (partition by public.footballer_name_key(f) order by f.fame desc, f.id) as rank
      from public.footballers f
      where not exists (
        select 1 from unnest(string_to_array(nullif(v_key, ''), ' ')) w
        where strpos(f.search_text, w) = 0)
    )
    select public.footballer_json(m.f)
    from matches m
    where m.rank = 1
    order by (v_key <> '' and (m.f).search_text like v_key || '%') desc, (m.f).fame desc, (m.f).name, (m.f).id
    limit least(greatest(coalesce(p_limit, 30), 1), 50);
end;
$$;

-- ---- Re-created ------------------------------------------------------------------

-- Re-created from G3 (20261129004920_match_g3_grid_and_quiz.sql). Changed
-- (G4b): lost at games_lives_per_day + extra_lives wrong guesses.
-- Changed (same names): right when the answer has the guessed name; the
-- answer's id is kept, so the reveal and the wrong-guess list stay right.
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
  -- New: the guessed name and the answer's.
  v_guess_key text;
  v_answer_key text;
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
  -- New: a name already guessed, through any footballer of that name.
  select public.footballer_name_key(f) into v_guess_key from public.footballers f where f.id = p_footballer_id;
  select public.footballer_name_key(f) into v_answer_key from public.footballers f where f.id = v_puzzle.footballer_id;
  if exists (
    select 1 from unnest(v_play.guesses) g(id)
    join public.footballers f on f.id = g.id
    where public.footballer_name_key(f) = v_guess_key) then
    raise exception 'already_guessed';
  end if;

  -- Changed: the answer's name, not only the answer's id.
  if p_footballer_id = v_puzzle.footballer_id or v_guess_key = v_answer_key then
    update public.game_plays gp
    -- Changed: the answer's id.
    set guesses = gp.guesses || v_puzzle.footballer_id, status = 'won', finished_at = p_now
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
-- Changed (same names): right when any footballer of the guessed name fits
-- the square and the name isn't on the board yet (Panos, 12 December: used
-- per name). The square takes the most famous footballer of that name who
-- fits.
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
  -- New: the footballer of the guessed name who fills the square.
  v_fit public.footballers;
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

  -- New: the name is free on the board, and a footballer of that name fits.
  if not exists (
    select 1 from unnest(v_cells) c(id)
    join public.footballers f on f.id = c.id
    where public.footballer_name_key(f) = public.footballer_name_key(v_footballer)) then
    select f.* into v_fit
    from public.footballers f
    where public.footballer_name_key(f) = public.footballer_name_key(v_footballer)
      and public.games_grid_fits(f, v_board->'rows'->(p_square / 3))
      and public.games_grid_fits(f, v_board->'cols'->(p_square % 3))
    order by f.fame desc, f.id
    limit 1;
  end if;

  -- Changed: the fitting footballer of that name.
  if v_fit.id is not null then
    v_cells[p_square + 1] := v_fit.id;
    update public.game_plays gp
    set grid_cells = v_cells,
        guesses = gp.guesses || v_fit.id,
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

-- A player's answer for a square: right when the footballer fits its row
-- and column (any footballer, not only the modern ones) and hasn't been used
-- in this game. Right: the square takes the footballer and the mark. Wrong
-- or already used: nothing changes (the app passes the turn).
-- Changed (same names): as game_grid_guess_for, per name: used when the
-- name is on the board (whichever player placed it); right when any
-- footballer of that name fits, and the square takes the most famous one.
create or replace function public.grid_duo_answer_for(p_profile_id uuid, p_game_id uuid, p_square integer, p_footballer_id text, p_mark text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_game public.grid_duo_games := public.grid_duo_open(p_profile_id, p_game_id);
  v_footballer public.footballers;
  v_reason text;
  -- New: the footballer of the guessed name who fills the square.
  v_fit public.footballers;
begin
  perform public.grid_duo_check_move(v_game, p_square, p_mark);
  select f.* into v_footballer from public.footballers f where f.id = p_footballer_id;
  if v_footballer.id is null then
    raise exception 'unknown_footballer';
  end if;

  -- Changed: the name, not only the footballer, is on the board.
  if exists (
    select 1 from unnest(v_game.cells) c(id)
    join public.footballers f on f.id = c.id
    where public.footballer_name_key(f) = public.footballer_name_key(v_footballer)) then
    v_reason := 'used';
  else
    -- New: the most famous footballer of that name who fits.
    select f.* into v_fit
    from public.footballers f
    where public.footballer_name_key(f) = public.footballer_name_key(v_footballer)
      and public.games_grid_fits(f, v_game.board->'rows'->(p_square / 3))
      and public.games_grid_fits(f, v_game.board->'cols'->(p_square % 3))
    order by f.fame desc, f.id
    limit 1;
    -- Changed: wrong when no footballer of that name fits.
    if v_fit.id is null then
      v_reason := 'wrong';
    else
      v_footballer := v_fit;
      update public.grid_duo_games g
      -- Changed: the fitting footballer's id.
      set cells[p_square + 1] = v_fit.id, marks[p_square + 1] = p_mark
      where g.id = v_game.id
      returning g.* into v_game;
    end if;
  end if;

  return jsonb_build_object(
    'right', v_reason is null,
    'reason', v_reason,
    'footballer', public.footballer_json(v_footballer),
    'game', public.grid_duo_json(v_game));
end;
$$;

-- ---- Grants --------------------------------------------------------------------

-- Internal: service_role only.
revoke all on function public.footballer_name_key(public.footballers) from public, anon, authenticated;
grant execute on function public.footballer_name_key(public.footballers) to service_role;

-- Signed-in players.
revoke all on function public.search_guess_footballers(text, integer) from public, anon;
grant execute on function public.search_guess_footballers(text, integer) to authenticated, service_role;
