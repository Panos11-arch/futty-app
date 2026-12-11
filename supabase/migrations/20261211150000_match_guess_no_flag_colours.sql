-- Guess the player: the "Flag colours" clue goes (Panos, 11 December). Five
-- clues, hardest first: position, years active, year of birth, nationality,
-- first letter.
--
-- 1. games_guess_player_clues, re-created from
--    20261211113054_match_guess_nationality_code.sql (its latest definition)
--    without the 'shirt' clue. The nationality clue keeps its 'code'.
-- 2. The puzzles already stored (daily_puzzles keeps each day's clues as they
--    were made): a guess_player puzzle that nobody has played (no game_plays
--    row) loses its 'shirt' clue, found by its kind and never by its place
--    (games_drop_flag_colours_clue, run once here). A puzzle already played
--    keeps its six clues, so a player's revealed clues never shift.
--    cluesTotal and the last clue follow jsonb_array_length(clues), so the
--    app counts five or six from the puzzle itself.
-- 3. The games list's subtitle says five.
-- 4. games_ensure_puzzle, re-created from 20261130210000_match_games_v2.sql
--    (its latest definition). Changed: Guess the player's pool no longer
--    asks for shirt_colours, so footballers without flag colours can be
--    picked. Everything else, Career path's pool included, is unchanged.
--
-- Unchanged: the score (1000 - 150 per extra clue - 100 per wrong guess,
-- at least 100) does not depend on how many clues there are.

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
    jsonb_build_object('kind', 'nationality', 'value', (p_footballer).nationality_name)
      || case when (p_footballer).country_code is not null
           then jsonb_build_object('code', (p_footballer).country_code)
           else '{}'::jsonb end,
    jsonb_build_object('kind', 'initial', 'value', upper(left((p_footballer).name, 1))));
$$;

-- Internal: service_role only.
revoke all on function public.games_guess_player_clues(public.footballers) from public, anon, authenticated;
grant execute on function public.games_guess_player_clues(public.footballers) to service_role;

-- The stored puzzles nobody has played: the 'shirt' clue, by its kind, goes;
-- the others keep their order. A function so the SQL tests can run it on a
-- puzzle stored the old way; internal, service_role only. Returns how many
-- puzzles changed.
create or replace function public.games_drop_flag_colours_clue()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  update public.daily_puzzles d
  set clues = coalesce((
    select jsonb_agg(c.value order by c.ord)
    from jsonb_array_elements(d.clues) with ordinality c(value, ord)
    where c.value->>'kind' is distinct from 'shirt'), '[]'::jsonb)
  where d.game_id = 'guess_player'
    and exists (select 1 from jsonb_array_elements(d.clues) x where x->>'kind' = 'shirt')
    and not exists (select 1 from public.game_plays gp where gp.puzzle_id = d.id);
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke all on function public.games_drop_flag_colours_clue() from public, anon, authenticated;
grant execute on function public.games_drop_flag_colours_clue() to service_role;

select public.games_drop_flag_colours_clue();

update public.games
set subtitle = 'Five clues, one footballer'
where id = 'guess_player';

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
  v_board jsonb;
begin
  select d.id into v_id from public.daily_puzzles d where d.game_id = p_game_id and d.day = p_day;
  if v_id is not null then
    return v_id;
  end if;

  -- G3: a board, no one answer.
  if p_game_id in ('grid', 'quiz') then
    v_board := case p_game_id when 'grid' then public.games_make_grid() else public.games_make_quiz() end;
    if v_board is null then
      return null;
    end if;
    insert into public.daily_puzzles (game_id, day, board)
    values (p_game_id, p_day, v_board)
    on conflict (game_id, day) do nothing;
    select d.id into v_id from public.daily_puzzles d where d.game_id = p_game_id and d.day = p_day;
    return v_id;
  end if;

  select pool.* into v_footballer
  from (
    select f.*
    from public.footballers f
    where f.active_from >= v_rules.games_min_career_start
      and case p_game_id
      when 'career_path' then
        (select count(*) from public.footballer_clubs c where c.footballer_id = f.id) >= 3
      else
        f.nationality_name is not null
        and f.birth_year is not null
        and f.active_from is not null
      end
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
    case p_game_id
      when 'guess_player' then public.games_guess_player_clues(v_footballer)
      when 'career_path' then public.games_career_path_clues(v_footballer.id)
      else '[]'::jsonb
    end)
  on conflict (game_id, day) do nothing;

  -- Another call may have made it first: everyone gets that one.
  select d.id into v_id from public.daily_puzzles d where d.game_id = p_game_id and d.day = p_day;
  return v_id;
end;
$$;

-- Internal: service_role only.
revoke all on function public.games_ensure_puzzle(text, date) from public, anon, authenticated;
grant execute on function public.games_ensure_puzzle(text, date) to service_role;
