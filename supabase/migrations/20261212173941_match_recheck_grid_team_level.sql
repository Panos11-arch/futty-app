-- Android re-check, 12 December: two server changes in Anghelo's area.
--
-- 1. Team level on the Team tab (Panos, 12 December): when the team has no
--    saved "Looking for games" format, the app uses the format the team has
--    played most. New: team_level_format(team). It counts the team's
--    confirmed matches and completed league fixtures per format. No games:
--    null (the app shows no level). A tie: the format of the newest game
--    (my call).
--
-- 2. Grid (Panos, 12 December): picking a name that is already on the board
--    must not cost a life. game_grid_guess_for now raises name_on_board and
--    changes nothing: no life, no guess, no points, no streak change.
--    Grid for two does the same (my call: same as the daily Grid, not a
--    miss, the turn stays and the clock runs): grid_duo_answer_for raises
--    name_on_board instead of returning reason 'used'.
--
-- Re-created, word for word apart from the lines marked "-- Changed
-- (re-check):", same signatures (create or replace keeps their grants):
--  - game_grid_guess_for, grid_duo_answer_for from
--    20261212133844_match_games_same_name

-- ---- New -------------------------------------------------------------------------

-- The format a team has played most: its confirmed matches and its
-- completed league fixtures, per format. A tie goes to the format of the
-- newest game (my call). Null when the team has played no games. The same
-- access as team_level: any signed-in player.
create function public.team_level_format(p_team_id uuid)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_format text;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;
  with games as (
    select m.format, m.kickoff_at as played_at
    from public.matches m
    join public.match_sides s on s.match_id = m.id
    where s.team_id = p_team_id
      and m.status = 'confirmed'
      and m.format is not null
    union all
    select l.format, public.power_ranking_fixture_kickoff(f.scheduled_day, f.scheduled_time, f.created_at)
    from public.league_fixtures f
    join public.leagues l on l.id = f.league_id
    where p_team_id in (f.home_team_id, f.away_team_id)
      and f.status = 'completed'
      and l.format is not null
  )
  select g.format into v_format
  from games g
  group by g.format
  order by count(*) desc, max(g.played_at) desc nulls last, g.format
  limit 1;
  return v_format;
end;
$$;

-- ---- Re-created ------------------------------------------------------------------

-- Changed (same names): right when any footballer of the guessed name fits
-- the square and the name isn't on the board yet (Panos, 12 December: used
-- per name). The square takes the most famous footballer of that name who
-- fits.
-- Changed (re-check): a name already on the board raises name_on_board and
-- changes nothing (Panos, 12 December: it must not cost a life).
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

  -- Changed (re-check): the name is on the board already: refused, no life lost.
  if exists (
    select 1 from unnest(v_cells) c(id)
    join public.footballers f on f.id = c.id
    where public.footballer_name_key(f) = public.footballer_name_key(v_footballer)) then
    raise exception 'name_on_board';
  end if;
  -- Changed (re-check): a footballer of that name fits.
  select f.* into v_fit
  from public.footballers f
  where public.footballer_name_key(f) = public.footballer_name_key(v_footballer)
    and public.games_grid_fits(f, v_board->'rows'->(p_square / 3))
    and public.games_grid_fits(f, v_board->'cols'->(p_square % 3))
  order by f.fame desc, f.id
  limit 1;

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
-- Changed (re-check): a name on the board raises name_on_board and changes
-- nothing; the app keeps the turn (my call: same as the daily Grid, not a
-- miss). Wrong: nothing changes and the app passes the turn.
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
    -- Changed (re-check): refused, not a miss.
    raise exception 'name_on_board';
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

-- Signed-in players, as team_level.
revoke all on function public.team_level_format(uuid) from public, anon;
grant execute on function public.team_level_format(uuid) to authenticated, service_role;
