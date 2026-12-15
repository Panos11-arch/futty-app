-- Bug hunt 15 Dec, bug 10: Profile "All games" opens the player's whole
-- history. my_profile_history (20261215114712_match_profile_history.sql)
-- gives the same rows as my_profile_recent, newest first, one page at a
-- time: the next page starts after the last row's (kickoff_at, match_id).
-- Own rows only; signed out refused.
begin;

-- 1. Paging: every game once, newest first, ties on kickoff_at split by
--    match_id across a page edge; the same row as my_profile_recent.
do $$
declare
  me uuid := tests.create_user('ph-me@futty.test');
  other uuid := tests.create_user('ph-other@futty.test');
  m uuid;
  i integer;
  v_tie timestamptz := date_trunc('hour', now()) - interval '30 days';
  v_seen uuid[] := '{}';
  v_kick timestamptz;
  v_id uuid;
  v_prev_kick timestamptz;
  v_prev_id uuid;
  v_page integer;
  v_pages integer := 0;
  r record;
  v_recent record;
  v_first record;
begin
  for i in 1 .. 21 loop
    m := tests.form_match(now() - make_interval(days => i), 'confirmed', 1, 0);
    perform tests.form_player(m, me, 'a', true, true);
  end loop;
  -- Four games kicking off at the same moment: rows 22 to 25, so with pages
  -- of 6 the fourth page ends inside them (after row 24).
  for i in 1 .. 4 loop
    m := tests.form_match(v_tie, 'confirmed', 2, 2);
    perform tests.form_player(m, me, 'a', true, true);
  end loop;
  -- A game of someone else's.
  m := tests.form_match(now() - interval '3 days', 'confirmed', 0, 1);
  perform tests.form_player(m, other, 'a', true, true);

  perform tests.act_as(me);
  loop
    v_page := 0;
    for r in select * from public.my_profile_history(v_kick, v_id, 6) loop
      v_page := v_page + 1;
      assert not (r.match_id = any (v_seen)), format('game %s shown twice', r.match_id);
      assert v_prev_kick is null or r.kickoff_at < v_prev_kick
             or (r.kickoff_at = v_prev_kick and r.match_id > v_prev_id),
        format('newest first, then by match id: %s %s after %s %s', r.kickoff_at, r.match_id, v_prev_kick, v_prev_id);
      v_seen := v_seen || r.match_id;
      v_prev_kick := r.kickoff_at;
      v_prev_id := r.match_id;
    end loop;
    exit when v_page = 0;
    v_pages := v_pages + 1;
    assert v_pages <= 6, 'paging ends';
    v_kick := v_prev_kick;
    v_id := v_prev_id;
  end loop;
  assert cardinality(v_seen) = 25, format('every game once, got %s', cardinality(v_seen));
  assert v_pages = 5, format('6 + 6 + 6 + 6 + 1, got %s pages', v_pages);

  select * into v_recent from public.my_profile_recent(1);
  select * into v_first from public.my_profile_history(null, null, 1);
  assert row(v_first.match_id, v_first.kickoff_at, v_first.venue_id, v_first.venue_name, v_first.format,
             v_first.label, v_first.opponent_label, v_first.team_id, v_first.opponent_team_id, v_first.goals_for,
             v_first.goals_against, v_first.result, v_first.goals, v_first.assists, v_first.rating)
         is not distinct from
         row(v_recent.match_id, v_recent.kickoff_at, v_recent.venue_id, v_recent.venue_name, v_recent.format,
             v_recent.label, v_recent.opponent_label, v_recent.team_id, v_recent.opponent_team_id, v_recent.goals_for,
             v_recent.goals_against, v_recent.result, v_recent.goals, v_recent.assists, v_recent.rating),
    'the first row is the profile''s newest recent game, column for column';

  select count(*) into v_page from public.my_profile_history();
  assert v_page = 20, format('20 by default, got %s', v_page);
  select count(*) into v_page from public.my_profile_history(null, null, 500);
  assert v_page = 25, format('a big limit still gives every game here, got %s', v_page);

  perform tests.act_as(other);
  select count(*) into v_page from public.my_profile_history(null, null, 50);
  assert v_page = 1, format('another player sees only their own game, got %s', v_page);
  perform tests.act_as_postgres();
end $$;

-- 2. The limit is capped at 50.
do $$
declare
  me uuid := tests.create_user('ph-cap@futty.test');
  m uuid;
  i integer;
  v_rows integer;
begin
  for i in 1 .. 52 loop
    m := tests.form_match(now() - make_interval(hours => i * 2), 'confirmed', 1, 1);
    perform tests.form_player(m, me, 'b', true, true);
  end loop;
  perform tests.act_as(me);
  select count(*) into v_rows from public.my_profile_history(null, null, 500);
  assert v_rows = 50, format('capped at 50, got %s', v_rows);
  select count(*) into v_rows from public.my_profile_history(null, null, 0);
  assert v_rows = 1, format('at least one, got %s', v_rows);
  perform tests.act_as_postgres();
end $$;

-- 3. Signed out: refused; security definer with an empty search_path.
do $$
begin
  assert not has_function_privilege('anon', 'public.my_profile_history(timestamptz, uuid, integer)', 'execute'),
    'anon: no history';
  assert has_function_privilege('authenticated', 'public.my_profile_history(timestamptz, uuid, integer)', 'execute'),
    'signed in: history';
  assert (select p.prosecdef and p.proconfig @> array['search_path=""']
          from pg_proc p where p.oid = 'public.my_profile_history(timestamptz, uuid, integer)'::regprocedure),
    'security definer with an empty search_path';
end $$;

rollback;
