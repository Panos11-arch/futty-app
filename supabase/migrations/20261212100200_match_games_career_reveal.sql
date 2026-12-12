-- Android bug hunt 12 Dec (bug 19, Anghelo): after a Career path game ends,
-- the player saw only the clubs revealed so far, not the whole career.
-- game_play_json now sends every club once the play is finished: the same
-- moment it already sends the answer (v_finished: won, or lost with no
-- reward video left). Guess the player is unchanged: its unrevealed clues
-- stay hidden.
--
-- game_play_json: from its latest definition (20261130210000_match_games_v2),
-- word for word apart from the one marked line. Same signature, so create or
-- replace keeps its grants.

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
