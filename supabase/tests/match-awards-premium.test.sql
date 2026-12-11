-- Awards: Premium-only nominations and the Golden Boot (Panos, 11 December;
-- match-record.md 1n item 5 and 1o item 10). Premium is checked at the
-- tournament's finished_at with the 7-day grace; a skipped player stays in
-- the lists with eligible = false. Golden Boot ties: fewer matches, then
-- more assists, then shared. A running tournament checks Premium as of now,
-- with the same grace (Panos, 11 December); its Golden Boot shows once it
-- has finished.
begin;

do $$
declare
  v_admin uuid := tests.s10a_admin('awards-p-admin@futty.test');
  v_t uuid := tests.s10a_tournament(v_admin, true, now() + interval '3 days');
  v_viewer uuid := tests.create_user('awards-p-viewer@futty.test');
  v_big uuid := tests.s10a_team('Awards P Big', 6);
  m uuid[] := tests.s10a_members(v_big);
  v_teams uuid[];
  v_fixtures uuid[];
  v_matches uuid[] := '{}';
  v_finish timestamptz := now() - interval '1 day';
  v jsonb;
  v_ids text[];
  v_error text;
  i integer;
begin
  perform tests.s10a_register(v_t, v_big, m[1:6], 'kitGreen');
  v_teams := tests.s10a_fill(v_t);
  update public.tournaments set entry_fee_cents = 0 where id = v_t;
  perform tests.s10b_deadline(v_t);
  assert tests.s10a_set_groups(v_admin, v_t, v_teams) is null, 'groups set';
  -- Games played over the past days: kickoffs come after the deadline. A
  -- start date gives the games their matchdays.
  update public.tournaments set registration_deadline = now() - interval '30 days',
                                start_date = (now() - interval '20 days')::date where id = v_t;

  -- Big's three group games, confirmed.
  select array_agg(id order by slot) into v_fixtures
  from public.tournament_fixtures where tournament_id = v_t and v_big in (home_team_id, away_team_id);
  for i in 1 .. 3 loop
    v_matches := v_matches || tests.s10a_time(v_admin, v_fixtures[i], now() - make_interval(days => 10 - i));
    update public.matches set status = 'confirmed', side_a_score = 1, side_b_score = 0, confirmed_via = 'agreed',
                              confirmed_at = now() - make_interval(days => 10 - i) where id = v_matches[i];
    perform tests.s10_play(v_matches[i], m[1], 9.0, 2);              -- 6 goals in 3, best rating
    perform tests.s10_play(v_matches[i], m[2], 8.0, case when i = 1 then 2 else 1 end);  -- 4 goals in 3
    perform tests.s10_play(v_matches[i], m[5], 6.0);
    perform tests.s10_play(v_matches[i], m[6], 5.0);
    if i < 3 then
      perform tests.s10_play(v_matches[i], m[3], 8.5, 2, 1);         -- 4 goals in 2, 2 assists
      perform tests.s10_play(v_matches[i], m[4], 7.5, 2, case when i = 1 then 1 else 0 end);  -- 4 in 2, 1 assist
    end if;
  end loop;
  -- m1 has no Premium: his ended 8 days before the finish (set after the
  -- games, which only take players who may play).
  update public.profiles set is_premium = false where id = m[1];
  update public.profiles set premium_ended_at = v_finish - interval '8 days' where id = m[1];

  -- The rule is on.
  assert (public.app_rules_now()).competition_awards_premium_only, 'competition_awards_premium_only is now true';

  -- Mid-tournament: Premium as of now (m1's ended 9 days ago). The Basic
  -- player with the best rating shows eligible = false («Χωρίς Premium»)
  -- and the next Premium player leads; no Golden Boot until it finishes.
  v := tests.s10_json(v_viewer, format('select public.get_competition_awards(%L)', v_t));
  assert not (v ->> 'finished')::boolean and v -> 'goldenBoot' = 'null'::jsonb, 'running: no Golden Boot: ' || v::text;
  assert v -> 'player' ->> 'profileId' = m[2]::text, 'running: m1 skipped, m2 leads: ' || (v -> 'player')::text;
  assert v -> 'playerList' -> 0 ->> 'profileId' = m[1]::text and not (v -> 'playerList' -> 0 ->> 'eligible')::boolean,
    'running: m1 listed with eligible = false';
  assert v -> 'playerWouldHaveWon' = jsonb_build_array(m[1]), 'running: m1 would have led';
  assert exists (select 1 from jsonb_array_elements(v -> 'teamSkipped') x where x ->> 'profileId' = m[1]::text),
    'running: m1 in teamSkipped';
  -- The grace, as of now: ended 3 days ago still counts, 8 days ago doesn't.
  update public.profiles set premium_ended_at = now() - interval '3 days' where id = m[1];
  v := tests.s10_json(v_viewer, format('select public.get_competition_awards(%L)', v_t));
  assert v -> 'player' ->> 'profileId' = m[1]::text and (v -> 'playerList' -> 0 ->> 'eligible')::boolean,
    'running, ended 3 days ago: eligible';
  update public.profiles set premium_ended_at = now() - interval '8 days' where id = m[1];
  v := tests.s10_json(v_viewer, format('select public.get_competition_awards(%L)', v_t));
  assert v -> 'player' ->> 'profileId' = m[2]::text, 'running, ended 8 days ago: skipped';
  -- A Team of one matchday checks as of now too.
  assert jsonb_array_length(v -> 'matchdays') > 0, 'the games have matchdays: ' || (v -> 'matchdays')::text;
  v := tests.s10_json(v_viewer, format('select public.get_competition_awards(%L, %s)', v_t,
                                       (select min(x::integer) from jsonb_array_elements_text(v -> 'matchdays') x)));
  assert not exists (select 1 from jsonb_array_elements(v -> 'team' -> 'players') x where x ->> 'profileId' = m[1]::text),
    'matchday team: m1 skipped';
  update public.profiles set premium_ended_at = v_finish - interval '8 days' where id = m[1];

  -- Finished.
  update public.tournaments set status = 'finished', champion_team_id = v_big, finished_at = v_finish where id = v_t;
  v := tests.s10_json(v_viewer, format('select public.get_competition_awards(%L)', v_t));
  assert (v ->> 'finished')::boolean and (v ->> 'finishedAt')::timestamptz = v_finish, 'finished at finished_at';

  -- Golden Boot: m1 (6) skipped; m3 beats m2 on matches (2 v 3) and m4 on
  -- assists (2 v 1).
  assert jsonb_array_length(v -> 'goldenBoot' -> 'winners') = 1
         and v -> 'goldenBoot' -> 'winners' -> 0 ->> 'profileId' = m[3]::text, 'Golden Boot: m3: ' || (v -> 'goldenBoot')::text;
  assert (v -> 'goldenBoot' -> 'winners' -> 0 ->> 'goals')::integer = 4
         and (v -> 'goldenBoot' -> 'winners' -> 0 ->> 'matches')::integer = 2
         and v -> 'goldenBoot' -> 'winners' -> 0 ->> 'teamId' = v_big::text, 'with goals, matches and team';
  select array_agg(x ->> 'profileId' order by ord) into v_ids
  from jsonb_array_elements(v -> 'goldenBoot' -> 'list') with ordinality l(x, ord);
  assert v_ids = array[m[1], m[3], m[4], m[2]]::text[], 'the scorers in order: ' || (v -> 'goldenBoot' -> 'list')::text;
  assert not (v -> 'goldenBoot' -> 'list' -> 0 ->> 'eligible')::boolean
         and (v -> 'goldenBoot' -> 'list' -> 0 ->> 'rank')::integer = 1
         and (v -> 'goldenBoot' -> 'list' -> 1 ->> 'eligible')::boolean, 'm1 listed, greyed';
  assert (select array_agg((x ->> 'rank')::integer order by ord)
          from jsonb_array_elements(v -> 'goldenBoot' -> 'list') with ordinality l(x, ord)) = array[1, 2, 3, 4],
    'ranks';
  assert v -> 'goldenBoot' -> 'wouldHaveWon' = jsonb_build_array(m[1]), 'm1 would have won';

  -- Player of the tournament: m1's 9.0 is skipped; m2 (8.0 over 3) wins;
  -- m3 and m4 have only 2 matches.
  assert v -> 'player' ->> 'profileId' = m[2]::text, 'Player of the tournament: m2: ' || (v -> 'player')::text;
  assert v -> 'playerList' -> 0 ->> 'profileId' = m[1]::text and not (v -> 'playerList' -> 0 ->> 'eligible')::boolean
         and v -> 'playerList' -> 1 ->> 'profileId' = m[2]::text and (v -> 'playerList' -> 1 ->> 'eligible')::boolean,
         'the list keeps m1 greyed: ' || (v -> 'playerList')::text;
  assert v -> 'playerWouldHaveWon' = jsonb_build_array(m[1]), 'm1 would have won it';

  -- Team of the tournament: m1 skipped, the next best (m6) fills his place.
  select array_agg(x ->> 'profileId' order by x ->> 'profileId') into v_ids
  from jsonb_array_elements(v -> 'team' -> 'players') x;
  assert v_ids = (select array_agg(u::text order by u::text) from unnest(m[2:6]) u),
    'Team of the tournament: m2 to m6: ' || (v -> 'team' -> 'players')::text;
  assert jsonb_array_length(v -> 'teamSkipped') = 1 and v -> 'teamSkipped' -> 0 ->> 'profileId' = m[1]::text
         and not (v -> 'teamSkipped' -> 0 ->> 'eligible')::boolean, 'm1 in teamSkipped';

  -- The grace: Premium that ended 3 days before the finish still counts.
  update public.profiles set premium_ended_at = v_finish - interval '3 days' where id = m[1];
  v := tests.s10_json(v_viewer, format('select public.get_competition_awards(%L)', v_t));
  assert v -> 'goldenBoot' -> 'winners' -> 0 ->> 'profileId' = m[1]::text, '3 days before: m1 wins the Golden Boot';
  assert v -> 'player' ->> 'profileId' = m[1]::text, 'and Player of the tournament';
  assert v -> 'goldenBoot' -> 'wouldHaveWon' = '[]'::jsonb and v -> 'playerWouldHaveWon' = '[]'::jsonb, 'nobody skipped';
  update public.profiles set premium_ended_at = v_finish - interval '8 days' where id = m[1];

  -- EFEK: the same rule.
  update public.tournaments set efek = true where id = v_t;
  v := tests.s10_json(v_viewer, format('select public.get_competition_awards(%L)', v_t));
  assert v -> 'goldenBoot' -> 'winners' -> 0 ->> 'profileId' = m[3]::text and v -> 'player' ->> 'profileId' = m[2]::text,
    'EFEK: m1 skipped too';
  update public.tournaments set efek = false where id = v_t;

  -- Level on goals, matches and assists: m3 and m4 share it.
  update public.match_assists set assists = 2 where match_id = v_matches[1] and player_id = tests.player_id(v_matches[1], m[4]);
  v := tests.s10_json(v_viewer, format('select public.get_competition_awards(%L)', v_t));
  select array_agg(x ->> 'profileId' order by x ->> 'profileId') into v_ids
  from jsonb_array_elements(v -> 'goldenBoot' -> 'winners') x;
  assert v_ids = (select array_agg(u::text order by u::text) from unnest(array[m[3], m[4]]) u),
    'shared Golden Boot: ' || (v -> 'goldenBoot' -> 'winners')::text;
  assert (select count(*) from jsonb_array_elements(v -> 'goldenBoot' -> 'list') x where (x ->> 'rank')::integer = 2) = 2,
    'both rank 2';

  -- Blocked either way: left out of the lists, the winners stay.
  insert into public.blocked_users (blocker_id, blocked_id) values (v_viewer, m[2]);
  v := tests.s10_json(v_viewer, format('select public.get_competition_awards(%L)', v_t));
  assert v -> 'player' ->> 'profileId' = m[2]::text, 'the winner is the same for everyone';
  assert not exists (select 1 from jsonb_array_elements(v -> 'playerList') x where x ->> 'profileId' = m[2]::text)
         and not exists (select 1 from jsonb_array_elements(v -> 'goldenBoot' -> 'list') x where x ->> 'profileId' = m[2]::text),
         'blocked player left out of the lists';

  -- Signed out: refused. The helpers are internal.
  perform tests.act_as_anon();
  v_error := tests.error_of(format('select public.get_competition_awards(%L)', v_t));
  perform tests.act_as_postgres();
  assert v_error like 'permission denied%', 'anon refused, got ' || coalesce(v_error, 'no error');
  perform tests.set_claims('authenticated', null);
  v_error := tests.error_of(format('select public.get_competition_awards(%L)', v_t));
  perform tests.act_as_postgres();
  assert v_error = 'not_authenticated', 'no user, got ' || coalesce(v_error, 'no error');
  assert not has_function_privilege('authenticated', 'public.competition_award_finish(uuid)', 'execute')
         and not has_function_privilege('authenticated', 'public.competition_award_eligible(uuid, timestamptz)', 'execute')
         and not has_function_privilege('authenticated', 'public.competition_award_rows(uuid)', 'execute')
         and has_function_privilege('service_role', 'public.competition_award_eligible(uuid, timestamptz)', 'execute'),
    'internal helpers: service_role only';
end $$;

rollback;

-- The back-fill: a tournament already finished gets its last confirmed
-- match's kickoff, or updated_at with no match. (The migration's statement,
-- run again on seeded rows.)
begin;

do $$
declare
  v_admin uuid := tests.s10a_admin('awards-p-fill-admin@futty.test');
  v_t uuid := tests.s10a_tournament(v_admin, true, now() + interval '3 days');
  v_empty uuid := tests.s10a_tournament(v_admin, true, now() + interval '3 days');
  v_teams uuid[];
  v_fixtures uuid[];
  v_last timestamptz := date_trunc('minute', now()) - interval '2 days';
  v_match uuid;
begin
  v_teams := tests.s10a_fill(v_t);
  update public.tournaments set entry_fee_cents = 0 where id = v_t;
  perform tests.s10b_deadline(v_t);
  assert tests.s10a_set_groups(v_admin, v_t, v_teams) is null, 'groups set';
  -- Games played over the past days: kickoffs come after the deadline.
  update public.tournaments set registration_deadline = now() - interval '30 days' where id = v_t;
  select array_agg(id order by slot) into v_fixtures
  from public.tournament_fixtures where tournament_id = v_t and home_team_id is not null and away_team_id is not null;
  v_match := tests.s10a_time(v_admin, v_fixtures[1], v_last - interval '5 days');
  update public.matches set status = 'confirmed', side_a_score = 1, side_b_score = 0, confirmed_via = 'agreed',
                            confirmed_at = now() where id = v_match;
  v_match := tests.s10a_time(v_admin, v_fixtures[2], v_last);
  update public.matches set status = 'confirmed', side_a_score = 1, side_b_score = 0, confirmed_via = 'agreed',
                            confirmed_at = now() where id = v_match;
  v_match := tests.s10a_time(v_admin, v_fixtures[3], v_last + interval '1 day');  -- not confirmed: ignored

  update public.tournaments set status = 'finished', finished_at = null, updated_at = '2026-12-01 10:00+00'
  where id in (v_t, v_empty);

  update public.tournaments t
  set finished_at = coalesce(
    (select max(m.kickoff_at)
     from public.tournament_fixtures f
     join public.matches m on m.tournament_fixture_id = f.id
     where f.tournament_id = t.id and m.status = 'confirmed'),
    t.updated_at)
  where t.status = 'finished' and t.finished_at is null;

  assert (select finished_at from public.tournaments where id = v_t) = v_last, 'the last confirmed match';
  assert (select finished_at from public.tournaments where id = v_empty) = '2026-12-01 10:00+00', 'no match: updated_at';
end $$;

rollback;

-- A cancelled tournament keeps finished_at null and gets no awards
-- (Panos, 11 December).
begin;

do $$
declare
  v_admin uuid := tests.s10a_admin('awards-p-cancel-admin@futty.test');
  v_t uuid := tests.s10a_tournament(v_admin, true, now() + interval '3 days');
  v_viewer uuid := tests.create_user('awards-p-cancel-viewer@futty.test');
  v jsonb;
  v_error text;
begin
  v_error := tests.error_as(v_admin, format('select public.admin_cancel_tournament(%L)', v_t));
  assert v_error is null, 'cancelled, got ' || coalesce(v_error, '');
  assert (select status = 'cancelled' and finished_at is null from public.tournaments where id = v_t),
    'cancelled: no finished_at';
  -- Even a stray finished_at on a cancelled tournament gives no finish.
  update public.tournaments set finished_at = now() where id = v_t;
  v := tests.s10_json(v_viewer, format('select public.get_competition_awards(%L)', v_t));
  assert not (v ->> 'finished')::boolean and v -> 'goldenBoot' = 'null'::jsonb and v -> 'player' = 'null'::jsonb,
    'cancelled: no awards: ' || v::text;
end $$;

rollback;
