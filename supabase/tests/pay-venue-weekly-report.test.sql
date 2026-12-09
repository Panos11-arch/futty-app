-- N1: venue Insights and the Monday weekly report (decisions of 5 December
-- 2026, and Anghelo's answers of 6 December).
--   venue_weekly_kpis(venue, week)  staff only (others not_found): one week's
--                                   numbers, aggregates only, Cyprus time
--   venue_reports_sent              one row per venue and week, claimed before
--                                   sending, released after a failure
--   venue_report_settings           the contact email (Venue > Contact) and
--                                   the weekly email switch, never readable by
--                                   anyone but the venue's staff and the
--                                   service role
--
-- This week W = Monday 13 to Sunday 19 January 2025; the week before P =
-- 6 to 12 January. Both are over, so every game in them has ended. Cyprus is
-- UTC+2 in January: Sunday 12 23:30 and Monday 13 00:30 in Cyprus are both
-- 12 January in UTC, so a UTC week would put them together.
begin;

-- A booking row as the booking paths leave it (as founder_kpis.test.sql).
create function pg_temp.booking(
  p_venue uuid, p_by uuid, p_day date, p_start time, p_end time, p_created timestamptz,
  p_type text default 'user_booking', p_status text default 'confirmed', p_pitches uuid[] default '{}'
)
returns uuid
language plpgsql
as $$
declare
  v uuid;
begin
  insert into public.venue_bookings (venue_id, booking_day, start_time, end_time, pitches, capacity, format, status,
                                     created_at, created_by, booking_type, booking_kind, payment_mode, amount_cents)
  values (p_venue, p_day, p_start, p_end, greatest(cardinality(p_pitches), 1), 10, '5-a-side', p_status, p_created, p_by,
          p_type, case when p_type = 'user_booking' then 'whole' end,
          case when p_type = 'user_booking' then 'each_pays_responsible' end,
          case when p_type = 'user_booking' then 6000 else 0 end)
  returning id into v;
  delete from public.booking_pitches where booking_id = v;
  insert into public.booking_pitches (booking_id, pitch_id, slot)
  select v, unnest(p_pitches), public.booking_slot_range(p_day, p_start, p_end);
  return v;
end;
$$;

create function pg_temp.counter(p_venue uuid, p_pitch uuid, p_day date, p_start time, p_end time, p_source text,
                                p_cancelled boolean default false)
returns uuid
language plpgsql
as $$
declare
  v uuid;
  v_contact uuid;
begin
  v := pg_temp.booking(p_venue, null, p_day, p_start, p_end, '2025-01-10 12:00+02', 'counter',
                       case when p_cancelled then 'cancelled' else 'confirmed' end,
                       case when p_cancelled then '{}'::uuid[] else array[p_pitch] end);
  insert into public.venue_contacts (venue_id, name) values (p_venue, 'Counter customer') returning id into v_contact;
  insert into public.venue_counter_bookings (booking_id, venue_id, source, contact_id, charged_cents, cancelled_at)
  values (v, p_venue, p_source, v_contact, 4000, case when p_cancelled then now() end);
  return v;
end;
$$;

-- A venue open 18:00 to midnight every day (6 hours), owned by p_owner.
create function pg_temp.venue(p_owner uuid, p_name text)
returns uuid
language plpgsql
as $$
declare
  v uuid := tests.create_venue(p_owner => p_owner, p_pitches => 0);
begin
  update public.venues set name = p_name, is_live = true where id = v;
  delete from public.opening_hours where venue_id = v;
  insert into public.opening_hours (venue_id, weekday, opens, closes)
  select v, d, '18:00', '24:00' from generate_series(1, 7) as d;
  return v;
end;
$$;

create function pg_temp.kpis(p_venue uuid, p_week date)
returns jsonb
language sql
security definer
set search_path = ''
as $$ select public.venue_weekly_kpis_internal(p_venue, p_week) $$;

-- 1. Every number, on seeded data with exact values.
do $$
declare
  v_owner uuid := tests.create_user('wr-owner@futty.test');
  v uuid := pg_temp.venue(v_owner, 'Report Arena');
  alice uuid := tests.create_user('wr-alice@futty.test');
  p1 uuid;
  p2 uuid;
  a1 uuid;
  c1 uuid;
  w jsonb;
  p jsonb;
  o jsonb;
  m jsonb;
begin
  p1 := tests.create_pitch(v, 'Pitch 1', p_sort => 1);
  p2 := tests.create_pitch(v, 'Pitch 2', p_sort => 2);

  -- a1: made Monday 13 00:30 Cyprus (12th in UTC: W, not P), played Monday 19:00 on Pitch 1.
  a1 := pg_temp.booking(v, alice, '2025-01-13', '19:00', '20:00', '2025-01-13 00:30+02', p_pitches => array[p1]);
  -- a2: made Sunday 12 23:30 Cyprus (P), played Sunday 19 23:00 to midnight on Pitch 2.
  perform pg_temp.booking(v, alice, '2025-01-19', '23:00', '24:00', '2025-01-12 23:30+02', p_pitches => array[p2]);
  -- a3: made in W, due Monday 20 (next week): not played or counted in W.
  perform pg_temp.booking(v, alice, '2025-01-20', '18:00', '19:00', '2025-01-15 10:00+02', p_pitches => array[p1]);
  -- a4: made in W, due Wednesday 15, cancelled (it holds no pitch).
  perform pg_temp.booking(v, alice, '2025-01-15', '18:00', '19:00', '2025-01-14 10:00+02', p_status => 'cancelled');
  -- Walk-in Tuesday on Pitch 2, phone Thursday on Pitch 1, a cancelled walk-in Monday.
  c1 := pg_temp.counter(v, p2, '2025-01-14', '20:00', '21:00', 'walk_in');
  perform pg_temp.counter(v, p1, '2025-01-16', '21:00', '22:00', 'phone');
  perform pg_temp.counter(v, p1, '2025-01-13', '22:00', '23:00', 'walk_in', true);
  -- Old training on Pitch 1 Saturday 18:00-20:00 (an owner_block row from
  -- before V1): not a booking, not open. Its trigger refuses a past day, so
  -- the row is written as it was then, without triggers.
  set local session_replication_role = replica;
  perform pg_temp.booking(v, v_owner, '2025-01-18', '18:00', '20:00', '2025-01-01 09:00+02', 'owner_block',
                          p_pitches => array[p1]);
  set local session_replication_role = origin;
  -- Closed all Wednesday; Pitch 2 blocked Friday 18:00-19:00.
  insert into public.venue_closures (venue_id, starts_on, ends_on) values (v, '2025-01-15', '2025-01-15');
  insert into public.venue_blocks (venue_id, pitch_id, block_day, starts_at, ends_at)
  values (v, p2, '2025-01-17', '18:00', '19:00');

  -- Money. A card payment on a1 at Monday 00:10 Cyprus (W), F1's fee for its
  -- one app player, the walk-in paid at Sunday 23:59 Cyprus (21:59 UTC, still
  -- W), and a card payment at Sunday 12 23:59 Cyprus (P).
  insert into public.money_ledger (booking_id, kind, amount_cents, stripe_intent_id, stripe_id, venue_cents, futty_cents,
                                   stripe_fee_cents, reason, created_at) values
    (a1, 'capture', 645, 'pi_wr_1', 'pi_wr_1', 600, 30, 15, 'share_paid', '2025-01-13 00:10+02'),
    (a1, 'capture', 645, 'pi_wr_0', 'pi_wr_0', 600, 30, 15, 'share_paid', '2025-01-12 23:59+02');
  insert into public.money_ledger (booking_id, kind, amount_cents, ref, venue_cents, futty_cents, reason, created_at)
  values (a1, 'venue_payable', 5, 'venue-app-fee-wr', -5, 5, 'venue_app_fee', '2025-01-17 12:00+02'),
         (c1, 'counter_paid', 4000, 'counter-wr', 4000, 0, 'counter_paid', '2025-01-19 23:59+02');

  w := pg_temp.kpis(v, '2025-01-13');
  p := pg_temp.kpis(v, '2025-01-06');

  assert (w ->> 'week_start', w ->> 'week_end') = ('2025-01-13', '2025-01-19'), w::text;
  -- Made in W: a1, a3, a4. Played: a1, a2, walk-in, phone. Cancelled: a4 and the cancelled walk-in.
  assert w -> 'bookings' = '{"made": 3, "played": 4, "cancelled": 2}'::jsonb, w -> 'bookings';
  -- Made in P: a2 and the three counter bookings (made 10 January).
  assert p -> 'bookings' = '{"made": 4, "played": 0, "cancelled": 0}'::jsonb, p -> 'bookings';
  assert (w -> 'app_bookings')::integer = 2, w -> 'app_bookings';
  assert w -> 'counter_bookings' = '{"walk_in": 1, "phone": 1}'::jsonb, w -> 'counter_bookings';

  -- 600 - 5 + 4000 = 4595: the Money screen's Total for the same week.
  assert (w ->> 'revenue_cents')::integer = 4595, w ->> 'revenue_cents';
  assert w -> 'revenue_sources' = '{"app_card": 595, "app_cash": 0, "walk_in": 4000, "phone": 0}'::jsonb,
    w -> 'revenue_sources';
  perform tests.act_as(v_owner);
  m := public.venue_revenue(v, 'week', '2025-01-13');
  perform tests.act_as_postgres();
  assert (m -> 'totals' ->> 'venue_cents')::integer = (w ->> 'revenue_cents')::integer, 'same as Venue > Money';
  assert (p ->> 'revenue_cents')::integer = 600, p ->> 'revenue_cents';

  -- How full: 2 pitches x 6 h x 7 days = 84; Wednesday closed -12, Pitch 2
  -- blocked Friday -1, Pitch 1 training Saturday -2 = 69 open. Booked: a1,
  -- a2, walk-in and phone, 1 hour each = 4. 400 / 69 = 5.8 -> 6.
  o := w -> 'occupancy';
  assert (o ->> 'open_h')::numeric = 69 and (o ->> 'booked_h')::numeric = 4 and (o ->> 'pct')::integer = 6, o::text;
  assert o -> 'by_pitch' = jsonb_build_array(
    jsonb_build_object('pitch_id', p1, 'name', 'Pitch 1', 'booked_h', 2.0, 'open_h', 34.0, 'pct', 6),
    jsonb_build_object('pitch_id', p2, 'name', 'Pitch 2', 'booked_h', 2.0, 'open_h', 35.0, 'pct', 6)), o -> 'by_pitch';
  assert o -> 'by_day' = '[
    {"day": "2025-01-13", "booked_h": 1.0, "open_h": 12.0, "pct": 8},
    {"day": "2025-01-14", "booked_h": 1.0, "open_h": 12.0, "pct": 8},
    {"day": "2025-01-15", "booked_h": 0.0, "open_h": 0.0, "pct": null},
    {"day": "2025-01-16", "booked_h": 1.0, "open_h": 12.0, "pct": 8},
    {"day": "2025-01-17", "booked_h": 0.0, "open_h": 11.0, "pct": 0},
    {"day": "2025-01-18", "booked_h": 0.0, "open_h": 10.0, "pct": 0},
    {"day": "2025-01-19", "booked_h": 1.0, "open_h": 12.0, "pct": 8}]'::jsonb, o -> 'by_day';
  -- By hour: 6 open days x 6 hours; Wednesday has none.
  assert jsonb_array_length(o -> 'by_hour') = 36, jsonb_array_length(o -> 'by_hour');
  assert not exists (select 1 from jsonb_array_elements(o -> 'by_hour') c where (c ->> 'isodow')::integer = 3), 'no Wednesday';
  assert exists (select 1 from jsonb_array_elements(o -> 'by_hour') c
                 where c = '{"isodow": 1, "hour": 19, "booked_h": 1.0, "open_h": 2.0, "pct": 50}'::jsonb), 'Monday 19:00';
  assert exists (select 1 from jsonb_array_elements(o -> 'by_hour') c
                 where c = '{"isodow": 7, "hour": 23, "booked_h": 1.0, "open_h": 2.0, "pct": 50}'::jsonb), 'Sunday 23:00';
  assert exists (select 1 from jsonb_array_elements(o -> 'by_hour') c
                 where c = '{"isodow": 6, "hour": 18, "booked_h": 0.0, "open_h": 1.0, "pct": 0}'::jsonb), 'Saturday training';
  assert exists (select 1 from jsonb_array_elements(o -> 'by_hour') c
                 where c = '{"isodow": 5, "hour": 18, "booked_h": 0.0, "open_h": 1.0, "pct": 0}'::jsonb), 'Friday block';

  -- Decision 6: the busiest and quietest open day. Monday, Tuesday, Thursday
  -- and Sunday tie at 1 / 12 (8%): the earlier, Monday. Friday (0 / 11) and
  -- Saturday (0 / 10) tie at 0%: Friday. Wednesday was closed: left out,
  -- though nothing was booked on it.
  assert o -> 'busiest' = '{"day": "2025-01-13", "pct": 8}'::jsonb, o -> 'busiest';
  assert o -> 'quietest' = '{"day": "2025-01-17", "pct": 0}'::jsonb, o -> 'quietest';
  -- No booked hours all week: neither.
  assert p -> 'occupancy' -> 'busiest' = 'null'::jsonb and p -> 'occupancy' -> 'quietest' = 'null'::jsonb,
    p -> 'occupancy';

  -- Next week's a3 is in its own week.
  assert (pg_temp.kpis(v, '2025-01-20') -> 'occupancy' ->> 'booked_h')::numeric = 1, 'a3 next week';
  -- That week only Monday has a booking: busiest Monday (1 / 12), quietest Tuesday, the first 0%.
  o := pg_temp.kpis(v, '2025-01-20') -> 'occupancy';
  assert (o -> 'busiest', o -> 'quietest') = ('{"day": "2025-01-20", "pct": 8}'::jsonb, '{"day": "2025-01-21", "pct": 0}'::jsonb),
    format('%s %s', o -> 'busiest', o -> 'quietest');

  -- No ratings yet: hidden. Aggregates only: no names, emails or phones.
  assert w -> 'rating' = 'null'::jsonb, w -> 'rating';
  assert (w -> 'no_shows')::integer = 0, w -> 'no_shows';
  assert w::text !~ '(wr-alice|wr-owner|Counter customer|@)', 'no names or emails';
end $$;

-- 2. No-shows: final no-shows of games that kicked off in the week.
do $$
declare
  v_owner uuid := tests.create_user('wr-ns-owner@futty.test');
  v_venue uuid := tests.create_venue(p_owner => v_owner);
  v_booking public.venue_bookings;
  v_match uuid;
  v_next uuid;
begin
  v_booking := tests.booking_with_players(tests.create_user('wr-ns-booker@futty.test'), v_venue, 'each_pays_own_spot', 2,
                                          tests.next_weekday(3), '12:00', '13:00', 'wr-ns');
  perform tests.act_as_postgres();
  update public.venue_bookings set status = 'confirmed' where id = v_booking.id;
  perform tests.act_as_service_role();
  v_match := public.create_match_for_booking(v_booking.id);
  perform tests.act_as_postgres();
  -- Kicked off Tuesday 14 January 12:00 Cyprus; the deadline has long passed.
  update public.matches set kickoff_at = '2025-01-14 12:00+02', ends_at = '2025-01-14 13:00+02',
                            result_deadline_at = '2025-01-15 13:00+02'
  where id = v_match;
  -- The booker checked in; the two others didn't: 2 no-shows.
  insert into public.match_attendance (match_id, profile_id, method, checked_in_by)
  values (v_match, v_booking.created_by, 'captain', v_booking.created_by);
  assert (pg_temp.kpis(v_venue, '2025-01-13') ->> 'no_shows')::integer = 2, 'two no-shows';
  assert (pg_temp.kpis(v_venue, '2025-01-06') ->> 'no_shows')::integer = 0, 'none the week before';

  -- Monday 20 00:00 Cyprus is next week, not W.
  update public.matches set kickoff_at = '2025-01-20 00:00+02', ends_at = '2025-01-20 01:00+02',
                            result_deadline_at = '2025-01-21 01:00+02'
  where id = v_match;
  assert (pg_temp.kpis(v_venue, '2025-01-13') ->> 'no_shows')::integer = 0, 'Monday 00:00 is next week';
  assert (pg_temp.kpis(v_venue, '2025-01-20') ->> 'no_shows')::integer = 2, 'counted next week';

  -- A void game has none.
  update public.matches set status = 'void' where id = v_match;
  assert (pg_temp.kpis(v_venue, '2025-01-20') ->> 'no_shows')::integer = 0, 'void';
end $$;

-- 3. The rating: the all-time venue_rating, from venue_rating_min_count ratings.
do $$
declare
  v_owner uuid := tests.create_user('wr-rating-owner@futty.test');
  v_venue uuid := tests.create_venue(p_owner => v_owner);
  v_booking public.venue_bookings;
  v_match uuid;
  v_player uuid;
  i integer;
begin
  v_booking := tests.booking_with_players(tests.create_user('wr-rating-booker@futty.test'), v_venue, 'each_pays_own_spot',
                                          5, tests.next_weekday(3), '12:00', '13:00', 'wr-rating');
  perform tests.act_as_postgres();
  update public.venue_bookings set status = 'confirmed' where id = v_booking.id;
  perform tests.act_as_service_role();
  v_match := public.create_match_for_booking(v_booking.id);
  perform tests.act_as_postgres();
  update public.matches set kickoff_at = now() - interval '2 hours', ends_at = now() - interval '1 hour', status = 'played',
                            result_deadline_at = now() + interval '23 hours'
  where id = v_match;
  update public.app_rules set venue_rating_min_count = 5;
  for i in 1 .. 5 loop
    v_player := (tests.player(v_booking.id, i)).profile_id;
    insert into public.match_attendance (match_id, profile_id, method, checked_in_by)
    values (v_match, v_player, 'captain', v_booking.created_by);
    insert into public.game_feedback (match_id, profile_id, venue_id, stars) values (v_match, v_player, v_venue, case when i = 1 then 3 else 5 end);
    if i = 4 then
      assert pg_temp.kpis(v_venue, '2025-01-13') -> 'rating' = 'null'::jsonb, '4 ratings: hidden';
    end if;
  end loop;
  -- (3 + 5 * 4) / 5 = 4.6
  assert pg_temp.kpis(v_venue, '2025-01-13') -> 'rating' = '{"average": 4.6, "count": 5}'::jsonb,
    pg_temp.kpis(v_venue, '2025-01-13') -> 'rating';
end $$;

-- 4. Who may read it: the venue's staff only; the week must be a Monday, not a later week.
do $$
declare
  v_owner uuid := tests.create_user('wr-staff@futty.test');
  v_other_owner uuid := tests.create_user('wr-other-staff@futty.test');
  v_player uuid := tests.create_user('wr-player@futty.test');
  v_venue uuid := pg_temp.venue(v_owner, 'Staff Arena');
  v_other uuid := pg_temp.venue(v_other_owner, 'Other Arena');
  v_this_week date := date_trunc('week', (now() at time zone 'Asia/Nicosia'))::date;
  r jsonb;
begin
  perform tests.act_as(v_owner);
  r := public.venue_weekly_kpis(v_venue, v_this_week);
  assert r ->> 'week_start' = v_this_week::text, r::text;
  assert public.venue_weekly_kpis(v_venue, '2025-01-13') ->> 'week_start' = '2025-01-13', 'an earlier week';
  assert tests.error_of(format('select public.venue_weekly_kpis(%L, %L)', v_venue, v_this_week + 7)) = 'invalid_week',
    'a later week';
  assert tests.error_of(format('select public.venue_weekly_kpis(%L, %L)', v_venue, '2025-01-14')) = 'not_a_monday',
    'not a Monday';
  assert tests.error_of(format('select public.venue_weekly_kpis(%L, null)', v_venue)) = 'not_a_monday', 'no week';
  -- Another venue's staff, a player, a venue that doesn't exist: not found.
  assert tests.error_of(format('select public.venue_weekly_kpis(%L, %L)', v_other, '2025-01-13')) = 'not_found',
    'another venue';
  assert tests.error_of(format('select public.venue_weekly_kpis(%L, %L)', gen_random_uuid(), '2025-01-13')) = 'not_found',
    'no such venue';
  perform tests.act_as(v_other_owner);
  assert tests.error_of(format('select public.venue_weekly_kpis(%L, %L)', v_venue, '2025-01-13')) = 'not_found',
    'other venue''s staff';
  perform tests.act_as(v_player);
  assert tests.error_of(format('select public.venue_weekly_kpis(%L, %L)', v_venue, '2025-01-13')) = 'not_found', 'a player';
  perform tests.act_as_anon();
  assert tests.error_of(format('select public.venue_weekly_kpis(%L, %L)', v_venue, '2025-01-13'))
         like 'permission denied%', 'signed out';
  perform tests.act_as_postgres();
  assert tests.error_of(format('select public.venue_weekly_kpis_internal(%L, %L)', v_venue, '2025-01-14')) = 'not_a_monday',
    'internal: not a Monday';

  -- The internal function is the service role's only.
  assert not has_function_privilege('authenticated', 'public.venue_weekly_kpis_internal(uuid, date)', 'execute');
  assert not has_function_privilege('anon', 'public.venue_weekly_kpis(uuid, date)', 'execute');
  assert has_function_privilege('service_role', 'public.venue_weekly_kpis_internal(uuid, date)', 'execute');
end $$;

-- 5. Contact email and the weekly email switch (Venue > Contact).
do $$
declare
  v_owner uuid := tests.create_user('wr-contact-owner@futty.test');
  v_player uuid := tests.create_user('wr-contact-player@futty.test');
  v_venue uuid := pg_temp.venue(v_owner, 'Contact Arena');
  r jsonb;
  v_bad text;
begin
  perform tests.act_as(v_owner);
  -- Nothing set: no email, the weekly email on (the default).
  assert public.venue_weekly_email_settings(v_venue) = '{"email": null, "weekly_report_on": true, "email_language": "el"}'::jsonb;
  r := public.set_venue_contact(v_venue, null, null, null, '  desk@arena.example.com ');
  assert r ->> 'email' = 'desk@arena.example.com', r::text;
  assert public.venue_weekly_email_settings(v_venue) ->> 'email' = 'desk@arena.example.com';
  -- An older app build (four values) leaves the email as it is.
  r := public.set_venue_contact(v_venue, '+357 25 123456', null, null);
  assert r ->> 'email' = 'desk@arena.example.com', 'kept';
  foreach v_bad in array array['desk', 'desk@arena', 'a b@arena.com', 'a@b@arena.com', 'a@arena.com, b@arena.com',
                               repeat('a', 250) || '@x.com'] loop
    assert tests.error_of(format('select public.set_venue_contact(%L, null, null, null, %L)', v_venue, v_bad))
           = 'invalid_email', v_bad;
  end loop;
  perform public.set_venue_weekly_report(v_venue, false);
  assert public.venue_weekly_email_settings(v_venue)
         = '{"email": "desk@arena.example.com", "weekly_report_on": false, "email_language": "el"}'::jsonb;
  assert tests.error_of(format('select public.set_venue_weekly_report(%L, null)', v_venue)) = 'invalid_setting';
  -- Blank clears.
  r := public.set_venue_contact(v_venue, null, null, null, ' ');
  assert r -> 'email' = 'null'::jsonb, 'cleared';

  -- Not staff.
  perform tests.act_as(v_player);
  assert tests.error_of(format('select public.venue_weekly_email_settings(%L)', v_venue)) = 'not_venue_staff';
  assert tests.error_of(format('select public.set_venue_weekly_report(%L, true)', v_venue)) = 'not_venue_staff';
  assert tests.error_of(format('select public.set_venue_contact(%L, null, null, null, %L)', v_venue, 'x@y.com'))
         = 'not_venue_staff';
  perform tests.act_as_anon();
  assert tests.error_of(format('select public.set_venue_weekly_report(%L, true)', v_venue)) like 'permission denied%';
  perform tests.act_as_postgres();
  assert (select weekly_report_on from public.venue_report_settings where venue_id = v_venue) = false, 'unchanged';
end $$;

-- 6. The contact email never reaches anyone but the venue's staff: not the
-- venue page, not the venues table, not any function a player or signed-out
-- caller can run.
do $$
declare
  v_owner uuid := tests.create_user('wr-leak-owner@futty.test');
  v_player uuid := tests.create_user('wr-leak-player@futty.test');
  v_venue uuid := pg_temp.venue(v_owner, 'Leak Arena');
  v_hits text;
begin
  perform tests.create_pitch(v_venue, 'Pitch 1');
  perform tests.act_as(v_owner);
  perform public.set_venue_contact(v_venue, null, null, null, 'secret-desk@arena.example.com');

  perform tests.act_as(v_player);
  assert (public.venue_page(v_venue))::text !~ 'secret-desk', 'not on the venue page';
  assert coalesce((select string_agg(to_jsonb(v)::text, '') from public.venues v where v.id = v_venue), '') !~ 'secret-desk',
    'not in the venues table';
  assert tests.error_of('select * from public.venue_report_settings') like 'permission denied%', 'table: players';
  assert tests.error_of('select * from public.venue_reports_sent') like 'permission denied%', 'log: players';
  assert tests.error_of(format('select public.venue_weekly_email_settings(%L)', v_venue)) = 'not_venue_staff';
  perform tests.act_as_anon();
  assert tests.error_of('select * from public.venue_report_settings') like 'permission denied%', 'table: anon';
  perform tests.act_as_postgres();

  -- Every function a player or signed-out caller can run: only the
  -- staff-checked Contact functions read the settings or the due list
  -- (N4c-2a: plus set_venue_email_language).
  select string_agg(p.proname, ', ' order by p.proname)
  into v_hits
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public'
    and (has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute'))
    and regexp_replace(p.prosrc, '--[^\n]*', '', 'g') ~ '(venue_report_settings|contact_email|venue_weekly_reports_due)'
    and p.proname not in ('set_venue_contact', 'venue_weekly_email_settings', 'set_venue_weekly_report',
                          'set_venue_email_language');
  assert v_hits is null, format('functions players can run that read the contact email: %s', v_hits);
  -- No view shows it either.
  assert not exists (select 1 from pg_views where schemaname = 'public'
                     and definition ~ '(venue_report_settings|contact_email)'), 'no view';
  assert (select relrowsecurity from pg_class where oid = 'public.venue_report_settings'::regclass), 'RLS on settings';
end $$;

-- 7. The Monday email log and who is due.
do $$
declare
  a uuid := pg_temp.venue(tests.create_user('wr-due-a@futty.test'), 'Due A');
  b_off uuid := pg_temp.venue(tests.create_user('wr-due-b@futty.test'), 'Due B switched off');
  c_none uuid := pg_temp.venue(tests.create_user('wr-due-c@futty.test'), 'Due C no email');
  d_dark uuid := pg_temp.venue(tests.create_user('wr-due-d@futty.test'), 'Due D not live');
  e_sent uuid := pg_temp.venue(tests.create_user('wr-due-e@futty.test'), 'Due E sent');
  v_due uuid[];
begin
  insert into public.venue_report_settings (venue_id, contact_email, weekly_report_on) values
    (a, 'a@arena.example.com', true), (b_off, 'b@arena.example.com', false), (c_none, null, true),
    (d_dark, 'd@arena.example.com', true), (e_sent, 'e@arena.example.com', true);
  update public.venues set is_live = false where id = d_dark;
  insert into public.venue_reports_sent (venue_id, week_start) values (e_sent, '2025-01-13');

  perform tests.act_as_service_role();
  select array_agg(d.venue_id) into v_due from public.venue_weekly_reports_due('2025-01-13') d
  where d.venue_id in (a, b_off, c_none, d_dark, e_sent);
  assert v_due = array[a], format('only A is due: %s', v_due);
  assert (select d.email from public.venue_weekly_reports_due('2025-01-13') d where d.venue_id = a) = 'a@arena.example.com';
  -- E is due again for another week.
  assert exists (select 1 from public.venue_weekly_reports_due('2025-01-20') d where d.venue_id = e_sent), 'E next week';

  -- Claimed once: the second claim is refused, so a week is never sent twice.
  assert public.venue_report_claim(a, '2025-01-13'), 'first claim';
  assert not public.venue_report_claim(a, '2025-01-13'), 'second claim';
  assert not exists (select 1 from public.venue_weekly_reports_due('2025-01-13') d where d.venue_id = a), 'no longer due';
  -- Released after a failure: due again.
  perform public.venue_report_release(a, '2025-01-13');
  assert exists (select 1 from public.venue_weekly_reports_due('2025-01-13') d where d.venue_id = a), 'due again';
  assert public.venue_report_claim(a, '2025-01-13'), 'claimed again';
  perform tests.act_as_postgres();
  assert tests.error_of(format('insert into public.venue_reports_sent (venue_id, week_start) values (%L, %L)', a, '2025-01-14'))
         is not null, 'only Mondays';

  -- The demo venue is never due, even with an email (when the seed has one).
  insert into public.venue_report_settings (venue_id, contact_email)
  select v.id, 'demo@arena.example.com' from public.venues v where v.is_demo
  on conflict (venue_id) do update set contact_email = excluded.contact_email, weekly_report_on = true;
  perform tests.act_as_service_role();
  assert not exists (select 1 from public.venue_weekly_reports_due('2025-01-13') d
                     join public.venues v on v.id = d.venue_id where v.is_demo), 'the demo venue is never due';
  perform tests.act_as_postgres();
end $$;

-- 8. Grants: the job's functions are the service role's only.
do $$
declare
  v_user uuid := tests.create_user('wr-nosy@futty.test');
  fn text;
begin
  foreach fn in array array['venue_weekly_kpis_internal(uuid,date)', 'venue_weekly_reports_due(date)',
                            'venue_report_claim(uuid,date)', 'venue_report_release(uuid,date)'] loop
    assert not has_function_privilege('authenticated', 'public.' || fn, 'execute'), fn || ': not players';
    assert not has_function_privilege('anon', 'public.' || fn, 'execute'), fn || ': not anon';
    assert has_function_privilege('service_role', 'public.' || fn, 'execute'), fn || ': service role';
  end loop;
  foreach fn in array array['venue_weekly_kpis(uuid,date)', 'venue_weekly_email_settings(uuid)',
                            'set_venue_weekly_report(uuid,boolean)', 'set_venue_contact(uuid,text,text,text,text)'] loop
    assert has_function_privilege('authenticated', 'public.' || fn, 'execute'), fn || ': staff call it';
    assert not has_function_privilege('anon', 'public.' || fn, 'execute'), fn || ': not anon';
  end loop;
  perform tests.act_as(v_user);
  assert tests.error_of($q$ select public.venue_report_claim(gen_random_uuid(), '2025-01-13') $q$) like 'permission denied%';
  assert tests.error_of($q$ insert into public.venue_reports_sent (venue_id, week_start) values (gen_random_uuid(), '2025-01-13') $q$)
         like 'permission denied%';
  perform tests.act_as_postgres();
  assert (select relrowsecurity from pg_class where oid = 'public.venue_reports_sent'::regclass), 'RLS on the log';
end $$;

rollback;
