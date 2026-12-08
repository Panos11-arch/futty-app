-- Premium follow-ups to match_premium_leagues (migration
-- match_premium_followups; match-record.md 1q item 7):
--   1. A tournament_not_premium alert is due for the founders' email
--      (urgent_report_alerts_due) once, naming the tournament, fixture, match
--      and short side, and not after urgent_report_alert_emailed (Panos,
--      7 December). A minor_report alert reads as before.
--   2. competition_premium_tick's kickoff loop looks only at matches that
--      kicked off within app_rules.premium_kickoff_window_hours (6) before
--      p_now (Panos, 8 December): just inside is handled, just outside is left
--      alone, for a tournament and for a league; changing the rule changes
--      what the tick picks up, and the change is kept in app_rules_history.
--   3. Grants.
begin;

-- The rule went live a month ago here (the migration that added it sets it
-- to when it ran, which in a fresh test database is moments ago).
update public.app_rules set premium_competition_from = now() - interval '30 days';

-- p_profile's Premium ended p_ago before now (is_premium false first).
create function tests.pf_lapse(p_profile uuid, p_ago interval)
returns void
language sql
as $$
  update public.profiles set is_premium = false where id = p_profile;
  update public.profiles set premium_ended_at = now() - p_ago where id = p_profile;
$$;

-- p_match kicked off p_ago before now.
create function tests.pf_kicked_off(p_match uuid, p_ago interval)
returns void
language sql
as $$
  update public.matches
  set kickoff_at = now() - p_ago, ends_at = now() - p_ago + interval '50 minutes',
      result_deadline_at = now() - p_ago + interval '1 day'
  where id = p_match;
$$;

create function tests.pf_alerted(p_match uuid)
returns boolean
language sql
stable
as $$
  select exists (select 1 from public.admin_alerts
                 where kind = 'tournament_not_premium' and details ->> 'match_id' = p_match::text);
$$;

-- ---- 1. The email queue ------------------------------------------------------------------------------

do $$
declare
  v_admin uuid := tests.s10a_admin('pf-1-admin@futty.test');
  v_t uuid := tests.s10a_tournament(v_admin);
  v_teams uuid[] := tests.s10a_groups(v_admin, v_t);
  v_fixture uuid := tests.s10a_fixture(v_t, v_teams[1], v_teams[2]);
  v_match uuid := tests.s10a_time(v_admin, v_fixture, now() + interval '2 days');
  v_short_label text := (select label from public.match_sides where match_id = v_match and team_id = v_teams[1]);
  v_report uuid := gen_random_uuid();
  v_minor uuid;
  v_alert uuid;
  r record;
begin
  perform tests.pf_lapse((tests.s10a_members(v_teams[1]))[2], interval '8 days');
  perform tests.pf_kicked_off(v_match, interval '1 minute');
  perform public.competition_premium_tick(now());
  select id into v_alert from public.admin_alerts
  where kind = 'tournament_not_premium' and details ->> 'match_id' = v_match::text;
  assert v_alert is not null, 'the tick raised the alert';

  insert into public.admin_alerts (kind, details)
  values ('minor_report', jsonb_build_object('report_id', v_report, 'context', 'player'))
  returning id into v_minor;

  perform tests.act_as_service_role();
  assert (select count(*) from public.urgent_report_alerts_due() d where d.alert_id = v_alert) = 1, 'due once';
  select * into r from public.urgent_report_alerts_due() d where d.alert_id = v_alert;
  assert r.kind = 'tournament_not_premium', 'kind: ' || coalesce(r.kind, 'null');
  assert r.tournament_id = v_t and r.tournament_name = 'S10A Cup', 'the tournament';
  assert r.fixture_id = v_fixture and r.stage = 'group', 'the fixture';
  assert r.match_id = v_match, 'the match';
  assert r.short_sides = array[v_short_label], 'the short side: ' || coalesce(r.short_sides::text, 'null');
  assert r.report_id is null and r.context is null, 'no report';

  -- A minor report reads as before.
  select * into r from public.urgent_report_alerts_due() d where d.alert_id = v_minor;
  assert r.kind = 'minor_report' and r.report_id = v_report and r.context = 'player', 'the minor report';
  assert r.tournament_id is null and r.tournament_name is null and r.fixture_id is null and r.stage is null
         and r.match_id is null and r.short_sides is null, 'no tournament fields on a minor report';

  perform public.urgent_report_alert_emailed(v_alert);
  perform public.urgent_report_alert_emailed(v_minor);
  assert not exists (select 1 from public.urgent_report_alerts_due() d where d.alert_id in (v_alert, v_minor)),
    'emailed alerts are not due again';
  perform tests.act_as_postgres();
  assert (select emailed_at from public.admin_alerts where id = v_alert) is not null, 'marked emailed';

  -- The tick doesn't raise it again, so it isn't emailed again.
  perform public.competition_premium_tick(now());
  assert (select count(*) from public.admin_alerts
          where kind = 'tournament_not_premium' and details ->> 'match_id' = v_match::text) = 1, 'one alert';
end $$;

-- ---- 2. The window: tournaments ----------------------------------------------------------------------

do $$
declare
  v_admin uuid := tests.s10a_admin('pf-2t-admin@futty.test');
  v_t uuid := tests.s10a_tournament(v_admin);
  v_teams uuid[] := tests.s10a_groups(v_admin, v_t);
  v_inside uuid := tests.s10a_time(v_admin, tests.s10a_fixture(v_t, v_teams[1], v_teams[2]), now() + interval '2 days');
  v_edge uuid := tests.s10a_time(v_admin, tests.s10a_fixture(v_t, v_teams[5], v_teams[6]), now() + interval '2 days');
  v_outside uuid := tests.s10a_time(v_admin, tests.s10a_fixture(v_t, v_teams[9], v_teams[10]), now() + interval '2 days');
  v_history integer := (select count(*) from public.app_rules_history);
  v jsonb;
begin
  assert (select premium_kickoff_window_hours from public.app_rules) = 6, 'six hours (Panos, 8 December)';
  perform tests.pf_lapse((tests.s10a_members(v_teams[1]))[2], interval '8 days');
  perform tests.pf_lapse((tests.s10a_members(v_teams[5]))[2], interval '8 days');
  perform tests.pf_lapse((tests.s10a_members(v_teams[9]))[2], interval '8 days');
  perform tests.pf_kicked_off(v_inside, interval '5 hours 59 minutes');
  perform tests.pf_kicked_off(v_edge, interval '6 hours');
  perform tests.pf_kicked_off(v_outside, interval '6 hours 1 minute');

  v := public.competition_premium_tick(now());
  assert (v ->> 'alerted')::integer = 2, 'two alerts, got ' || v::text;
  assert tests.pf_alerted(v_inside), 'just inside: alerted';
  assert tests.pf_alerted(v_edge), 'exactly six hours: alerted';
  assert not tests.pf_alerted(v_outside), 'just outside: left alone';
  assert tests.notified(tests.s10a_captain(v_teams[9]), 'competition_not_premium') = 0, 'just outside: nobody told';

  -- Changing the rule changes what the tick picks up, and it's kept.
  update public.app_rules set premium_kickoff_window_hours = 7;
  assert (select count(*) from public.app_rules_history) = v_history + 1, 'the change is in app_rules_history';
  assert (select (new_rules ->> 'premium_kickoff_window_hours')::integer from public.app_rules_history
          order by id desc limit 1) = 7, 'with the new value';
  v := public.competition_premium_tick(now());
  assert (v ->> 'alerted')::integer = 1, 'seven hours: the third, got ' || v::text;
  assert tests.pf_alerted(v_outside), 'now inside';

  -- Never before premium_competition_from, whatever the window.
  update public.app_rules set premium_kickoff_window_hours = 48,
                              premium_competition_from = now() - interval '1 hour';
  perform tests.pf_lapse((tests.s10a_members(v_teams[13]))[2], interval '8 days');
  v_inside := tests.s10a_time(v_admin, tests.s10a_fixture(v_t, v_teams[13], v_teams[14]), now() + interval '2 days');
  perform tests.pf_kicked_off(v_inside, interval '2 hours');
  v := public.competition_premium_tick(now());
  assert not tests.pf_alerted(v_inside), 'kicked off before the rule went live: nothing';

  update public.app_rules set premium_kickoff_window_hours = 6,
                              premium_competition_from = now() - interval '30 days';
end $$;

-- ---- 2. The window: leagues --------------------------------------------------------------------------

do $$
declare
  s uuid[] := array[tests.create_user('pf-2l-s1@futty.test'), tests.create_user('pf-2l-s2@futty.test'),
                    tests.create_user('pf-2l-s3@futty.test'), tests.create_user('pf-2l-s4@futty.test'),
                    tests.create_user('pf-2l-s5@futty.test')];
  x uuid[] := array[tests.create_user('pf-2l-x1@futty.test'), tests.create_user('pf-2l-x2@futty.test'),
                    tests.create_user('pf-2l-x3@futty.test'), tests.create_user('pf-2l-x4@futty.test'),
                    tests.create_user('pf-2l-x5@futty.test')];
  y uuid[] := array[tests.create_user('pf-2l-y1@futty.test'), tests.create_user('pf-2l-y2@futty.test'),
                    tests.create_user('pf-2l-y3@futty.test'), tests.create_user('pf-2l-y4@futty.test'),
                    tests.create_user('pf-2l-y5@futty.test')];
  t_s uuid := tests.s10_team('PF Short', s[1], s[2:5]);
  t_x uuid := tests.s10_team('PF Inside', x[1], x[2:5]);
  t_y uuid := tests.s10_team('PF Outside', y[1], y[2:5]);
  v_season uuid := tests.s10_season(tests.s10_league(), array[t_s, t_x, t_y]);
  v_inside uuid := tests.s10_schedule(tests.s10_fixture(v_season, t_s, t_x), now() + interval '2 days');
  v_outside uuid := tests.s10_schedule(tests.s10_fixture(v_season, t_s, t_y), now() + interval '3 days');
  v jsonb;
begin
  perform tests.pf_lapse(s[5], interval '8 days');
  perform tests.pf_kicked_off(v_inside, interval '5 hours 59 minutes');
  perform tests.pf_kicked_off(v_outside, interval '6 hours 1 minute');

  v := public.competition_premium_tick(now());
  assert (v ->> 'forfeited')::integer = 1, 'one forfeit, got ' || v::text;
  assert (select (status, forfeit_reason) from public.matches where id = v_inside)
         = ('confirmed'::text, 'not_premium'::text), 'just inside: a forfeit';
  assert (select (status, forfeit_side) from public.matches where id = v_outside)
         = ('scheduled'::text, null::text), 'just outside: left alone';
  assert tests.notified(y[1], 'competition_not_premium') = 0, 'just outside: nobody told';
end $$;

-- ---- 3. Grants ---------------------------------------------------------------------------------------

do $$
declare
  p text;
begin
  foreach p in array array['urgent_report_alerts_due()', 'urgent_report_alert_emailed(uuid)',
                           'competition_premium_tick(timestamptz)'] loop
    assert not has_function_privilege('authenticated', 'public.' || p, 'execute'), p || ': not for players';
    assert not has_function_privilege('anon', 'public.' || p, 'execute'), p || ': not for anon';
    assert has_function_privilege('service_role', 'public.' || p, 'execute'), p || ': service_role';
  end loop;
  assert (select count(*) from pg_proc where proname = 'urgent_report_alerts_due'
          and pronamespace = 'public'::regnamespace) = 1, 'no overload';
end $$;

rollback;
