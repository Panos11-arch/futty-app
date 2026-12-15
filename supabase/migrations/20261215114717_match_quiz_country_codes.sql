-- Bug hunt 15 Dec, bug 12 (Anghelo): the Quiz named countries in English
-- («Spain», «Kingdom of the Netherlands», «…είναι από Portugal;»). Its board
-- held only footballers.nationality_name, the English Wikidata label, so the
-- app could not name the country in its language. The other games send the
-- flag code and the app names the country from it (lib/flags countryText);
-- the Quiz now does the same.
--
-- 1. games_quiz_country_code(name): a nationality name's code, the most
--    common footballers.country_code among footballers with that name (the
--    Grid's rule for a nation's code, 20261130210000_match_games_v2.sql,
--    games_grid_categories_json). Null when none is known. Internal.
-- 2. games_make_quiz, re-created from its newest definition,
--    20261130210000_match_games_v2.sql (every later migration only calls
--    it; 20261211150000_match_guess_no_flag_colours.sql line 101). Word for
--    word apart from the lines marked "bug 12":
--      nationality    adds optionCodes, one code per option in order (null
--                     where none is known); options stay the names.
--      nation_player  the subject adds 'code' when there is one.
--    Nothing else in a question changes, and the other kinds get no codes.
-- 3. game_play_json, re-created from its newest definition,
--    20261212100200_match_games_career_reveal.sql, word for word apart from
--    the lines marked "bug 12": a quiz question passes on optionCodes when
--    its board has them. options are still sent as names, so older app
--    builds read them as before. Same signature: create or replace keeps
--    the grants (service_role only).
-- 4. The quizzes already stored (daily_puzzles keeps each day's board): each
--    nationality question with no optionCodes gets them, and each
--    nation_player question whose country has a code gets it
--    (games_backfill_quiz_country_codes, run once here). Additive: options,
--    answers and the other questions are unchanged.

-- ---- 1. A nationality name's code ----------------------------------------------------------

create or replace function public.games_quiz_country_code(p_name text)
returns text
language sql
stable
set search_path = ''
as $$
  select f.country_code
  from public.footballers f
  where f.nationality_name = p_name and f.country_code is not null
  group by f.country_code
  order by count(*) desc, f.country_code
  limit 1;
$$;

revoke all on function public.games_quiz_country_code(text) from public, anon, authenticated;
grant execute on function public.games_quiz_country_code(text) to service_role;

-- ---- 2. New quizzes carry the codes ---------------------------------------------------------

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
  v_subject_code text;  -- bug 12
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
    v_subject_code := null;  -- bug 12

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
        v_subject_code := public.games_quiz_country_code(v_f.nationality_name);  -- bug 12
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
        -- bug 12: the country asked about carries its code, when there is one.
        'subject', jsonb_build_object('name', v_subject)
                   || case when v_subject_code is not null then jsonb_build_object('code', v_subject_code) else '{}'::jsonb end,
        'options', to_jsonb(v_options),
        'answer', array_position(v_options, v_correct) - 1);
      -- bug 12: a nationality question's options carry their codes, in order (null when none is known).
      if v_kind = 'nationality' then
        v_q := v_q || jsonb_build_object('optionCodes', (
          select jsonb_agg(to_jsonb(public.games_quiz_country_code(o)) order by i)
          from unnest(v_options) with ordinality u(o, i)));
      end if;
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

-- ---- 3. The play sends them on ------------------------------------------------------------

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
          -- bug 12: a nationality question's option codes, when the board has them.
          || case when q.value ? 'optionCodes' then jsonb_build_object('optionCodes', q.value->'optionCodes') else '{}'::jsonb end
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
      -- Bug hunt 12 Dec (bug 19): a finished Career path shows the whole career.
      where c.ord <= (p_play).clues_shown or (v_finished and (p_play).game_id = 'career_path')), '[]'::jsonb),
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

-- ---- 4. The quizzes already stored ---------------------------------------------------------

-- A function so the SQL tests can run it on a quiz stored the old way;
-- internal, service_role only. Returns how many quizzes changed.
create or replace function public.games_backfill_quiz_country_codes()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  update public.daily_puzzles d
  set board = jsonb_set(d.board, '{questions}', (
    select jsonb_agg(
             case
               when q.value->>'kind' = 'nationality' and not (q.value ? 'optionCodes') then
                 q.value || jsonb_build_object('optionCodes', (
                   select jsonb_agg(to_jsonb(public.games_quiz_country_code(o.value)) order by o.ord)
                   from jsonb_array_elements_text(q.value->'options') with ordinality o(value, ord)))
               when q.value->>'kind' = 'nation_player' and not (q.value->'subject' ? 'code')
                    and public.games_quiz_country_code(q.value->'subject'->>'name') is not null then
                 q.value || jsonb_build_object('subject', (q.value->'subject')
                   || jsonb_build_object('code', public.games_quiz_country_code(q.value->'subject'->>'name')))
               else q.value
             end
             order by q.ord)
    from jsonb_array_elements(d.board->'questions') with ordinality q(value, ord)))
  where d.game_id = 'quiz'
    and jsonb_typeof(d.board->'questions') = 'array'
    and exists (
      select 1 from jsonb_array_elements(d.board->'questions') x
      where (x->>'kind' = 'nationality' and not (x ? 'optionCodes'))
         or (x->>'kind' = 'nation_player' and not (x->'subject' ? 'code')
             and public.games_quiz_country_code(x->'subject'->>'name') is not null));
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke all on function public.games_backfill_quiz_country_codes() from public, anon, authenticated;
grant execute on function public.games_backfill_quiz_country_codes() to service_role;

select public.games_backfill_quiz_country_codes();
