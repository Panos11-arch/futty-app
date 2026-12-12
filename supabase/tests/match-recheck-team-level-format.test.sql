-- Android re-check, 12 December: team_level_format
-- (20261212173941_match_recheck_grid_team_level.sql).
--   * The format a team has played most: its confirmed matches and its
--     completed league fixtures (Panos, 12 December: the Team tab's level
--     uses it when no "Looking for games" format is saved).
--   * A tie: the format of the newest game (my call).
--   * No games: null (the app shows no level).
--   * Signed in only; security definer with search_path = ''.
-- The Grid name_on_board change is tested in match-games-same-name,
-- match-games-v2 and match-g3-grid-and-quiz.
begin;

-- 1. Signed out, privileges, search_path.
do $$
declare
  t uuid := tests.create_team('Recheck Signed Out');
begin
  assert has_function_privilege('authenticated', 'public.team_level_format(uuid)', 'execute'), 'signed in';
  assert not has_function_privilege('anon', 'public.team_level_format(uuid)', 'execute'), 'not anon';
  assert has_function_privilege('service_role', 'public.team_level_format(uuid)', 'execute'), 'service_role';
  assert (select 'search_path=""' = any (p.proconfig) and p.prosecdef
          from pg_proc p where p.oid = 'public.team_level_format(uuid)'::regprocedure), 'definer, search_path pinned';
  perform tests.act_as_service_role();
  assert tests.error_of(format('select public.team_level_format(%L)', t)) like '%not_authenticated%', 'no user';
  perform tests.act_as_postgres();
end $$;

-- 2. No games: null. One match: its format.
do $$
declare
  u uuid := tests.create_user('recheck-tlf-1@futty.test');
  t uuid := tests.create_team('Recheck One');
  opp uuid := tests.create_team('Recheck One Opp');
  v text;
begin
  perform tests.act_as(u);
  v := public.team_level_format(t);
  perform tests.act_as_postgres();
  assert v is null, format('no games: null, got %s', v);

  perform tests.pr_match(t, opp, 2, 1, now() - interval '3 days', '7-a-side');
  -- Not confirmed: doesn't count.
  perform tests.form_match(now() - interval '1 day', 'scheduled', null, null, t, opp);
  perform tests.act_as(u);
  v := public.team_level_format(t);
  perform tests.act_as_postgres();
  assert v = '7-a-side', format('one confirmed match: its format, got %s', v);
end $$;

-- 3. The most played wins; a tie goes to the newest game's format; league
-- fixtures count.
do $$
declare
  u uuid := tests.create_user('recheck-tlf-2@futty.test');
  t uuid := tests.create_team('Recheck Most');
  opp uuid := tests.create_team('Recheck Most Opp');
  v text;
begin
  perform tests.pr_match(t, opp, 1, 0, now() - interval '20 days', '5-a-side');
  perform tests.pr_match(opp, t, 1, 0, now() - interval '10 days', '6-a-side');
  -- 1-1: the newest game (6-a-side, 10 days ago) wins the tie.
  perform tests.act_as(u);
  v := public.team_level_format(t);
  perform tests.act_as_postgres();
  assert v = '6-a-side', format('a tie: the newest game''s format, got %s', v);

  -- A completed league fixture (5-a-side) makes 5-a-side the most played.
  perform tests.pr_fixture(tests.pr_league('5-a-side'), opp, t, 0, 3, ((now() - interval '30 days') at time zone 'Asia/Nicosia')::date);
  perform tests.act_as(u);
  v := public.team_level_format(t);
  perform tests.act_as_postgres();
  assert v = '5-a-side', format('league fixtures count: 2 x 5-a-side, got %s', v);
end $$;

rollback;
