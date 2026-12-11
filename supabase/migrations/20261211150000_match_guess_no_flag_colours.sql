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
--
-- Unchanged: the score (1000 - 150 per extra clue - 100 per wrong guess,
-- at least 100) does not depend on how many clues there are; and the pool
-- in games_ensure_puzzle still asks for shirt_colours (not part of this
-- change).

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
