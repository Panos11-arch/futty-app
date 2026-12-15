-- Bug hunt 15 Dec, bug 12: the Quiz named countries in English («Spain»,
-- «Kingdom of the Netherlands», «…είναι από Portugal;») because its board
-- carried only footballers.nationality_name. A nationality question now
-- carries optionCodes (one code per option, null when none is known) and a
-- nation_player question its subject's code, so the app names the country
-- in its own language (lib/flags countryText), as the other games do.
-- 20261215114717_match_quiz_country_codes.sql.
begin;

create function tests.qc_footballer(p_id text, p_name text, p_nation_id text, p_nation text, p_code text, p_fame integer)
returns jsonb
language sql
as $$
  select jsonb_build_object('id', p_id, 'name', p_name, 'nationalityId', p_nation_id, 'nationalityName', p_nation,
    'countryCode', p_code, 'position', 'MID', 'birthYear', 1990, 'activeFrom', 2008, 'activeTo', 2023,
    'fame', p_fame, 'shirtColours', jsonb_build_array('#AA151B'));
$$;

-- Fixtures: four footballers each from Spain (ES), the Kingdom of the
-- Netherlands (NL) and Portugal (PT), and three from Atlantis (no code).
-- Each played for one of three clubs.
do $$
declare
  v_nations text[] := array['Spain', 'Kingdom of the Netherlands', 'Portugal', 'Atlantis'];
  v_ids text[] := array['Q29', 'Q29999', 'Q45', 'Q999991'];
  v_codes text[] := array['ES', 'NL', 'PT', null];
begin
  delete from public.game_plays;
  delete from public.daily_puzzles;
  delete from public.footballers;
  perform tests.act_as_service_role();
  perform public.import_footballers((
    select jsonb_agg(tests.qc_footballer('Q88' || n || k, v_nations[n] || ' Player ' || k, v_ids[n], v_nations[n],
                                         v_codes[n], 900 - n * 10 - k))
    from generate_series(1, 4) n, generate_series(1, 4) k
    where not (n = 4 and k = 4)));
  perform public.import_footballer_clubs((
    select jsonb_agg(jsonb_build_object('footballerId', f.id, 'clubs', jsonb_build_array(
      jsonb_build_object('clubId', 'Q710' || (f.fame % 3), 'name', 'Club ' || (f.fame % 3), 'from', 2008, 'to', 2012),
      jsonb_build_object('clubId', 'Q720' || (f.fame % 2), 'name', 'Later ' || (f.fame % 2), 'from', 2013, 'to', 2023))))
    from public.footballers f));
  perform tests.act_as_postgres();
  assert (select count(*) from public.footballers) = 15, 'fixtures loaded';
  assert (select count(*) from public.footballers where country_code is null) = 3, 'Atlantis has no code';
end;
$$;

-- 1. A new quiz: codes beside the country names, nowhere else.
do $$
declare
  v_board jsonb;
  v_q jsonb;
  v_seen_nationality integer := 0;
  v_seen_nation_player integer := 0;
  v_code_of jsonb := '{"Spain": "ES", "Kingdom of the Netherlands": "NL", "Portugal": "PT"}';
  i integer;
begin
  perform setseed(0.25);
  perform tests.act_as_service_role();
  for i in 1 .. 40 loop
    v_board := public.games_make_quiz();
    continue when v_board is null;
    for v_q in select value from jsonb_array_elements(v_board->'questions') loop
      if v_q->>'kind' = 'nationality' then
        v_seen_nationality := v_seen_nationality + 1;
        assert jsonb_array_length(v_q->'optionCodes') = 4, format('a code per option: %s', v_q);
        for i in 0 .. 3 loop
          assert (v_q->'optionCodes'->i) is not distinct from coalesce(v_code_of->(v_q->'options'->>i), 'null'::jsonb),
            format('option %s has its country''s code (null for Atlantis): %s', i, v_q);
        end loop;
        assert not (v_q->'subject' ? 'code'), format('the subject is a footballer, no code: %s', v_q);
      elsif v_q->>'kind' = 'nation_player' then
        v_seen_nation_player := v_seen_nation_player + 1;
        assert (v_q->'subject'->'code') is not distinct from (v_code_of->(v_q->'subject'->>'name')),
          format('the country asked about has its code (none for Atlantis): %s', v_q);
        assert not (v_q ? 'optionCodes'), format('footballers as options, no codes: %s', v_q);
      else
        assert not (v_q ? 'optionCodes') and not (v_q->'subject' ? 'code'), format('no codes: %s', v_q);
      end if;
    end loop;
  end loop;
  perform tests.act_as_postgres();
  assert v_seen_nationality > 0 and v_seen_nation_player > 0,
    format('both kinds were made: %s nationality, %s nation_player', v_seen_nationality, v_seen_nation_player);
end;
$$;

-- 2. The play sends the codes on to the app; a board without them still plays.
do $$
declare
  p uuid := tests.create_user('qc-play@futty.test', jsonb_build_object('date_of_birth', '1995-05-05', 'full_name', 'Test Player'));
  v jsonb;
  t text := '2026-12-20 10:00+02';
begin
  update public.games set active = false where id in ('guess_player', 'career_path');
  insert into public.daily_puzzles (game_id, day, board)
  values ('quiz', '2026-12-20', jsonb_build_object('questions', (
    select jsonb_agg(q order by i) from (
      select 0 as i, jsonb_build_object('kind', 'nationality', 'subject', jsonb_build_object('name', 'Spain Player 1'),
        'options', jsonb_build_array('Portugal', 'Spain', 'Kingdom of the Netherlands', 'Atlantis'),
        'optionCodes', jsonb_build_array('PT', 'ES', 'NL', null), 'answer', 1) as q
      union all
      select i, jsonb_build_object('kind', 'position', 'subject', jsonb_build_object('name', 'Subject ' || i),
        'options', jsonb_build_array('GK', 'DEF', 'MID', 'FWD'), 'answer', i % 4)
      from generate_series(1, 9) i) x)));
  perform tests.act_as_service_role();
  v := public.game_start_for(p, 'quiz', t::timestamptz);
  perform tests.act_as_postgres();
  assert v->'quiz'->'questions'->0->'optionCodes' = '["PT", "ES", "NL", null]', format('codes sent: %s', v);
  assert v->'quiz'->'questions'->0->'options' = '["Portugal", "Spain", "Kingdom of the Netherlands", "Atlantis"]',
    'the names still sent, as before (older app builds read them)';
  assert v->'quiz'->'questions'->0->'answer' = 'null'::jsonb, 'its answer still hidden';
end;
$$;

-- 3. Quizzes already stored get their codes once; nothing else changes.
do $$
declare
  v_old jsonb := jsonb_build_object('questions', jsonb_build_array(
    jsonb_build_object('kind', 'nationality', 'subject', jsonb_build_object('name', 'Spain Player 2'),
      'options', jsonb_build_array('Spain', 'Atlantis', 'Portugal', 'Kingdom of the Netherlands'), 'answer', 0),
    jsonb_build_object('kind', 'nation_player', 'subject', jsonb_build_object('name', 'Portugal'),
      'options', jsonb_build_array('Spain Player 3', 'Portugal Player 2', 'Atlantis Player 1', 'Spain Player 4'), 'answer', 1),
    jsonb_build_object('kind', 'nation_player', 'subject', jsonb_build_object('name', 'Atlantis'),
      'options', jsonb_build_array('Atlantis Player 2', 'Spain Player 1', 'Portugal Player 1', 'Spain Player 2'), 'answer', 0),
    jsonb_build_object('kind', 'position', 'subject', jsonb_build_object('name', 'Portugal Player 3'),
      'options', jsonb_build_array('GK', 'DEF', 'MID', 'FWD'), 'answer', 2)));
  v_board jsonb;
  v_count integer;
begin
  insert into public.daily_puzzles (game_id, day, board) values ('quiz', '2026-12-01', v_old);
  perform tests.act_as_service_role();
  v_count := public.games_backfill_quiz_country_codes();
  perform tests.act_as_postgres();
  assert v_count = 1, format('one stored quiz needed codes, got %s', v_count);
  select board into v_board from public.daily_puzzles where game_id = 'quiz' and day = '2026-12-01';
  assert v_board->'questions'->0->'optionCodes' = '["ES", null, "PT", "NL"]', format('nationality codes: %s', v_board);
  assert v_board->'questions'->1->'subject' = '{"name": "Portugal", "code": "PT"}', format('nation_player code: %s', v_board);
  assert v_board->'questions'->2->'subject' = '{"name": "Atlantis"}', format('no code known: subject unchanged: %s', v_board);
  assert v_board->'questions'->3 = v_old->'questions'->3, 'a position question is unchanged';
  for v_count in 0 .. 3 loop
    assert v_board->'questions'->v_count->'options' = v_old->'questions'->v_count->'options'
       and v_board->'questions'->v_count->'answer' = v_old->'questions'->v_count->'answer',
      format('question %s keeps its options and answer', v_count);
  end loop;

  perform tests.act_as_service_role();
  v_count := public.games_backfill_quiz_country_codes();
  perform tests.act_as_postgres();
  assert v_count = 0, format('run again: nothing left to change, got %s', v_count);
end;
$$;

-- 4. Internal: service_role only.
do $$
declare
  v_fn text;
begin
  foreach v_fn in array array['public.games_backfill_quiz_country_codes()', 'public.games_quiz_country_code(text)'] loop
    assert not has_function_privilege('anon', v_fn, 'execute'), format('anon: no %s', v_fn);
    assert not has_function_privilege('authenticated', v_fn, 'execute'), format('signed in: no %s', v_fn);
    assert has_function_privilege('service_role', v_fn, 'execute'), format('service_role: %s', v_fn);
    assert (select p.proconfig @> array['search_path=""'] from pg_proc p where p.oid = v_fn::regprocedure),
      format('%s: an empty search_path', v_fn);
  end loop;
end;
$$;

rollback;
