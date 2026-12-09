-- N4c-1c: the match result notifications keep today's English in title and
-- body, and add the values their words are built from plus the marker
-- "words": "values" (the inbox and pushes build them in the reader's
-- language: _shared/notification-text.ts, lib/notification-words.ts).
--   1. match_result_submitted from log_match_result (variant log), then a
--      mismatch (tries_left, max_tries), then the agreed score
--      (match_result_confirmed with the score's values).
--   2. Three mismatches: match_result_disputed, variant no_match.
--   3. The old submit / respond pair (service_role only since S13B, still
--      re-created): variant check; confirmed; disputed, variant rejected.
--   4. admin_set_groups: a team still waiting is told it's not in, with the
--      tournament's name as a value.
--   5. match_notify's new p_values is optional: seven arguments by position
--      bind as before, with no values. It and the value helpers stay internal.
-- Score correction (variant corrected) and the score check are checked
-- beside their English in match-s13b-7-score-correction and
-- match-s13b-8-playtomic-levels.
begin;

-- p_user's notification of p_type for p_match (the only one).
create function tests.n4c1c_note(p_user uuid, p_type text, p_match uuid)
returns public.notifications
language sql
as $$
  select * from public.notifications
  where profile_id = p_user and type = p_type and data ->> 'matchId' = p_match::text
  order by created_at desc, id desc limit 1;
$$;

-- As p_user (auth.uid()) with the connection's own role: the old pair is
-- revoked from authenticated.
create function tests.n4c1c_as_owner(p_user uuid)
returns void
language plpgsql
as $$
begin
  perform tests.act_as(p_user);
  perform set_config('role', 'none', true);
end;
$$;

-- p_cap logs p_a:p_b, his side's goals all to p_scorer (as match-s13b-3-mismatch).
create function tests.n4c1c_log(p_cap uuid, p_match uuid, p_side text, p_scorer uuid, p_a integer, p_b integer)
returns jsonb
language sql
as $f$
  select tests.s13b_log(p_cap, p_match, p_a, p_b,
    jsonb_build_object(p_side, tests.s13b_side(p_match, array[p_scorer], array[case p_side when 'a' then p_a else p_b end])));
$f$;

-- ---- 1. log, mismatch, agreed --------------------------------------------------------------------------------------

do $$
declare
  s record := tests.s13b_match(5, 5, false);
  n public.notifications;
begin
  perform tests.n4c1c_log(s.cap_a, s.match, 'a', s.a[2], 4, 1);
  n := tests.n4c1c_note(s.cap_b, 'match_result_submitted', s.match);
  assert n.title = 'Log the score' and n.body = 'The other captain logged the score. Add yours.',
    format('English unchanged: %s / %s', n.title, n.body);
  assert n.data = jsonb_build_object('matchId', s.match, 'words', 'values', 'variant', 'log'), format('log: %s', n.data);

  perform tests.n4c1c_log(s.cap_b, s.match, 'b', s.b[2], 5, 1);
  n := tests.n4c1c_note(s.cap_a, 'match_score_mismatch', s.match);
  assert n.title = 'Scores don''t match' and n.body = 'Check the score with the other captain. 2 of 3 tries left.',
    format('English unchanged: %s / %s', n.title, n.body);
  assert n.data = jsonb_build_object('matchId', s.match, 'words', 'values', 'tries_left', 2, 'max_tries', 3),
    format('mismatch: %s', n.data);
  assert (select count(*) from public.notifications where type = 'match_score_mismatch' and data ->> 'matchId' = s.match::text) = 2,
    'both captains, as before';

  perform tests.n4c1c_log(s.cap_a, s.match, 'a', s.a[2], 5, 1);
  n := tests.n4c1c_note(s.b[2], 'match_result_confirmed', s.match);
  assert n.title = 'Result confirmed' and n.body = 'Bibs 5–1 Non-bibs', format('English unchanged: %s / %s', n.title, n.body);
  assert n.data = jsonb_build_object('matchId', s.match, 'words', 'values', 'side_a', 'Bibs', 'score_a', 5,
                                     'score_b', 1, 'side_b', 'Non-bibs'), format('confirmed: %s', n.data);
  assert tests.n4c1c_note(s.cap_a, 'match_result_confirmed', s.match) is null, 'not the captain who logged it, as before';
end $$;

-- ---- 2. Three mismatches: disputed ---------------------------------------------------------------------------------

do $$
declare
  s record := tests.s13b_match(5, 5, false);
  n public.notifications;
begin
  perform tests.n4c1c_log(s.cap_a, s.match, 'a', s.a[2], 1, 0);
  perform tests.n4c1c_log(s.cap_b, s.match, 'b', s.b[2], 0, 1);
  perform tests.n4c1c_log(s.cap_b, s.match, 'b', s.b[2], 0, 2);
  -- Both tries share now() (one transaction): pick each by its count.
  assert (select array_agg(body || ' ' || (data ->> 'tries_left') order by data ->> 'tries_left')
          from public.notifications where profile_id = s.cap_a and type = 'match_score_mismatch')
         = array['Check the score with the other captain. 1 of 3 tries left. 1',
                 'Check the score with the other captain. 2 of 3 tries left. 2'],
    'one try left, then the English and the value agree';
  perform tests.n4c1c_log(s.cap_b, s.match, 'b', s.b[2], 0, 3);
  assert (select status from public.matches where id = s.match) = 'disputed', 'disputed';
  n := tests.n4c1c_note(s.a[2], 'match_result_disputed', s.match);
  assert n.title = 'Result disputed' and n.body = 'The captains'' scores didn''t match. The match won''t count.',
    format('English unchanged: %s / %s', n.title, n.body);
  assert n.data = jsonb_build_object('matchId', s.match, 'words', 'values', 'variant', 'no_match'), format('no_match: %s', n.data);
end $$;

-- ---- 3. The old submit / respond pair ------------------------------------------------------------------------------

do $$
declare
  s record := tests.s13b_match(5, 5, false);
  t record := tests.s13b_match(5, 5, false);
  n public.notifications;
begin
  perform tests.n4c1c_as_owner(s.cap_a);
  perform public.submit_match_result(s.match, 3, 2);
  perform tests.act_as_postgres();
  n := tests.n4c1c_note(s.cap_b, 'match_result_submitted', s.match);
  assert n.title = 'Check the score' and n.body = 'Bibs 3–2 Non-bibs. Accept or reject it in the match.',
    format('English unchanged: %s / %s', n.title, n.body);
  assert n.data = jsonb_build_object('matchId', s.match, 'words', 'values', 'variant', 'check', 'side_a', 'Bibs',
                                     'score_a', 3, 'score_b', 2, 'side_b', 'Non-bibs'), format('check: %s', n.data);

  perform tests.n4c1c_as_owner(s.cap_b);
  perform public.respond_to_match_result(s.match, true);
  perform tests.act_as_postgres();
  n := tests.n4c1c_note(s.cap_a, 'match_result_confirmed', s.match);
  assert n.title = 'Result confirmed' and n.body = 'Bibs 3–2 Non-bibs', format('English unchanged: %s', n.body);
  assert n.data = jsonb_build_object('matchId', s.match, 'words', 'values', 'side_a', 'Bibs', 'score_a', 3,
                                     'score_b', 2, 'side_b', 'Non-bibs'), format('confirmed: %s', n.data);

  perform tests.n4c1c_as_owner(t.cap_a);
  perform public.submit_match_result(t.match, 0, 0);
  perform tests.n4c1c_as_owner(t.cap_b);
  perform public.respond_to_match_result(t.match, false);
  perform tests.act_as_postgres();
  n := tests.n4c1c_note(t.cap_a, 'match_result_disputed', t.match);
  assert n.title = 'Result disputed' and n.body = 'Bibs 0–0 Non-bibs was rejected. The match won''t count.',
    format('English unchanged: %s', n.body);
  assert n.data = jsonb_build_object('matchId', t.match, 'words', 'values', 'variant', 'rejected', 'side_a', 'Bibs',
                                     'score_a', 0, 'score_b', 0, 'side_b', 'Non-bibs'), format('rejected: %s', n.data);
end $$;

-- ---- 4. admin_set_groups tells the teams still waiting -------------------------------------------------------------
-- (The other tournament writers are checked beside their English in
-- pay-s10b-1-open, pay-s10b-4-deadline and pay-s10b-5-refunds.)

do $$
declare
  v_admin uuid := tests.s10a_admin('n4c1c-admin@futty.test');
  v_t uuid := tests.s10b_tournament(v_admin, 0, now() + interval '2 days');
  v_teams uuid[] := tests.s10a_fill(v_t);
  v_wait uuid := tests.s10a_team('N4c Waiting');
  v_error text;
  n public.notifications;
begin
  -- The deadline releases waiting teams; one still waiting when the groups
  -- are set (put there directly) is told by admin_set_groups.
  perform tests.s10b_deadline(v_t);
  insert into public.tournament_teams (tournament_id, team_id, kit_colour, place) values (v_t, v_wait, 'kitRed', 'waiting');
  insert into public.tournament_squads (tournament_id, team_id, profile_id)
  select v_t, v_wait, x from unnest(tests.s10a_members(v_wait)) x;
  v_error := tests.s10a_set_groups(v_admin, v_t, v_teams);
  assert v_error is null, 'groups set, got ' || coalesce(v_error, '');
  select * into n from public.notifications
  where type = 'tournament_team_released' and profile_id = tests.s10a_captain(v_wait);
  assert n.title = 'Not in the tournament' and n.body = 'S10B Cup', format('English unchanged: %s / %s', n.title, n.body);
  assert n.data = jsonb_build_object('tournamentId', v_t, 'reason', 'no_spot', 'words', 'values', 'tournament', 'S10B Cup'),
    format('values: %s', n.data);
  assert (select count(*) from public.notifications where type = 'tournament_team_released'
          and profile_id = any (tests.s10a_members(v_wait))) = 5, 'the whole squad, as before';
end $$;

-- ---- 5. match_notify without values --------------------------------------------------------------------------------

do $$
declare
  s record := tests.s13b_match(1, 1, false);
  n public.notifications;
begin
  perform public.match_notify(s.match, 'match_result_confirmed', 'T', 'B', array['a'], false, null);
  n := tests.n4c1c_note(s.cap_a, 'match_result_confirmed', s.match);
  assert n.title = 'T' and n.body = 'B' and n.data = jsonb_build_object('matchId', s.match), format('as before: %s', n.data);
  assert not has_function_privilege('authenticated', 'public.match_notify(uuid, text, text, text, text[], boolean, uuid, jsonb)', 'execute')
     and not has_function_privilege('anon', 'public.match_notify(uuid, text, text, text, text[], boolean, uuid, jsonb)', 'execute')
     and has_function_privilege('service_role', 'public.match_notify(uuid, text, text, text, text[], boolean, uuid, jsonb)', 'execute'),
    'still internal';
  assert not has_function_privilege('authenticated', 'public.match_score_values(uuid, integer, integer)', 'execute')
     and not has_function_privilege('authenticated', 'public.match_roster_values(uuid)', 'execute'),
    'the value helpers are internal';
  assert (select count(*) from pg_proc where proname = 'match_notify') = 1, 'no overload';
end $$;

rollback;
