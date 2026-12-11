-- Guess the player: clue 5 (Nationality) carries its flag code (phone test,
-- 11 December; decided by Anghelo). The app draws the real round flag
-- beside the nationality and names the country in the player's language.
-- Clue 4 (Flag colours) gets no code: it is a colours disc, and a code
-- there would give the answer away a clue early.
--
-- 1. games_guess_player_clues, re-created from
--    20261128205607_match_g1_games.sql (its latest definition; later
--    migrations only call it). Changed: the nationality clue adds
--    'code' = footballers.country_code (added by 20261130210000_match_games_v2.sql)
--    when there is one; with none there is no 'code' key at all.
-- 2. The puzzles already stored (daily_puzzles keeps each day's clues as they
--    were made): the clue whose kind is 'nationality', found by its kind and
--    never by its place, gets its footballer's code
--    (games_backfill_nationality_codes, run once here). Additive: nothing
--    else in a puzzle changes, and a footballer with no code changes nothing.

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
    jsonb_build_object('kind', 'nationality', 'value', (p_footballer).nationality_name)
      || case when (p_footballer).country_code is not null
           then jsonb_build_object('code', (p_footballer).country_code)
           else '{}'::jsonb end,
    jsonb_build_object('kind', 'initial', 'value', upper(left((p_footballer).name, 1))));
$$;

-- Internal: service_role only.
revoke all on function public.games_guess_player_clues(public.footballers) from public, anon, authenticated;
grant execute on function public.games_guess_player_clues(public.footballers) to service_role;

-- The stored puzzles: the nationality clue, by its kind, gets the code. A
-- function so the SQL tests can run it on a puzzle stored the old way;
-- internal, service_role only. Returns how many puzzles changed.
create or replace function public.games_backfill_nationality_codes()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  update public.daily_puzzles d
  set clues = (
    select jsonb_agg(
             case when c.value->>'kind' = 'nationality'
               then c.value || jsonb_build_object('code', f.country_code)
               else c.value end
             order by c.ord)
    from jsonb_array_elements(d.clues) with ordinality c(value, ord))
  from public.footballers f
  where d.game_id = 'guess_player'
    and f.id = d.footballer_id
    and f.country_code is not null
    and exists (
      select 1 from jsonb_array_elements(d.clues) x
      where x->>'kind' = 'nationality' and not (x ? 'code'));
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke all on function public.games_backfill_nationality_codes() from public, anon, authenticated;
grant execute on function public.games_backfill_nationality_codes() to service_role;

select public.games_backfill_nationality_codes();
