-- "Join an event" lists the public La Rouletas still taking teams
-- (la_rouleta_open_list; spec 13 "La Rouleta quick tournaments"; the step
-- moved to Anghelo, 10 December). The test venue: two 5-a-side pitches at
-- €60.00 an hour, so each team pays €60.00.
--   1. a public one with a free place is listed, with the server's facts;
--   2. a private one is not;
--   3. a full one (4 teams) is not;
--   4. one whose sign-ups have closed (24 hours before kickoff) is not;
--   5. a confirmed one is not;
--   6. signed out: refused.
begin;

-- 1. Public, 1 team of 4: listed, with its venue, day, time, format, the
-- team's €60.00, 1 team and the deadline 24 hours before kickoff.
do $$
declare
  v_venue uuid := tests.rl_venue('rlo1');
  v_team uuid[] := tests.rl_team('rlo1', 5);
  v_other uuid := tests.create_user('rlo1-viewer@futty.test');
  v_booking uuid := tests.rl_book(v_team, v_venue);
  v_row record;
begin
  perform tests.act_as(v_other);
  select * into v_row from public.la_rouleta_open_list() l where l.booking_id = v_booking;
  perform tests.act_as_postgres();
  assert v_row.booking_id is not null, 'listed for any signed-in player';
  assert v_row.venue_id = v_venue, 'its venue';
  assert v_row.venue_name = (select name from public.venues where id = v_venue), 'the venue''s name';
  assert v_row.day = tests.cyprus_today() + 3 and v_row.start_time = '18:00', 'its Cyprus day and time';
  assert v_row.format = '5-a-side', 'its format';
  assert v_row.team_cents = 6000, 'each team pays €60.00';
  assert v_row.teams = 1, 'one team in';
  assert v_row.signups_close_at = public.booking_kickoff_at(tests.cyprus_today() + 3, '18:00') - interval '24 hours',
    'sign-ups close 24 hours before kickoff';
end $$;

-- 2. Private: not listed.
do $$
declare
  v_venue uuid := tests.rl_venue('rlo2');
  v_team uuid[] := tests.rl_team('rlo2', 5);
  v_other uuid := tests.create_user('rlo2-viewer@futty.test');
  v_booking uuid := tests.rl_book(v_team, v_venue);
  v_listed boolean;
begin
  update public.la_rouleta_bookings set is_public = false where booking_id = v_booking;
  perform tests.act_as(v_other);
  v_listed := exists (select 1 from public.la_rouleta_open_list() l where l.booking_id = v_booking);
  perform tests.act_as_postgres();
  assert not v_listed, 'a private La Rouleta is not listed';
end $$;

-- 3. Full: 4 teams in, not listed; with 3 it still was.
do $$
declare
  v_booking uuid := tests.rl_full('rlo3', '{1,1,1}', p_teams => 3);
  v_fourth uuid[] := tests.rl_team('rlo3-t4', 1);
  v_other uuid := tests.create_user('rlo3-viewer@futty.test');
  v_before boolean;
  v_after boolean;
begin
  perform tests.act_as(v_other);
  v_before := exists (select 1 from public.la_rouleta_open_list() l where l.booking_id = v_booking and l.teams = 3);
  perform tests.act_as_postgres();
  perform tests.rl_join(v_booking, v_fourth);
  perform tests.act_as(v_other);
  v_after := exists (select 1 from public.la_rouleta_open_list() l where l.booking_id = v_booking);
  perform tests.act_as_postgres();
  assert v_before, 'with 3 teams it is listed';
  assert not v_after, 'with 4 teams it is not';
end $$;

-- 4. Sign-ups closed: 23 hours before kickoff, not listed; 25 hours, listed.
do $$
declare
  v_venue uuid := tests.rl_venue('rlo4');
  v_team uuid[] := tests.rl_team('rlo4', 5);
  v_other uuid := tests.create_user('rlo4-viewer@futty.test');
  v_booking uuid := tests.rl_book(v_team, v_venue);
  v_open boolean;
  v_closed boolean;
begin
  perform tests.rl_kickoff_in(v_booking, interval '25 hours');
  perform tests.act_as(v_other);
  v_open := exists (select 1 from public.la_rouleta_open_list() l where l.booking_id = v_booking);
  perform tests.act_as_postgres();
  perform tests.rl_kickoff_in(v_booking, interval '23 hours');
  perform tests.act_as(v_other);
  v_closed := exists (select 1 from public.la_rouleta_open_list() l where l.booking_id = v_booking);
  perform tests.act_as_postgres();
  assert v_open, '25 hours before kickoff: still listed';
  assert not v_closed, '23 hours before kickoff: sign-ups closed, not listed';
end $$;

-- 5. Confirmed: not listed.
do $$
declare
  v_venue uuid := tests.rl_venue('rlo5');
  v_team uuid[] := tests.rl_team('rlo5', 5);
  v_other uuid := tests.create_user('rlo5-viewer@futty.test');
  v_booking uuid := tests.rl_book(v_team, v_venue);
  v_listed boolean;
begin
  update public.la_rouleta_bookings set confirmed_at = now() where booking_id = v_booking;
  perform tests.act_as(v_other);
  v_listed := exists (select 1 from public.la_rouleta_open_list() l where l.booking_id = v_booking);
  perform tests.act_as_postgres();
  assert not v_listed, 'a confirmed La Rouleta is not listed';
end $$;

-- 6. Signed out: refused.
do $$
declare
  v_error text;
begin
  perform tests.act_as_anon();
  v_error := tests.error_of('select * from public.la_rouleta_open_list()');
  perform tests.act_as_postgres();
  assert v_error is not null, 'anon can''t read the list';
end $$;

rollback;
