-- G2: Career path, the second Futty Game (decided by Dimitris, 28 November
-- 2026). See a footballer's clubs in order and guess who it is.
--
--   footballer_clubs  Each footballer's senior first teams in career order,
--                     from Wikidata (CC0) via scripts/import-footballers:
--                     member of sports team (P54) with its years; national,
--                     youth national, reserve, B/C, youth and academy sides
--                     left out; loans kept; back-to-back spells at the same
--                     club merged. Hidden from the app
--                     (it would give answers away): only the game functions
--                     below read it.
--
-- The clubs are the clues, shown one at a time from the first. Next club
-- shows one more; a wrong guess costs a life and shows the next club (G1's
-- engine, unchanged: game_next_clue_for, game_guess_for). A footballer is a
-- Career path answer only with at least 3 clubs. Lives, streak and the
-- 7-day no-repeat rule are G1's; no points until G5. Guess the player is
-- unchanged (G1's six clues).

-- ---- Clubs -------------------------------------------------------------------------

create table public.footballer_clubs (
  footballer_id text not null references public.footballers (id) on delete cascade,
  ord smallint not null,
  club_id text not null,
  club_name text not null,
  from_year smallint,
  to_year smallint,
  primary key (footballer_id, ord),
  constraint footballer_clubs_ord check (ord >= 1),
  constraint footballer_clubs_club_id check (club_id ~ '^Q[1-9][0-9]*$'),
  constraint footballer_clubs_name check (length(trim(club_name)) between 1 and 200),
  constraint footballer_clubs_years check (
    (from_year is null or from_year between 1850 and 2100)
    and (to_year is null or to_year between 1850 and 2100)
    and (from_year is null or to_year is null or to_year >= from_year))
);

-- No policy: never readable by the app.
alter table public.footballer_clubs enable row level security;
revoke all on public.footballer_clubs from anon, authenticated;

-- The import: for each {footballerId, clubs: [{clubId, name, from, to}]}
-- replaces that footballer's clubs with the list, in its order (an empty
-- list clears them). Never deletes a footballer. Returns how many clubs it
-- wrote.
create or replace function public.import_footballer_clubs(p_rows jsonb)
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_row jsonb;
  v_count integer := 0;
  v_written integer;
begin
  if jsonb_typeof(p_rows) <> 'array' then
    raise exception 'invalid_rows';
  end if;

  for v_row in select value from jsonb_array_elements(p_rows) loop
    if jsonb_typeof(coalesce(v_row->'clubs', 'null'::jsonb)) <> 'array' then
      raise exception 'invalid_rows';
    end if;
    if not exists (select 1 from public.footballers f where f.id = v_row->>'footballerId') then
      raise exception 'unknown_footballer';
    end if;
    delete from public.footballer_clubs c where c.footballer_id = v_row->>'footballerId';
    insert into public.footballer_clubs (footballer_id, ord, club_id, club_name, from_year, to_year)
    select v_row->>'footballerId', c.ord, c.value->>'clubId', trim(c.value->>'name'),
      (c.value->>'from')::smallint, (c.value->>'to')::smallint
    from jsonb_array_elements(v_row->'clubs') with ordinality c(value, ord);
    get diagnostics v_written = row_count;
    v_count := v_count + v_written;
  end loop;
  return v_count;
end;
$$;

-- ---- The game ------------------------------------------------------------------------

insert into public.games (id, title, subtitle, sort_order)
values ('career_path', 'Career path', 'Clubs in order', 2);

-- Careers can have more than six clubs (G1 capped clues_shown at six).
alter table public.game_plays drop constraint game_plays_clues;
alter table public.game_plays add constraint game_plays_clues check (clues_shown >= 1);

-- Career path's clues: one per club, in career order, with its years.
create or replace function public.games_career_path_clues(p_footballer_id text)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'kind', 'club',
      'value', jsonb_build_object('name', c.club_name, 'from', c.from_year, 'to', c.to_year))
    order by c.ord), '[]'::jsonb)
  from public.footballer_clubs c
  where c.footballer_id = p_footballer_id;
$$;

-- Re-created from G1 (20261128205607_match_g1_games.sql). Changed: the pool
-- and the clues now depend on the game. Guess the player's are as before;
-- Career path's pool is footballers with at least 3 clubs, its clues their
-- clubs.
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
    where case p_game_id
      when 'career_path' then
        (select count(*) from public.footballer_clubs c where c.footballer_id = f.id) >= 3
      else
        f.nationality_name is not null
        and f.birth_year is not null
        and f.active_from is not null
        and cardinality(f.shirt_colours) > 0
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

-- ---- Grants ------------------------------------------------------------------------

revoke all on function public.import_footballer_clubs(jsonb) from public, anon, authenticated;
grant execute on function public.import_footballer_clubs(jsonb) to service_role;
revoke all on function public.games_career_path_clues(text) from public, anon, authenticated;
grant execute on function public.games_career_path_clues(text) to service_role;
revoke all on function public.games_ensure_puzzle(text, date) from public, anon, authenticated;
grant execute on function public.games_ensure_puzzle(text, date) to service_role;
