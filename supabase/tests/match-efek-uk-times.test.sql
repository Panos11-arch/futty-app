-- Android bug hunt 12 Dec (bug 11, Panos): an EFEK tournament's match shows
-- its times in UK time (Europe/London) with " UK time" in the notifications
-- that show a time: the 24-hour and 2-hour reminders, a followed team's
-- match and the man-of-the-match vote. The day word (today / tomorrow) and
-- "tonight" follow the UK day too (Anghelo, 12 December); the data adds
-- time_clock (the instant) and efek: true. Every other match is unchanged.
--   1. match_day_word_tz: the day word in another zone; a new name, so
--      match_day_word is still the only one of its name (no overload).
--   2. 23:30 UK on 28 March is 01:30 Cyprus on the 29th: "today … UK time".
--   3. Across the clock changes (29 March, 25 October): the UK clock.
--   4. A followed team's EFEK match: "today" before 18:00 UK time.
--   5. The man-of-the-match vote closes at 00:30 UK time.
--   6. Grants: both new functions are service_role only.
begin;

-- A Cyprus wall-clock time as an instant.
create function tests.eu_cy(p_local timestamp)
returns timestamptz
language sql
immutable
as $$
  select p_local at time zone 'Asia/Nicosia';
$$;

-- A UK wall-clock time as an instant.
create function tests.eu_uk(p_local timestamp)
returns timestamptz
language sql
immutable
as $$
  select p_local at time zone 'Europe/London';
$$;

-- The EFEK tournament (as Panos creates it), once.
create function tests.eu_efek()
returns uuid
language plpgsql
as $$
declare
  v uuid := (select id from public.tournaments where efek limit 1);
  v_admin uuid;
begin
  if v is not null then
    return v;
  end if;
  v_admin := tests.s10a_admin(format('eu-admin-%s@futty.test', left(gen_random_uuid()::text, 8)));
  perform tests.act_as(v_admin);
  v := public.admin_create_tournament(jsonb_build_object(
    'name', 'EFEK tournament', 'area', 'UK universities', 'country', 'GB', 'format', '11-a-side',
    'maxTeams', null, 'squadSubs', 7, 'entryFeeCents', 0, 'matchMinutes', 60, 'efek', true));
  perform tests.act_as_postgres();
  return v;
end;
$$;

-- p_match becomes an EFEK tournament fixture's match.
create function tests.eu_make_efek(p_match uuid)
returns void
language plpgsql
as $$
declare
  v_fixture uuid;
begin
  insert into public.tournament_fixtures (tournament_id, stage, group_letter, slot)
  values (tests.eu_efek(), 'group', 'A', 'eu-' || left(gen_random_uuid()::text, 8))
  returning id into v_fixture;
  update public.matches set tournament_fixture_id = v_fixture where id = p_match;
end;
$$;

-- A scheduled pickup at a venue with two players in, made 3 days before
-- kickoff; EFEK when p_efek.
create function tests.eu_match(p_kickoff timestamptz, p_efek boolean, out match_id uuid, out p1 uuid,
                               out venue_name text)
language plpgsql
as $$
declare
  v_venue uuid := tests.create_venue();
begin
  match_id := tests.form_match(p_kickoff, 'scheduled', p_venue => v_venue);
  update public.matches set created_at = p_kickoff - interval '3 days' where id = match_id;
  p1 := tests.create_user(format('eu-p1-%s@futty.test', left(gen_random_uuid()::text, 8)));
  perform tests.form_player(match_id, p1, 'a', true, false);
  perform tests.form_player(match_id, tests.create_user(format('eu-p2-%s@futty.test', left(gen_random_uuid()::text, 8))),
                            'b', true, false);
  venue_name := (select name from public.venues where id = v_venue);
  if p_efek then
    perform tests.eu_make_efek(match_id);
  end if;
end;
$$;

-- 1. The day word in a zone, and no overload.
do $$
declare
  k timestamptz := tests.eu_uk('2026-03-28 23:30');
  v_now timestamptz := tests.eu_uk('2026-03-28 12:00');
begin
  assert k = tests.eu_cy('2026-03-29 01:30'), '23:30 UK is 01:30 Cyprus the next day';
  assert public.match_day_word_tz(k, v_now, 'Europe/London') = 'today', 'UK: today';
  assert public.match_day_word_tz(k, v_now, 'Asia/Nicosia') = 'tomorrow', 'Cyprus: tomorrow';
  assert public.match_day_word(k, v_now) = 'tomorrow', 'match_day_word is Cyprus, unchanged';
  assert public.match_day_word_tz(k + interval '2 days', v_now, 'Europe/London') = 'Monday', 'another day: its name';
  assert (select count(*) from pg_proc where proname = 'match_day_word' and pronamespace = 'public'::regnamespace) = 1,
    'match_day_word: one function, no overload';
  assert pg_get_function_identity_arguments('public.match_day_word'::regproc) = 'p_at timestamp with time zone, p_now timestamp with time zone',
    'match_day_word keeps its arguments';
  assert (select count(*) from pg_proc where proname = 'match_day_word_tz' and pronamespace = 'public'::regnamespace) = 1,
    'match_day_word_tz: one function';
end $$;

-- 2. The 24-hour reminder, first sent 10 hours before a 23:30 UK kickoff
-- (01:30 Cyprus on the 29th): today in the UK, tomorrow in Cyprus. The
-- non-EFEK match at the same instant is unchanged (Cyprus time).
do $$
declare
  k timestamptz := tests.eu_uk('2026-03-28 23:30');
  e record := tests.eu_match(tests.eu_uk('2026-03-28 23:30'), true);
  n record := tests.eu_match(tests.eu_uk('2026-03-28 23:30'), false);
  v_n public.notifications;
begin
  assert public.match_is_efek(e.match_id) and not public.match_is_efek(n.match_id), 'match_is_efek';
  assert not public.match_is_efek(gen_random_uuid()), 'no match: not EFEK';
  perform tests.reminders_at(k - interval '10 hours');

  v_n := tests.last_notification(e.p1, 'match_reminder_24h');
  assert v_n.title = 'Game today' and v_n.body = e.venue_name || ', today at 23:30 UK time. 2 in.',
    format('EFEK 24h text: %s / %s', v_n.title, v_n.body);
  assert v_n.data ->> 'variant' = 'today' and v_n.data ->> 'time' = '23:30', format('EFEK 24h values: %s', v_n.data);
  assert (v_n.data ->> 'time_clock')::timestamptz = k and (v_n.data -> 'efek') = 'true'::jsonb,
    format('EFEK 24h instant: %s', v_n.data);

  v_n := tests.last_notification(n.p1, 'match_reminder_24h');
  assert v_n.title = 'Game tomorrow' and v_n.body = n.venue_name || ', tomorrow at 01:30. 2 in.',
    format('Cyprus 24h text: %s / %s', v_n.title, v_n.body);
  assert not (v_n.data ? 'time_clock') and not (v_n.data ? 'efek'), format('Cyprus 24h: no new values: %s', v_n.data);

  -- The 2-hour one too.
  perform tests.reminders_at(k - interval '2 hours');
  v_n := tests.last_notification(e.p1, 'match_reminder_2h');
  assert v_n.body = e.venue_name || ' at 23:30 UK time. 2 in.', format('EFEK 2h text: %s', v_n.body);
  assert (v_n.data ->> 'time_clock')::timestamptz = k and (v_n.data -> 'efek') = 'true'::jsonb
         and v_n.data ->> 'time' = '23:30', format('EFEK 2h values: %s', v_n.data);
  v_n := tests.last_notification(n.p1, 'match_reminder_2h');
  assert v_n.body = n.venue_name || ' at 01:30. 2 in.' and not (v_n.data ? 'time_clock'),
    format('Cyprus 2h: %s / %s', v_n.body, v_n.data);
end $$;

-- 3. Across the clock changes: the same UTC hour is 18:00 UK on Saturday
-- 28 March (GMT) and 19:00 on Sunday 29 March (BST); 15:00 on Saturday 24
-- October (BST) and 14:00 on Sunday 25 October (GMT).
do $$
declare
  a record := tests.eu_match('2026-03-28 18:00+00', true);
  b record := tests.eu_match('2026-03-29 18:00+00', true);
  c record := tests.eu_match('2026-10-24 14:00+00', true);
  d record := tests.eu_match('2026-10-25 14:00+00', true);
  v_case record;
  v_n public.notifications;
begin
  for v_case in
    select * from (values (a.match_id, a.p1, a.venue_name, '18:00', '2026-03-28 18:00+00'::timestamptz),
                          (b.match_id, b.p1, b.venue_name, '19:00', '2026-03-29 18:00+00'::timestamptz),
                          (c.match_id, c.p1, c.venue_name, '15:00', '2026-10-24 14:00+00'::timestamptz),
                          (d.match_id, d.p1, d.venue_name, '14:00', '2026-10-25 14:00+00'::timestamptz))
      as t(match_id, p1, venue_name, uk, kickoff)
  loop
    perform tests.reminders_at(v_case.kickoff - interval '2 hours');
    v_n := tests.last_notification(v_case.p1, 'match_reminder_2h');
    assert v_n.body = v_case.venue_name || ' at ' || v_case.uk || ' UK time. 2 in.',
      format('%s: %s', v_case.kickoff, v_n.body);
    assert v_n.data ->> 'time' = v_case.uk, format('%s time value: %s', v_case.kickoff, v_n.data);
  end loop;
end $$;

-- 4. A followed team's EFEK match at 17:30 UK on 25 October (19:30
-- Cyprus): "today" in the UK, where Cyprus would say "tonight".
do $$
declare
  k timestamptz := '2026-10-25 17:30+00';
  v_home uuid := tests.create_team('EFEK Home FC');
  v_away uuid := tests.create_team('EFEK Away FC');
  v_plain_home uuid := tests.create_team('Plain Home FC');
  v_plain_away uuid := tests.create_team('Plain Away FC');
  fan uuid := tests.create_user('eu-fan@futty.test');
  plain_fan uuid := tests.create_user('eu-plain-fan@futty.test');
  v_match uuid := tests.form_match(k, 'scheduled', null, null, v_home, v_away);
  v_plain uuid := tests.form_match(k, 'scheduled', null, null, v_plain_home, v_plain_away);
  v_n public.notifications;
begin
  update public.matches set created_at = k - interval '3 days' where id in (v_match, v_plain);
  perform tests.eu_make_efek(v_match);
  perform tests.follow_team(fan, v_home);
  perform tests.follow_team(plain_fan, v_plain_home);
  perform tests.reminders_at(k - interval '2 hours');

  v_n := tests.last_notification(fan, 'followed_team_match');
  assert v_n.body = 'EFEK Home FC play EFEK Away FC today at 17:30 UK time.', format('EFEK followed: %s', v_n.body);
  assert v_n.data ->> 'variant' = 'today_no_venue' and v_n.data ->> 'time' = '17:30'
         and (v_n.data ->> 'time_clock')::timestamptz = k and (v_n.data -> 'efek') = 'true'::jsonb,
    format('EFEK followed values: %s', v_n.data);

  v_n := tests.last_notification(plain_fan, 'followed_team_match');
  assert v_n.body = 'Plain Home FC play Plain Away FC tonight at 19:30.', format('Cyprus followed: %s', v_n.body);
  assert v_n.data ->> 'variant' = 'tonight_no_venue' and not (v_n.data ? 'time_clock'),
    format('Cyprus followed values: %s', v_n.data);
end $$;

-- 5. The man-of-the-match vote: confirmed so that voting closes at 00:30
-- UK time tomorrow (02:30 Cyprus).
do $$
declare
  v_closes timestamptz := (((now() at time zone 'Europe/London')::date + 1) + time '00:30') at time zone 'Europe/London';
  e uuid := tests.form_match(now() - interval '2 hours', 'played');
  n uuid := tests.form_match(now() - interval '2 hours', 'played');
  pe uuid := tests.create_user('eu-motm-e@futty.test');
  pn uuid := tests.create_user('eu-motm-n@futty.test');
  v_n public.notifications;
begin
  perform tests.eu_make_efek(e);
  update public.matches set status = 'confirmed', side_a_score = 2, side_b_score = 1,
                            confirmed_at = v_closes - interval '24 hours', confirmed_via = 'agreed'
  where id in (e, n);
  perform tests.form_player(e, pe, 'a', true, true);
  perform tests.form_player(n, pn, 'a', true, true);
  perform tests.act_as_service_role();
  perform public.match_motm_notify(e, pe);
  perform public.match_motm_notify(n, pn);
  perform tests.act_as_postgres();

  v_n := tests.last_notification(pe, 'motm_vote_open');
  assert v_n.body = 'Bibs 2–1 Non-bibs. Who was man of the match? Voting closes tomorrow at 00:30 UK time.',
    format('EFEK motm: %s', v_n.body);
  assert v_n.data ->> 'variant' = 'tomorrow' and v_n.data ->> 'time' = '00:30'
         and (v_n.data ->> 'time_clock')::timestamptz = v_closes and (v_n.data -> 'efek') = 'true'::jsonb,
    format('EFEK motm values: %s', v_n.data);

  v_n := tests.last_notification(pn, 'motm_vote_open');
  assert v_n.body = format('Bibs 2–1 Non-bibs. Who was man of the match? Voting closes %s at %s.',
                           public.match_day_word(v_closes, now()), to_char(v_closes at time zone 'Asia/Nicosia', 'HH24:MI')),
    format('Cyprus motm: %s', v_n.body);
  assert not (v_n.data ? 'time_clock') and not (v_n.data ? 'efek'), format('Cyprus motm values: %s', v_n.data);
end $$;

-- 6. Grants: internal, service_role only.
do $$
declare
  v_fn text;
  v_role text;
begin
  foreach v_fn in array array['public.match_day_word_tz(timestamptz, timestamptz, text)', 'public.match_is_efek(uuid)'] loop
    foreach v_role in array array['anon', 'authenticated', 'public'] loop
      assert not has_function_privilege(v_role, v_fn, 'execute'), format('%s can run %s', v_role, v_fn);
    end loop;
    assert has_function_privilege('service_role', v_fn, 'execute'), format('service_role runs %s', v_fn);
    assert (select prosecdef and proconfig @> array['search_path=""'] from pg_proc where oid = v_fn::regprocedure),
      format('%s: security definer, empty search_path', v_fn);
  end loop;
end $$;

rollback;
