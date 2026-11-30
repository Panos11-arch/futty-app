-- Futty Games v2 (decided by Panos, 30 November 2026): modern players,
-- flags and club badges, and the Grid for two.
--
-- 1. Modern players. The daily games (Guess the player, Career path, Grid,
--    Quiz) only pick footballers whose career started in
--    app_rules.games_min_career_start (1970) or later: active_from at or
--    after it (an unknown start is left out). Applied where each game builds
--    its pool: games_ensure_puzzle, games_make_grid_board, games_make_quiz,
--    games_grid_valid's answers (so every board has modern answers) and the
--    solutions game_play_json shows (modern first). A guess is still checked
--    against every footballer (decided by Panos, 30 November: anyone who
--    really fits a square is right). The dream team search isn't filtered.
--
-- 2. Flags and badges.
--      footballers.country_code  The flag's code for lib/flags: ISO 3166-1
--                                alpha-2 (Wikidata P297), or GB-ENG, GB-SCT,
--                                GB-WLS, GB-NIR and the old countries' codes
--                                (FRG, DD, SU, YU, TCH), set by
--                                scripts/import-footballers.
--      footballers.display_name  The name the games show: "Ronaldo (Brazil)"
--                                when another footballer has the same name,
--                                else the name. Kept by
--                                footballers_refresh_display_names after
--                                every import.
--      clubs                     A club's short name (Wikidata P1813, else a
--                                short form of the name: "Real Madrid", never
--                                "Real Madrid Club de Fútbol") and up to two
--                                colours (P6364, else none). Loaded by
--                                import_clubs (service_role only). Read only
--                                by the game functions.
--    footballer_json adds displayName and countryCode. The Grid's rows and
--    columns (game_play_json, the Grid for two) add shortName and colours
--    for a club, code for a nation. Career path's clubs add clubId,
--    shortName and colours.
--    The Quiz's options and answers that name a club use its short name too,
--    else the full name (games_club_name).
--
-- 3. The Grid for two: "Play a friend" (one phone, passed) and "Play the
--    bot" (Beginner, Medium, Advanced). A new random board each game, every
--    square with at least 3 right answers among the modern footballers.
--    A footballer is used once per game. The server makes the board and
--    checks every answer (grid_duo_answer); the bot's answers come from its
--    right answers (grid_duo_bot_answer). Turns, the 20-second timer, wins
--    and draws are the app's (lib/games-duo.ts): one phone, nothing to win.
--    These games never touch game_plays: no leaderboard, streak or lives.
--    grid_duo_next_boards lets the e2e seed queue one known board for a
--    login (service_role only; never written in production).
--
-- Re-created from their latest definitions (the PR has each diff):
--   import_footballers, footballer_json  20261128191628_match_s21_dream_teams.sql
--   games_grid_valid, games_make_grid (now games_make_grid_board), games_make_quiz,
--   games_ensure_puzzle                  20261129004920_match_g3_grid_and_quiz.sql
--   game_play_json                       20261129014856_match_g4b_reward_video.sql

-- ---- Rules -----------------------------------------------------------------------

alter table public.app_rules
  add column games_min_career_start integer not null default 1970
    check (games_min_career_start between 1850 and 2100);

-- ---- Footballers -----------------------------------------------------------------

alter table public.footballers
  add column country_code text,
  add column display_name text,
  add constraint footballers_country_code check (country_code is null or country_code ~ '^[A-Z]{2,4}(-[A-Z]{3})?$'),
  add constraint footballers_display_name check (display_name is null or length(trim(display_name)) between 1 and 260);

-- "Ronaldo (Brazil)" when another footballer has the same name (accents and
-- case ignored), else the name. Returns how many rows changed.
create function public.footballers_refresh_display_names()
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  with k as (
    select f.id,
      case when count(*) over (partition by public.footballer_search_key(f.name)) > 1 and f.nationality_name is not null
        then f.name || ' (' || f.nationality_name || ')'
        else f.name end as shown
    from public.footballers f
  )
  update public.footballers f
  set display_name = k.shown
  from k
  where k.id = f.id and f.display_name is distinct from k.shown;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- ---- Clubs -----------------------------------------------------------------------

create table public.clubs (
  id text primary key,
  short_name text not null,
  colours text[] not null default '{}',
  updated_at timestamptz not null default now(),
  constraint clubs_wikidata_id check (id ~ '^Q[1-9][0-9]*$'),
  constraint clubs_short_name check (length(trim(short_name)) between 1 and 60),
  constraint clubs_colours check (array_to_string(colours, ',') ~ '^(#[0-9A-F]{6}(,#[0-9A-F]{6})?)?$')
);

-- No policy: only the game functions read it.
alter table public.clubs enable row level security;
revoke all on public.clubs from anon, authenticated;

-- The import: upserts {clubId, shortName, colours} by Wikidata id. Never
-- deletes. Returns how many rows it wrote.
create function public.import_clubs(p_rows jsonb)
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_row jsonb;
  v_count integer := 0;
begin
  if jsonb_typeof(p_rows) <> 'array' then
    raise exception 'invalid_rows';
  end if;
  for v_row in select value from jsonb_array_elements(p_rows) loop
    insert into public.clubs as c (id, short_name, colours, updated_at)
    values (
      v_row->>'clubId',
      trim(v_row->>'shortName'),
      coalesce(array(select upper(x) from jsonb_array_elements_text(coalesce(v_row->'colours', '[]'::jsonb)) x), '{}'),
      now())
    on conflict (id) do update set
      short_name = excluded.short_name,
      colours = excluded.colours,
      updated_at = now();
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

-- A Grid row or column as the app shows it. A club: its short name and
-- colours (the name it has on the board when the import hasn't one). A
-- nation: its flag's code. A position: as it is.
create function public.games_grid_category_json(p_category jsonb)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case p_category->>'kind'
    when 'club' then p_category || jsonb_build_object(
      'shortName', coalesce((select c.short_name from public.clubs c where c.id = p_category->>'id'), p_category->>'name'),
      'colours', coalesce((select to_jsonb(c.colours) from public.clubs c where c.id = p_category->>'id'), '[]'::jsonb))
    when 'nation' then p_category || jsonb_build_object(
      'code', (select f.country_code from public.footballers f
               where f.nationality_id = p_category->>'id' and f.country_code is not null
               group by f.country_code order by count(*) desc, f.country_code limit 1))
    else p_category
  end;
$$;

create function public.games_grid_categories_json(p_categories jsonb)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(public.games_grid_category_json(c.value) order by c.ord), '[]'::jsonb)
  from jsonb_array_elements(coalesce(p_categories, '[]'::jsonb)) with ordinality c(value, ord);
$$;

-- A clue as the app shows it. Career path's club: its id, short name and
-- colours (the answer's club of that name).
create function public.games_clue_json(p_game_id text, p_footballer_id text, p_clue jsonb)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when p_game_id = 'career_path' and p_clue->>'kind' = 'club' then
      p_clue || jsonb_build_object('value', (p_clue->'value') || coalesce((
        select jsonb_build_object('clubId', fc.club_id, 'shortName', coalesce(c.short_name, fc.club_name),
                                  'colours', coalesce(to_jsonb(c.colours), '[]'::jsonb))
        from public.footballer_clubs fc
        left join public.clubs c on c.id = fc.club_id
        where fc.footballer_id = p_footballer_id and fc.club_name = p_clue->'value'->>'name'
        order by fc.ord
        limit 1), '{}'::jsonb))
    else p_clue
  end;
$$;

-- A club as the games name it: its short name (clubs), else the name it
-- has (decided by Panos, 30 November: the Quiz as the Grid).
create function public.games_club_name(p_club_id text, p_name text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select c.short_name from public.clubs c where c.id = p_club_id), p_name);
$$;

-- The fewest right answers any square of a board has, among the footballers
-- whose career started in the setting's year or later.
create function public.games_grid_min_answers(p_board jsonb)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(min(n.answers), 0)::integer
  from generate_series(0, 8) s(sq)
  cross join lateral (
    select count(distinct f.id) as answers
    from public.footballer_clubs fc
    join public.footballers f on f.id = fc.footballer_id
    where fc.club_id = p_board->'rows'->(s.sq / 3)->>'id'
      and f.active_from >= (public.app_rules_now()).games_min_career_start
      and public.games_grid_fits(f, p_board->'cols'->(s.sq % 3))) n;
$$;

-- ---- Re-created: the import and the app's footballer -------------------------------

-- Re-created from 20261128191628_match_s21_dream_teams.sql. Changed: stores
-- countryCode, then refreshes the display names.
create or replace function public.import_footballers(p_rows jsonb)
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_row jsonb;
  v_aliases text[];
  v_count integer := 0;
begin
  if jsonb_typeof(p_rows) <> 'array' then
    raise exception 'invalid_rows';
  end if;

  for v_row in select value from jsonb_array_elements(p_rows) loop
    v_aliases := coalesce(array(select jsonb_array_elements_text(coalesce(v_row->'aliases', '[]'::jsonb))), '{}');
    insert into public.footballers as f (
      id, name, aliases, nationality_id, nationality_name, position, birth_year,
      active_from, active_to, fame, shirt_colours, country_code, search_text, updated_at)
    values (
      v_row->>'id',
      trim(v_row->>'name'),
      v_aliases,
      v_row->>'nationalityId',
      v_row->>'nationalityName',
      v_row->>'position',
      (v_row->>'birthYear')::smallint,
      (v_row->>'activeFrom')::smallint,
      (v_row->>'activeTo')::smallint,
      coalesce((v_row->>'fame')::integer, 0),
      coalesce(array(select jsonb_array_elements_text(coalesce(v_row->'shirtColours', '[]'::jsonb))), '{}'),
      -- New: the flag's code (lib/flags).
      nullif(upper(trim(v_row->>'countryCode')), ''),
      public.footballer_search_key(concat_ws(' ', v_row->>'name', array_to_string(v_aliases, ' '))),
      now())
    on conflict (id) do update set
      name = excluded.name,
      aliases = excluded.aliases,
      nationality_id = excluded.nationality_id,
      nationality_name = excluded.nationality_name,
      position = excluded.position,
      birth_year = excluded.birth_year,
      active_from = excluded.active_from,
      active_to = excluded.active_to,
      fame = excluded.fame,
      shirt_colours = excluded.shirt_colours,
      country_code = excluded.country_code,
      search_text = excluded.search_text,
      updated_at = now();
    v_count := v_count + 1;
  end loop;

  -- New: "Ronaldo (Brazil)" when two share a name.
  perform public.footballers_refresh_display_names();
  return v_count;
end;
$$;

-- Re-created from 20261128191628_match_s21_dream_teams.sql. Changed: adds
-- displayName and countryCode.
create or replace function public.footballer_json(p_footballer public.footballers)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_build_object(
    'id', (p_footballer).id,
    'name', (p_footballer).name,
    -- New: the name the games show, and the flag's code.
    'displayName', coalesce((p_footballer).display_name, (p_footballer).name),
    'countryCode', (p_footballer).country_code,
    'nationality', (p_footballer).nationality_name,
    'position', (p_footballer).position,
    'birthYear', (p_footballer).birth_year,
    'activeFrom', (p_footballer).active_from,
    'activeTo', (p_footballer).active_to,
    'shirtColours', to_jsonb((p_footballer).shirt_colours));
$$;

-- ---- Re-created: modern pools -------------------------------------------------------

-- Re-created from 20261129004920_match_g3_grid_and_quiz.sql. Changed: a
-- square's answers are footballers whose career started in the setting's
-- year or later.
create or replace function public.games_grid_valid(p_board jsonb)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_rows jsonb := p_board->'rows';
  v_cols jsonb := p_board->'cols';
  -- New: answers among footballers whose career started in the setting's year or later.
  v_min integer := (public.app_rules_now()).games_min_career_start;
begin
  if jsonb_typeof(v_rows) is distinct from 'array' or jsonb_typeof(v_cols) is distinct from 'array' then
    return false;
  end if;
  if jsonb_array_length(v_rows) <> 3 or jsonb_array_length(v_cols) <> 3 then
    return false;
  end if;
  if exists (
      select 1 from jsonb_array_elements(v_rows) r
      where r->>'kind' is distinct from 'club' or coalesce(r->>'id', '') = '' or coalesce(trim(r->>'name'), '') = '')
    or exists (
      select 1 from jsonb_array_elements(v_cols) c
      where coalesce(c->>'kind', '') not in ('nation', 'position')
        or coalesce(c->>'id', '') = '' or coalesce(trim(c->>'name'), '') = '') then
    return false;
  end if;
  if (select count(*) from jsonb_array_elements(v_cols) c where c->>'kind' = 'position') > 1
    or (select count(distinct r->>'id') from jsonb_array_elements(v_rows) r) <> 3
    or (select count(distinct (c->>'kind', c->>'id')) from jsonb_array_elements(v_cols) c) <> 3 then
    return false;
  end if;

  return (
    with cand as (
      select s.sq, a.id
      from generate_series(0, 8) s(sq)
      cross join lateral (
        select f.id
        from public.footballer_clubs fc
        join public.footballers f on f.id = fc.footballer_id
        where fc.club_id = v_rows->(s.sq / 3)->>'id'
          and f.active_from >= v_min
          and public.games_grid_fits(f, v_cols->(s.sq % 3))
        group by f.id, f.fame
        order by f.fame desc, f.id
        limit 9) a
    )
    select (select count(distinct c.sq) from cand c) = 9
      and not exists (
        select 1 from generate_series(1, 511) m
        where (select count(distinct c.id) from cand c where (m >> c.sq) & 1 = 1)
          < length(replace(m::bit(9)::text, '0', ''))));
end;
$$;

-- Re-created from games_make_grid (20261129004920_match_g3_grid_and_quiz.sql)
-- as games_make_grid_board. Changed: the pool is the modern footballers, and
-- a board needs at least p_min_answers right answers in every square (1 for
-- the daily Grid, 3 for the Grid for two).
create or replace function public.games_make_grid_board(p_min_answers integer)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_rules public.app_rules := public.app_rules_now();
  v_pool text[];
  v_top jsonb;
  v_rows jsonb;
  v_cols jsonb;
  v_club_ids text[];
  v_position boolean;
  v_board jsonb;
begin
  select array_agg(p.id) into v_pool
  from (select f.id from public.footballers f
        where f.active_from >= v_rules.games_min_career_start
        order by f.fame desc, f.id limit v_rules.games_grid_pool_size) p;
  if v_pool is null then
    return null;
  end if;

  select jsonb_agg(jsonb_build_object('kind', 'club', 'id', t.club_id, 'name', t.name)) into v_top
  from (
    select c.club_id, mode() within group (order by c.club_name) as name
    from public.footballer_clubs c
    where c.footballer_id = any (v_pool)
    group by c.club_id
    order by count(distinct c.footballer_id) desc, c.club_id
    limit 40
  ) t;
  if v_top is null or jsonb_array_length(v_top) < 3 then
    return null;
  end if;

  for i in 1..60 loop
    select jsonb_agg(t.value) into v_rows
    from (select value from jsonb_array_elements(v_top) order by random() limit 3) t;
    if (select count(distinct r->>'name') from jsonb_array_elements(v_rows) r) < 3 then
      continue;
    end if;
    v_club_ids := array(select r->>'id' from jsonb_array_elements(v_rows) r);
    v_position := random() < 1.0 / 3;

    select coalesce(jsonb_agg(jsonb_build_object('kind', 'nation', 'id', n.nid, 'name', n.name)), '[]'::jsonb) into v_cols
    from (
      select f.nationality_id as nid, mode() within group (order by f.nationality_name) as name
      from public.footballers f
      join public.footballer_clubs c on c.footballer_id = f.id
      where f.id = any (v_pool)
        and f.nationality_id is not null
        and f.nationality_name is not null
        and c.club_id = any (v_club_ids)
      group by f.nationality_id
      having count(distinct c.club_id) = 3
      order by random()
      limit case when v_position then 2 else 3 end
    ) n;

    if v_position then
      v_cols := v_cols || coalesce((
        select jsonb_build_array(jsonb_build_object('kind', 'position', 'id', p.position, 'name',
          case p.position when 'GK' then 'Goalkeeper' when 'DEF' then 'Defender'
            when 'MID' then 'Midfielder' else 'Forward' end))
        from (
          select f.position
          from public.footballers f
          join public.footballer_clubs c on c.footballer_id = f.id
          where f.id = any (v_pool) and c.club_id = any (v_club_ids)
          group by f.position
          having count(distinct c.club_id) = 3
          order by random()
          limit 1
        ) p), '[]'::jsonb);
    end if;

    v_board := jsonb_build_object('rows', v_rows, 'cols', v_cols);
    if public.games_grid_valid(v_board)
       and (p_min_answers <= 1 or public.games_grid_min_answers(v_board) >= p_min_answers) then
      return v_board;
    end if;
  end loop;
  return null;
end;
$$;

-- The daily Grid's board, as before.
create or replace function public.games_make_grid()
returns jsonb
language sql
volatile
security definer
set search_path = ''
as $$ select public.games_make_grid_board(1); $$;

-- Re-created from 20261129004920_match_g3_grid_and_quiz.sql. Changed: the
-- pool is the modern footballers, footballers are shown by their display
-- name ("Ronaldo (Brazil)"), and clubs in options and answers by their short
-- name, else the full name (games_club_name).
create or replace function public.games_make_quiz()
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_rules public.app_rules := public.app_rules_now();
  v_kinds text[] := array['nationality', 'position', 'born', 'club', 'first_club', 'nation_player', 'club_player'];
  v_positions text[] := array['GK', 'DEF', 'MID', 'FWD'];
  v_pool text[];
  v_used text[] := '{}';
  v_questions jsonb := '[]';
  v_kind text;
  v_f public.footballers;
  v_club public.footballer_clubs;
  v_subject text;
  v_correct text;
  v_wrong text[];
  v_options text[];
  v_q jsonb;
  v_attempt integer := 0;
begin
  select array_agg(p.id) into v_pool
  from (select f.id from public.footballers f
        where f.active_from >= v_rules.games_min_career_start
        order by f.fame desc, f.id limit v_rules.games_pool_size) p;
  if v_pool is null then
    return null;
  end if;

  while jsonb_array_length(v_questions) < v_rules.games_quiz_questions and v_attempt < 400 loop
    v_attempt := v_attempt + 1;
    v_kind := v_kinds[1 + floor(random() * cardinality(v_kinds))::integer];
    v_q := null;
    v_wrong := null;
    v_correct := null;
    v_subject := null;

    select f.* into v_f
    from public.footballers f
    where f.id = any (v_pool) and f.id <> all (v_used)
    order by random()
    limit 1;
    exit when v_f.id is null;

    select c.* into v_club
    from public.footballer_clubs c
    where c.footballer_id = v_f.id
    order by random()
    limit 1;

    case v_kind
      -- "<player>: nationality?" The other options: nationalities of other famous footballers.
      when 'nationality' then
        continue when v_f.nationality_name is null;
        v_subject := coalesce(v_f.display_name, v_f.name);
        v_correct := v_f.nationality_name;
        v_wrong := array(
          select d.n from (
            select distinct f.nationality_name as n from public.footballers f
            where f.id = any (v_pool) and f.nationality_name is not null and f.nationality_name <> v_correct) d
          order by random() limit 3);

      -- "<player>: position?" The options are the four positions, in order.
      when 'position' then
        v_q := jsonb_build_object(
          'kind', 'position',
          'subject', jsonb_build_object('name', coalesce(v_f.display_name, v_f.name)),
          'options', to_jsonb(v_positions),
          'answer', array_position(v_positions, v_f.position) - 1);

      -- "<player>: born?" Four years in order, three of them not the one.
      when 'born' then
        continue when v_f.birth_year is null;
        v_options := array(
          select y::text from (
            select v_f.birth_year::integer as y
            union all
            (select v_f.birth_year + d from unnest(array[-4, -3, -2, -1, 1, 2, 3, 4]) d order by random() limit 3)) t
          order by y);
        v_q := jsonb_build_object(
          'kind', 'born',
          'subject', jsonb_build_object('name', coalesce(v_f.display_name, v_f.name)),
          'options', to_jsonb(v_options),
          'answer', array_position(v_options, v_f.birth_year::text) - 1);

      -- "<player>: played for?" One of their clubs; three famous clubs they never played for.
      when 'club' then
        continue when v_club.club_id is null;
        v_subject := coalesce(v_f.display_name, v_f.name);
        v_correct := public.games_club_name(v_club.club_id, v_club.club_name);
        v_wrong := array(
          select d.n from (
            select distinct public.games_club_name(c.club_id, c.club_name) as n from public.footballer_clubs c
            where c.footballer_id = any (v_pool)
              and public.games_club_name(c.club_id, c.club_name) <> v_correct
              and not exists (
                select 1 from public.footballer_clubs m
                where m.footballer_id = v_f.id and (m.club_id = c.club_id or m.club_name = c.club_name))) d
          order by random() limit 3);

      -- "<player>: first club?" Their first; others from their career first, then famous clubs.
      when 'first_club' then
        continue when (select count(*) from public.footballer_clubs c where c.footballer_id = v_f.id) < 2;
        select c.* into v_club from public.footballer_clubs c where c.footballer_id = v_f.id order by c.ord limit 1;
        v_subject := coalesce(v_f.display_name, v_f.name);
        v_correct := public.games_club_name(v_club.club_id, v_club.club_name);
        v_wrong := array(
          select d.n from (
            select public.games_club_name(c.club_id, c.club_name) as n, bool_or(c.footballer_id = v_f.id) as mine
            from public.footballer_clubs c
            where (c.footballer_id = any (v_pool) or c.footballer_id = v_f.id)
              and c.club_id <> v_club.club_id
              and c.club_name <> v_club.club_name
              and public.games_club_name(c.club_id, c.club_name) <> v_correct
            group by 1) d
          order by d.mine desc, random() limit 3);

      -- "Who is from <nation>?" Three famous footballers of other nations.
      when 'nation_player' then
        continue when v_f.nationality_name is null;
        v_subject := v_f.nationality_name;
        v_correct := coalesce(v_f.display_name, v_f.name);
        v_wrong := array(
          select d.n from (
            select distinct coalesce(f.display_name, f.name) as n from public.footballers f
            where f.id = any (v_pool)
              and f.nationality_name is not null
              and f.nationality_name <> v_f.nationality_name
              and f.name <> v_f.name) d
          order by random() limit 3);

      -- "Who played for <club>?" Three famous footballers who never did.
      when 'club_player' then
        continue when v_club.club_id is null;
        v_subject := v_club.club_name;
        v_correct := coalesce(v_f.display_name, v_f.name);
        v_wrong := array(
          select d.n from (
            select distinct coalesce(f.display_name, f.name) as n from public.footballers f
            where f.id = any (v_pool)
              and f.name <> v_f.name
              and not exists (
                select 1 from public.footballer_clubs m
                where m.footballer_id = f.id and (m.club_id = v_club.club_id or m.club_name = v_club.club_name))) d
          order by random() limit 3);
    end case;

    if v_q is null then
      continue when v_correct is null or cardinality(v_wrong) < 3;
      v_options := array(select o from unnest(v_wrong || v_correct) o order by random());
      v_q := jsonb_build_object(
        'kind', v_kind,
        'subject', jsonb_build_object('name', v_subject),
        'options', to_jsonb(v_options),
        'answer', array_position(v_options, v_correct) - 1);
    end if;

    continue when (v_q->>'answer') is null;
    v_used := v_used || v_f.id;
    v_questions := v_questions || jsonb_build_array(v_q);
  end loop;

  if jsonb_array_length(v_questions) < v_rules.games_quiz_questions then
    return null;
  end if;
  return jsonb_build_object('questions', v_questions);
end;
$$;

-- Re-created from 20261129004920_match_g3_grid_and_quiz.sql. Changed: the
-- pool is the modern footballers.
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

-- Re-created from 20261129014856_match_g4b_reward_video.sql. Changed: the
-- Grid's rows and columns carry short names, colours and flag codes; its
-- solutions are modern footballers first; Career path's clubs carry their
-- id, short name and colours.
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
      'rows', public.games_grid_categories_json(v_puzzle.board->'rows'),
      'cols', public.games_grid_categories_json(v_puzzle.board->'cols'),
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
            order by coalesce(f.active_from >= (public.app_rules_now()).games_min_career_start, false) desc, f.fame desc, f.id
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
      select jsonb_agg(public.games_clue_json((p_play).game_id, v_puzzle.footballer_id, c.value) order by c.ord)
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

-- Display names for the footballers already loaded.
select public.footballers_refresh_display_names();

-- ---- The Grid for two --------------------------------------------------------------

create table public.grid_duo_games (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles (id) on delete cascade,
  mode text not null,
  level text,
  board jsonb not null,
  -- The footballer and the mark ('x' or 'o') in each square, 0..8.
  cells text[] not null default array_fill(null::text, array[9]),
  marks text[] not null default array_fill(null::text, array[9]),
  created_at timestamptz not null default now(),
  constraint grid_duo_games_mode check (mode in ('friend', 'bot')),
  constraint grid_duo_games_level check (
    (mode = 'bot') = (level is not null) and (level is null or level in ('beginner', 'medium', 'advanced'))),
  constraint grid_duo_games_cells check (cardinality(cells) = 9 and cardinality(marks) = 9),
  constraint grid_duo_games_marks check (array_to_string(marks, '') ~ '^[xo]*$')
);

create index grid_duo_games_profile on public.grid_duo_games (profile_id, created_at desc);

-- No policy: only the functions below read and write it.
alter table public.grid_duo_games enable row level security;
revoke all on public.grid_duo_games from anon, authenticated;

-- The e2e seed's next board for a login (.maestro/flows/grid-duo.yaml).
create table public.grid_duo_next_boards (
  profile_id uuid primary key references public.profiles (id) on delete cascade,
  board jsonb not null,
  created_at timestamptz not null default now()
);

alter table public.grid_duo_next_boards enable row level security;
revoke all on public.grid_duo_next_boards from anon, authenticated;

-- A game as the app sees it: the board (rows and columns with their short
-- names, colours and flags) and each square's footballer and mark.
create function public.grid_duo_json(p_game public.grid_duo_games)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'gameId', (p_game).id,
    'mode', (p_game).mode,
    'level', (p_game).level,
    'rows', public.games_grid_categories_json((p_game).board->'rows'),
    'cols', public.games_grid_categories_json((p_game).board->'cols'),
    'cells', (
      select jsonb_agg((select public.footballer_json(f) from public.footballers f where f.id = c.id) order by c.ord)
      from unnest((p_game).cells) with ordinality c(id, ord)),
    'marks', (select jsonb_agg(m.mark order by m.ord) from unnest((p_game).marks) with ordinality m(mark, ord)));
$$;

-- The caller's game, locked for an update.
create function public.grid_duo_open(p_profile_id uuid, p_game_id uuid)
returns public.grid_duo_games
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_game public.grid_duo_games;
begin
  select g.* into v_game from public.grid_duo_games g
  where g.id = p_game_id and g.profile_id = p_profile_id
  for update;
  if v_game.id is null then
    raise exception 'game_not_found';
  end if;
  return v_game;
end;
$$;

create function public.grid_duo_check_move(p_game public.grid_duo_games, p_square integer, p_mark text)
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  if p_square is null or p_square not between 0 and 8 then
    raise exception 'invalid_square';
  end if;
  if p_mark is null or p_mark not in ('x', 'o') then
    raise exception 'invalid_mark';
  end if;
  if (p_game).cells[p_square + 1] is not null then
    raise exception 'square_filled';
  end if;
end;
$$;

-- A new game: a random board with at least 3 right answers in every square
-- (the e2e seed's queued board instead, when there is one).
create function public.grid_duo_start_for(p_profile_id uuid, p_mode text, p_level text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_board jsonb;
  v_game public.grid_duo_games;
begin
  if p_mode is null or p_mode not in ('friend', 'bot')
     or (p_mode = 'bot') <> (p_level is not null)
     or (p_level is not null and p_level not in ('beginner', 'medium', 'advanced')) then
    raise exception 'invalid_mode';
  end if;
  delete from public.grid_duo_next_boards n where n.profile_id = p_profile_id returning n.board into v_board;
  if v_board is null then
    v_board := public.games_make_grid_board(3);
  end if;
  if v_board is null then
    raise exception 'no_puzzle';
  end if;
  insert into public.grid_duo_games (profile_id, mode, level, board)
  values (p_profile_id, p_mode, p_level, v_board)
  returning * into v_game;
  return public.grid_duo_json(v_game);
end;
$$;

-- A player's answer for a square: right when the footballer fits its row
-- and column (any footballer, not only the modern ones) and hasn't been used
-- in this game. Right: the square takes the footballer and the mark. Wrong
-- or already used: nothing changes (the app passes the turn).
create function public.grid_duo_answer_for(p_profile_id uuid, p_game_id uuid, p_square integer, p_footballer_id text, p_mark text)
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
begin
  perform public.grid_duo_check_move(v_game, p_square, p_mark);
  select f.* into v_footballer from public.footballers f where f.id = p_footballer_id;
  if v_footballer.id is null then
    raise exception 'unknown_footballer';
  end if;

  if array_position(v_game.cells, p_footballer_id) is not null then
    v_reason := 'used';
  elsif not (public.games_grid_fits(v_footballer, v_game.board->'rows'->(p_square / 3))
             and public.games_grid_fits(v_footballer, v_game.board->'cols'->(p_square % 3))) then
    v_reason := 'wrong';
  else
    update public.grid_duo_games g
    set cells[p_square + 1] = p_footballer_id, marks[p_square + 1] = p_mark
    where g.id = v_game.id
    returning g.* into v_game;
  end if;

  return jsonb_build_object(
    'right', v_reason is null,
    'reason', v_reason,
    'footballer', public.footballer_json(v_footballer),
    'game', public.grid_duo_json(v_game));
end;
$$;

-- The bot's right answer for a square: one of the most famous modern
-- footballers who fit it and aren't used yet, at random. The app decides
-- (by level) whether the bot gets it right; a miss never calls this.
create function public.grid_duo_bot_answer_for(p_profile_id uuid, p_game_id uuid, p_square integer, p_mark text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_game public.grid_duo_games := public.grid_duo_open(p_profile_id, p_game_id);
  v_min integer := (public.app_rules_now()).games_min_career_start;
  v_footballer public.footballers;
begin
  if v_game.mode <> 'bot' then
    raise exception 'not_bot_game';
  end if;
  perform public.grid_duo_check_move(v_game, p_square, p_mark);

  select a.* into v_footballer
  from (
    select f.*
    from public.footballer_clubs fc
    join public.footballers f on f.id = fc.footballer_id
    where fc.club_id = v_game.board->'rows'->(p_square / 3)->>'id'
      and public.games_grid_fits(f, v_game.board->'cols'->(p_square % 3))
      and f.active_from >= v_min
      and array_position(v_game.cells, f.id) is null
    group by f.id
    order by f.fame desc, f.id
    limit 10
  ) a
  order by random()
  limit 1;
  if v_footballer.id is null then
    raise exception 'no_answer';
  end if;

  update public.grid_duo_games g
  set cells[p_square + 1] = v_footballer.id, marks[p_square + 1] = p_mark
  where g.id = v_game.id
  returning g.* into v_game;
  return jsonb_build_object('footballer', public.footballer_json(v_footballer), 'game', public.grid_duo_json(v_game));
end;
$$;

-- What the app calls: always the caller.
create function public.grid_duo_start(p_mode text, p_level text default null)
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
  return public.grid_duo_start_for(v_me, p_mode, p_level);
end;
$$;

create function public.grid_duo_answer(p_game_id uuid, p_square integer, p_footballer_id text, p_mark text)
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
  return public.grid_duo_answer_for(v_me, p_game_id, p_square, p_footballer_id, p_mark);
end;
$$;

create function public.grid_duo_bot_answer(p_game_id uuid, p_square integer, p_mark text)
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
  return public.grid_duo_bot_answer_for(v_me, p_game_id, p_square, p_mark);
end;
$$;

-- ---- Grants ------------------------------------------------------------------------
-- Re-created functions keep their grants (create or replace). New ones:

-- Internal: service_role only.
revoke all on function public.footballers_refresh_display_names() from public, anon, authenticated;
grant execute on function public.footballers_refresh_display_names() to service_role;
revoke all on function public.import_clubs(jsonb) from public, anon, authenticated;
grant execute on function public.import_clubs(jsonb) to service_role;
revoke all on function public.games_grid_category_json(jsonb) from public, anon, authenticated;
grant execute on function public.games_grid_category_json(jsonb) to service_role;
revoke all on function public.games_grid_categories_json(jsonb) from public, anon, authenticated;
grant execute on function public.games_grid_categories_json(jsonb) to service_role;
revoke all on function public.games_clue_json(text, text, jsonb) from public, anon, authenticated;
grant execute on function public.games_clue_json(text, text, jsonb) to service_role;
revoke all on function public.games_club_name(text, text) from public, anon, authenticated;
grant execute on function public.games_club_name(text, text) to service_role;
revoke all on function public.games_grid_min_answers(jsonb) from public, anon, authenticated;
grant execute on function public.games_grid_min_answers(jsonb) to service_role;
revoke all on function public.games_make_grid_board(integer) from public, anon, authenticated;
grant execute on function public.games_make_grid_board(integer) to service_role;
revoke all on function public.grid_duo_json(public.grid_duo_games) from public, anon, authenticated;
grant execute on function public.grid_duo_json(public.grid_duo_games) to service_role;
revoke all on function public.grid_duo_open(uuid, uuid) from public, anon, authenticated;
grant execute on function public.grid_duo_open(uuid, uuid) to service_role;
revoke all on function public.grid_duo_check_move(public.grid_duo_games, integer, text) from public, anon, authenticated;
grant execute on function public.grid_duo_check_move(public.grid_duo_games, integer, text) to service_role;
revoke all on function public.grid_duo_start_for(uuid, text, text) from public, anon, authenticated;
grant execute on function public.grid_duo_start_for(uuid, text, text) to service_role;
revoke all on function public.grid_duo_answer_for(uuid, uuid, integer, text, text) from public, anon, authenticated;
grant execute on function public.grid_duo_answer_for(uuid, uuid, integer, text, text) to service_role;
revoke all on function public.grid_duo_bot_answer_for(uuid, uuid, integer, text) from public, anon, authenticated;
grant execute on function public.grid_duo_bot_answer_for(uuid, uuid, integer, text) to service_role;

-- Signed-in players.
revoke all on function public.grid_duo_start(text, text) from public, anon;
grant execute on function public.grid_duo_start(text, text) to authenticated, service_role;
revoke all on function public.grid_duo_answer(uuid, integer, text, text) from public, anon;
grant execute on function public.grid_duo_answer(uuid, integer, text, text) to authenticated, service_role;
revoke all on function public.grid_duo_bot_answer(uuid, integer, text) from public, anon;
grant execute on function public.grid_duo_bot_answer(uuid, integer, text) to authenticated, service_role;
