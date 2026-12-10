-- N4c-3 (Decision 6, Panos, 8 December): the standings reads return a code
-- for their Rules sentence ('rulesCode') beside the English 'rules', which
-- stays word for word for app builds already on phones. The refusals are
-- unchanged: anon has no grant, no user is not_authenticated, an unknown id
-- is not found.
begin;

do $$
declare
  caps uuid[] := '{}';
  t uuid[] := '{}';
  viewer uuid := tests.create_user('n4c-3-viewer@futty.test');
  v_admin uuid := tests.s10a_admin('n4c-3-admin@futty.test');
  v_tournament uuid := tests.s10a_tournament(v_admin, true, now() + interval '3 days');
  v_hub uuid := tests.s10_league();
  v_season uuid;
  v jsonb;
  v_error text;
  i integer;
begin
  for i in 1 .. 2 loop
    caps := caps || tests.create_user('n4c-3-cap-' || i || '@futty.test');
    t := t || tests.s10_team('N4c-3 ' || chr(64 + i), caps[i]);
  end loop;
  v_season := tests.s10_season(v_hub, t);

  -- A season: the code, and the English word for word.
  v := tests.s10_json(viewer, format('select public.get_competition_standings(%L)', v_season));
  assert v ->> 'rulesCode' = 'league_tiebreaks', 'league code, got ' || coalesce(v ->> 'rulesCode', 'null');
  assert v ->> 'rules'
         = 'Teams level on points: goal difference, then goals scored, then head-to-head points, then team name.',
    'league rules unchanged, got ' || coalesce(v ->> 'rules', 'null');
  assert jsonb_array_length(v -> 'tables') = 1, 'the tables are still there';

  -- A tournament: the code, and the English word for word.
  v := tests.s10_json(viewer, format('select public.get_tournament_standings(%L)', v_tournament));
  assert v ->> 'rulesCode' = 'tournament_tiebreaks', 'tournament code, got ' || coalesce(v ->> 'rulesCode', 'null');
  assert v ->> 'rules'
         = 'Teams level on points: goal difference, then goals scored, then head-to-head, then the organiser''s draw.',
    'tournament rules unchanged, got ' || coalesce(v ->> 'rules', 'null');
  assert jsonb_array_length(v -> 'groups') = 4, 'the four groups are still there';

  -- Refused: anon (no grant).
  perform tests.act_as_anon();
  v_error := tests.error_of(format('select public.get_competition_standings(%L)', v_season));
  perform tests.act_as_postgres();
  assert v_error like 'permission denied%', 'anon, league, got ' || coalesce(v_error, 'no error');
  perform tests.act_as_anon();
  v_error := tests.error_of(format('select public.get_tournament_standings(%L)', v_tournament));
  perform tests.act_as_postgres();
  assert v_error like 'permission denied%', 'anon, tournament, got ' || coalesce(v_error, 'no error');

  -- Refused: signed out (authenticated role, no user).
  perform tests.set_claims('authenticated', null);
  v_error := tests.error_of(format('select public.get_competition_standings(%L)', v_season));
  perform tests.act_as_postgres();
  assert v_error = 'not_authenticated', 'no user, league, got ' || coalesce(v_error, 'no error');
  perform tests.set_claims('authenticated', null);
  v_error := tests.error_of(format('select public.get_tournament_standings(%L)', v_tournament));
  perform tests.act_as_postgres();
  assert v_error = 'not_authenticated', 'no user, tournament, got ' || coalesce(v_error, 'no error');

  -- Refused: an unknown id is not found, never another competition's rows.
  v_error := tests.error_as(viewer, format('select public.get_competition_standings(%L)', gen_random_uuid()));
  assert v_error = 'competition_not_found', 'unknown season, got ' || coalesce(v_error, 'no error');
  v_error := tests.error_as(viewer, format('select public.get_tournament_standings(%L)', gen_random_uuid()));
  assert v_error = 'tournament_not_found', 'unknown tournament, got ' || coalesce(v_error, 'no error');
end $$;

rollback;
