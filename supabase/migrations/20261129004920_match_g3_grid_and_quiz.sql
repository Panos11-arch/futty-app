-- G3: two more Futty Games, Grid and Quiz (decided by Dimitris, 29 November
-- 2026). Built only from the footballers data (S21) and their clubs (G2).
--
-- Grid: a 3×3 board. Rows are 3 clubs (any senior club of a career, from
-- footballer_clubs); columns are 3 nationalities, at most one of them a
-- position instead. Each square needs a footballer who fits its row and its
-- column, and each footballer is used once. Every guess is checked here. A
-- footballer who doesn't fit, or is already on the board, costs a life (G1's
-- lives). All 9 filled: won. No lives left: lost, and the filled squares
-- stay. A board is stored only when every square has an answer and the 9
-- squares can take 9 different footballers: the generator checks it, and a
-- trigger refuses any board that fails ('impossible_grid').
--
-- Quiz: app_rules.games_quiz_questions (10) questions, 4 options each, made
-- only from facts in the footballers data: a footballer's nationality,
-- position, year of birth, a club they played for, their first club; who is
-- from a nation; who played for a club. Wrong options are checked against
-- the data too (a wrong option is never also true). A wrong answer costs a
-- life; no timer. The round ends after the last question (won) or with no
-- lives left (lost); the score is the right answers. Each answer is shown
-- once given; questions ahead stay hidden.
--
-- Both are daily, the same for everyone, with G1's lives, streak, Premium Plus
-- unlimited lives and puzzle job (nothing new to schedule). No points until
-- G5. Guess the player and Career path are unchanged.

-- ---- Rules -----------------------------------------------------------------------

alter table public.app_rules
  add column games_quiz_questions integer not null default 10 check (games_quiz_questions between 4 and 20),
  -- Grid clubs and nations are chosen among this many of the most famous
  -- footballers (any footballer in the table is a right answer).
  add column games_grid_pool_size integer not null default 1000 check (games_grid_pool_size between 50 and 50000);

-- ---- Tables ----------------------------------------------------------------------

insert into public.games (id, title, subtitle, sort_order)
values
  ('grid', 'Grid', 'Club × nation 3×3', 3),
  ('quiz', 'Quiz', 'Ten questions, four options', 4);

-- Grid and Quiz have no one answer: their board holds it instead (still
-- never readable by the app: daily_puzzles has no policy).
alter table public.daily_puzzles alter column footballer_id drop not null;
alter table public.daily_puzzles
  add column board jsonb,
  add constraint daily_puzzles_board check (board is null or jsonb_typeof(board) = 'object'),
  add constraint daily_puzzles_answer check (footballer_id is not null or board is not null);

alter table public.game_plays
  -- Grid: the footballer in each square, 0..8 left to right, top to bottom.
  add column grid_cells text[],
  -- Quiz: the option (0..3) you chose for each question, in order.
  add column quiz_answers smallint[] not null default '{}',
  add constraint game_plays_grid_cells check (grid_cells is null or cardinality(grid_cells) = 9),
  add constraint game_plays_quiz_answers check (quiz_answers <@ array[0, 1, 2, 3]::smallint[]);

-- Who played for a club (the grid's rows, the quiz's club questions).
create index footballer_clubs_club on public.footballer_clubs (club_id, footballer_id);

-- ---- Grid --------------------------------------------------------------------------

-- Does a footballer fit a row or column: {kind: club|nation|position, id, name}?
create or replace function public.games_grid_fits(p_footballer public.footballers, p_category jsonb)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(case p_category->>'kind'
    when 'club' then exists (
      select 1 from public.footballer_clubs c
      where c.footballer_id = (p_footballer).id and c.club_id = p_category->>'id')
    when 'nation' then (p_footballer).nationality_id = p_category->>'id'
    when 'position' then (p_footballer).position = p_category->>'id'
    else false
  end, false);
$$;

-- A board is valid when its rows are 3 different clubs, its columns 3
-- different nations (at most one a position), every square has a footballer
-- who fits, and the 9 squares can take 9 different footballers (Hall's
-- condition over every set of squares; 9 answers per square are enough to
-- decide it).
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

create or replace function public.daily_puzzles_check_grid()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.game_id = 'grid' and not public.games_grid_valid(new.board) then
    raise exception 'impossible_grid';
  end if;
  return new;
end;
$$;

create trigger daily_puzzles_check_grid
  before insert or update of game_id, board on public.daily_puzzles
  for each row execute function public.daily_puzzles_check_grid();

-- A new board: 3 clubs at random among the 40 with the most famous
-- footballers, then 3 nations (or 2 and, one time in three, a position) with
-- a famous footballer at each of the 3 clubs. Tries until a board is valid;
-- null when the data can't make one.
create or replace function public.games_make_grid()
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
  from (select f.id from public.footballers f order by f.fame desc, f.id limit v_rules.games_grid_pool_size) p;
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
    if public.games_grid_valid(v_board) then
      return v_board;
    end if;
  end loop;
  return null;
end;
$$;

-- ---- Quiz --------------------------------------------------------------------------

-- A new quiz: games_quiz_questions questions about different footballers
-- among the most famous (games_pool_size), each from the data only. Null when
-- the data can't make that many.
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
  from (select f.id from public.footballers f order by f.fame desc, f.id limit v_rules.games_pool_size) p;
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
        v_subject := v_f.name;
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
          'subject', jsonb_build_object('name', v_f.name),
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
          'subject', jsonb_build_object('name', v_f.name),
          'options', to_jsonb(v_options),
          'answer', array_position(v_options, v_f.birth_year::text) - 1);

      -- "<player>: played for?" One of their clubs; three famous clubs they never played for.
      when 'club' then
        continue when v_club.club_id is null;
        v_subject := v_f.name;
        v_correct := v_club.club_name;
        v_wrong := array(
          select d.n from (
            select distinct c.club_name as n from public.footballer_clubs c
            where c.footballer_id = any (v_pool)
              and not exists (
                select 1 from public.footballer_clubs m
                where m.footballer_id = v_f.id and (m.club_id = c.club_id or m.club_name = c.club_name))) d
          order by random() limit 3);

      -- "<player>: first club?" Their first; others from their career first, then famous clubs.
      when 'first_club' then
        continue when (select count(*) from public.footballer_clubs c where c.footballer_id = v_f.id) < 2;
        select c.* into v_club from public.footballer_clubs c where c.footballer_id = v_f.id order by c.ord limit 1;
        v_subject := v_f.name;
        v_correct := v_club.club_name;
        v_wrong := array(
          select d.n from (
            select c.club_name as n, bool_or(c.footballer_id = v_f.id) as mine
            from public.footballer_clubs c
            where (c.footballer_id = any (v_pool) or c.footballer_id = v_f.id)
              and c.club_id <> v_club.club_id
              and c.club_name <> v_correct
            group by c.club_name) d
          order by d.mine desc, random() limit 3);

      -- "Who is from <nation>?" Three famous footballers of other nations.
      when 'nation_player' then
        continue when v_f.nationality_name is null;
        v_subject := v_f.nationality_name;
        v_correct := v_f.name;
        v_wrong := array(
          select d.n from (
            select distinct f.name as n from public.footballers f
            where f.id = any (v_pool)
              and f.nationality_name is not null
              and f.nationality_name <> v_f.nationality_name
              and f.name <> v_f.name) d
          order by random() limit 3);

      -- "Who played for <club>?" Three famous footballers who never did.
      when 'club_player' then
        continue when v_club.club_id is null;
        v_subject := v_club.club_name;
        v_correct := v_f.name;
        v_wrong := array(
          select d.n from (
            select distinct f.name as n from public.footballers f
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

-- ---- Puzzles -----------------------------------------------------------------------

-- Re-created from G2 (20261128230346_match_g2_career_path.sql). Changed (G3):
-- Grid and Quiz make a board instead of choosing a footballer.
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

-- ---- Playing -----------------------------------------------------------------------

-- Re-created from G1 (20261128205607_match_g1_games.sql). Changed (G3): adds
-- 'grid' (the board, your squares and, once finished, an answer for each
-- empty square) and 'quiz' (the questions answered and the current one, each
-- answer once given, your score).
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
  v_finished boolean := (p_play).status <> 'playing';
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
    'livesLeft', case when v_unlimited then null else greatest(v_lives - (p_play).wrong_guesses, 0) end,
    'answer', v_answer,
    'grid', v_grid,
    'quiz', v_quiz);
end;
$$;

-- Re-created from G1 (20261128205607_match_g1_games.sql). Changed (G3):
-- refused for games without clues (Grid, Quiz).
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
  select jsonb_array_length(d.clues) into v_total from public.daily_puzzles d
  where d.id = v_play.puzzle_id and d.footballer_id is not null;
  if v_total is null then
    raise exception 'wrong_game';
  end if;
  update public.game_plays gp
  set clues_shown = least(gp.clues_shown + 1, greatest(v_total, 1))
  where gp.id = v_play.id
  returning gp.* into v_play;
  return public.game_play_json(v_play);
end;
$$;

-- Re-created from G1 (20261128205607_match_g1_games.sql). Changed (G3):
-- refused for games with no one answer (Grid, Quiz have their own).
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
        status = case when not v_unlimited and gp.wrong_guesses + 1 >= v_lives then 'lost' else 'playing' end,
        finished_at = case when not v_unlimited and gp.wrong_guesses + 1 >= v_lives then p_now end
    where gp.id = v_play.id
    returning gp.* into v_play;
  end if;
  return public.game_play_json(v_play);
end;
$$;

-- Grid: a footballer for a square (0..8). Fits its row and column and isn't
-- on the board yet: placed (all 9: won). Otherwise one life gone (none for
-- Premium Plus); at none left, lost. A filled square can't be changed.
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
        status = case when not v_unlimited and gp.wrong_guesses + 1 >= v_lives then 'lost' else 'playing' end,
        finished_at = case when not v_unlimited and gp.wrong_guesses + 1 >= v_lives then p_now end
    where gp.id = v_play.id
    returning gp.* into v_play;
  end if;
  return public.game_play_json(v_play);
end;
$$;

-- Quiz: your answer (0..3) to question p_question (0-based, the current one;
-- a repeat tap on one already answered is refused, not counted). Wrong: one
-- life gone (none for Premium Plus); at none left, lost. The last answered:
-- won (finished), whatever the score.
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
        when not v_right and not v_unlimited and gp.wrong_guesses + 1 >= v_lives then 'lost'
        when v_answered + 1 >= v_total then 'won'
        else 'playing' end,
      finished_at = case
        when (not v_right and not v_unlimited and gp.wrong_guesses + 1 >= v_lives) or v_answered + 1 >= v_total then p_now end
  where gp.id = v_play.id
  returning gp.* into v_play;
  return public.game_play_json(v_play);
end;
$$;

-- ---- What the app calls ------------------------------------------------------------

create or replace function public.game_grid_guess(p_square integer, p_footballer_id text)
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
  return public.game_grid_guess_for(v_me, p_square, p_footballer_id, now());
end;
$$;

create or replace function public.game_quiz_answer(p_question integer, p_option integer)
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
  return public.game_quiz_answer_for(v_me, p_question, p_option, now());
end;
$$;

-- ---- Grants ------------------------------------------------------------------------

-- Internal: service_role only.
revoke all on function public.games_grid_fits(public.footballers, jsonb) from public, anon, authenticated;
grant execute on function public.games_grid_fits(public.footballers, jsonb) to service_role;
revoke all on function public.games_grid_valid(jsonb) from public, anon, authenticated;
grant execute on function public.games_grid_valid(jsonb) to service_role;
revoke all on function public.daily_puzzles_check_grid() from public, anon, authenticated;
revoke all on function public.games_make_grid() from public, anon, authenticated;
grant execute on function public.games_make_grid() to service_role;
revoke all on function public.games_make_quiz() from public, anon, authenticated;
grant execute on function public.games_make_quiz() to service_role;
revoke all on function public.games_ensure_puzzle(text, date) from public, anon, authenticated;
grant execute on function public.games_ensure_puzzle(text, date) to service_role;
revoke all on function public.game_play_json(public.game_plays) from public, anon, authenticated;
grant execute on function public.game_play_json(public.game_plays) to service_role;
revoke all on function public.game_next_clue_for(uuid, text, timestamptz) from public, anon, authenticated;
grant execute on function public.game_next_clue_for(uuid, text, timestamptz) to service_role;
revoke all on function public.game_guess_for(uuid, text, text, timestamptz) from public, anon, authenticated;
grant execute on function public.game_guess_for(uuid, text, text, timestamptz) to service_role;
revoke all on function public.game_grid_guess_for(uuid, integer, text, timestamptz) from public, anon, authenticated;
grant execute on function public.game_grid_guess_for(uuid, integer, text, timestamptz) to service_role;
revoke all on function public.game_quiz_answer_for(uuid, integer, integer, timestamptz) from public, anon, authenticated;
grant execute on function public.game_quiz_answer_for(uuid, integer, integer, timestamptz) to service_role;

-- Signed-in players.
revoke all on function public.game_grid_guess(integer, text) from public, anon;
grant execute on function public.game_grid_guess(integer, text) to authenticated, service_role;
revoke all on function public.game_quiz_answer(integer, integer) from public, anon;
grant execute on function public.game_quiz_answer(integer, integer) to authenticated, service_role;
