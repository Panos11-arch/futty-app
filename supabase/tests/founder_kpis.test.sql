-- Founder KPIs (anghelo/founder-kpis): founder_kpis(week_start) and the
-- weekly email log. Weeks in 2030 so no seeded booking falls in them; seeded
-- venues are taken off live inside the transaction so they can't move the
-- counts.
--
-- This week W = Monday 14 to Sunday 20 January 2030; the week before P =
-- 7 to 13 January. Cyprus is UTC+2 in January: Sunday 13 23:30 and Monday
-- 14 00:30 in Cyprus are both 13 January in UTC, so a UTC week would put
-- them together.

begin;

update public.venues set is_live = false;

-- A booking row as the booking paths leave it. Pitches are held (in
-- booking_pitches) when p_pitches is given, cancelled or not, so the KPI must
-- filter on the status itself.
create function pg_temp.booking(
  p_venue uuid, p_by uuid, p_day date, p_start time, p_end time, p_created timestamptz,
  p_kind text default 'whole', p_type text default 'user_booking', p_status text default 'confirmed',
  p_pitches uuid[] default '{}', p_format text default '5-a-side'
)
returns uuid
language plpgsql
as $$
declare
  v uuid;
begin
  insert into public.venue_bookings (venue_id, booking_day, start_time, end_time, pitches, capacity, format, status,
                                     created_at, created_by, booking_type, booking_kind, payment_mode, amount_cents)
  values (p_venue, p_day, p_start, p_end, greatest(cardinality(p_pitches), 1), 10, p_format, p_status, p_created, p_by,
          p_type, case when p_type = 'user_booking' then p_kind end,
          case when p_type = 'user_booking' then 'each_pays_responsible' end,
          case when p_type = 'user_booking' then 6000 else 0 end)
  returning id into v;
  -- A trigger holds pitches for a Training booking by itself: use ours.
  delete from public.booking_pitches where booking_id = v;
  insert into public.booking_pitches (booking_id, pitch_id, slot)
  select v, unnest(p_pitches), public.booking_slot_range(p_day, p_start, p_end);
  return v;
end;
$$;

create function pg_temp.share(
  p_booking uuid, p_profile uuid, p_method text, p_status text,
  p_received_by uuid default null, p_received boolean default false
)
returns uuid
language sql
as $$
  insert into public.booking_payment_shares (booking_id, profile_id, amount_cents, status, payment_method,
                                             cash_received_at, cash_received_by, cash_intent_id)
  values (p_booking, p_profile, 600, p_status, p_method,
          case when p_received or p_received_by is not null then now() end, p_received_by,
          case when p_received and p_received_by is null then 'pi_cash_' || gen_random_uuid() end)
  returning id;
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
  v := pg_temp.booking(p_venue, null, p_day, p_start, p_end, '2030-01-01 12:00+02', null, 'counter',
                       case when p_cancelled then 'cancelled' else 'confirmed' end, array[p_pitch]);
  insert into public.venue_contacts (venue_id, name) values (p_venue, 'Counter customer') returning id into v_contact;
  insert into public.venue_counter_bookings (booking_id, venue_id, source, contact_id, charged_cents, cancelled_at)
  values (v, p_venue, p_source, v_contact, 4000, case when p_cancelled then now() end);
  return v;
end;
$$;

create function pg_temp.venue(p_name text, p_live boolean default true)
returns uuid
language plpgsql
as $$
declare
  v uuid := tests.create_venue(p_pitches => 0);
begin
  update public.venues set name = p_name, is_live = p_live where id = v;
  -- 18:00 to midnight every day: 6 hours.
  delete from public.opening_hours where venue_id = v;
  insert into public.opening_hours (venue_id, weekday, opens, closes)
  select v, d, '18:00', '24:00' from generate_series(1, 7) as d;
  return v;
end;
$$;

create function pg_temp.kpis(p_week date)
returns jsonb
language sql
as $$ select public.founder_kpis(p_week) $$;

create function pg_temp.venue_row(p_kpis jsonb, p_name text)
returns jsonb
language sql
as $$ select v from jsonb_array_elements(p_kpis -> 'venues') as v where v ->> 'name' = p_name $$;

do $$
declare
  v_live uuid := pg_temp.venue('KPI Arena');
  v_dark uuid := pg_temp.venue('KPI Closed Arena', false);
  v_unpriced uuid := pg_temp.venue('KPI Unpriced Arena');
  v_empty uuid := pg_temp.venue('KPI Empty Arena');
  p1 uuid;
  p2 uuid;
  p3 uuid;
  alice uuid := tests.create_user('kpi-alice@futty.test');
  bob uuid := tests.create_user('kpi-bob@futty.test');
  carol uuid := tests.create_user('kpi-carol@futty.test');
  dave uuid := tests.create_user('kpi-dave@futty.test');
  erin uuid := tests.create_user('kpi-erin@futty.test');
  staff uuid := tests.create_user('kpi-staff@futty.test');
  admin uuid := tests.s10a_admin('kpi-founder@futty.test');
  pl uuid[] := array[]::uuid[];
  b1 uuid;
  b2 uuid;
  b4 uuid;
  b6 uuid;
  v_collection uuid;
  v_share uuid;
  w jsonb;
  p jsonb;
  r jsonb;
begin
  for i in 1 .. 6 loop
    pl := pl || tests.create_user('kpi-player-' || i || '@futty.test');
  end loop;

  -- KPI 4: live, pitches, a price for every format offered (5s on the pitches,
  -- 7s on the combination). P3 is closed for maintenance.
  p1 := tests.create_pitch(v_live, 'Pitch 1', p_sort => 1);
  p2 := tests.create_pitch(v_live, 'Pitch 2', p_sort => 2);
  p3 := tests.create_pitch(v_live, 'Pitch 3', p_sort => 3);
  update public.pitches set is_open = false where id = p3;
  insert into public.pitch_combinations (venue_id, format, pitch_ids) values (v_live, '7-a-side', array[p1, p2]);
  perform tests.set_price(v_live, '5-a-side', 6000);
  perform tests.set_price(v_live, '7-a-side', 8000);
  -- Not live.
  perform tests.create_pitch(v_dark, 'Pitch 1');
  perform tests.set_price(v_dark, '5-a-side', 6000);
  -- Live, but no price for the 7-a-side its combination offers.
  insert into public.pitch_combinations (venue_id, format, pitch_ids)
  values (v_unpriced, '7-a-side', array[tests.create_pitch(v_unpriced, 'A', p_sort => 1),
                                        tests.create_pitch(v_unpriced, 'B', p_sort => 2)]);
  perform tests.set_price(v_unpriced, '5-a-side', 6000);
  -- v_empty: live, no pitches.

  -- KPI 1 and 2 ------------------------------------------------------------
  -- b1: made Monday 00:30 Cyprus (this week), a 7-a-side on Pitch 1 + 2,
  -- played Tuesday.
  b1 := pg_temp.booking(v_live, alice, '2030-01-15', '19:00', '20:00', '2030-01-14 00:30+02',
                        p_pitches => array[p1, p2], p_format => '7-a-side');
  -- b2: made Sunday 23:30 Cyprus (the week before), kicks off Sunday 23:30.
  b2 := pg_temp.booking(v_live, bob, '2030-01-20', '23:30', '24:00', '2030-01-13 23:30+02', p_pitches => array[p2]);
  -- b3: made this week, kicks off Monday 00:30 next week.
  perform pg_temp.booking(v_live, carol, '2030-01-21', '00:30', '01:30', '2030-01-16 10:00+02', p_pitches => array[p1]);
  -- b4: made this week, cancelled by the booker this week (logged).
  b4 := pg_temp.booking(v_live, bob, '2030-01-17', '18:00', '19:00', '2030-01-15 10:00+02', p_status => 'cancelled',
                        p_pitches => array[p2]);
  insert into public.booking_cancellations (booking_id, scope, cancelled_by, cancelled_at, quote, plan)
  values (b4, 'whole_team', bob, '2030-01-16 12:00+02', 'q', '{}');
  -- A player leaving their spot doesn't end the booking.
  insert into public.booking_cancellations (booking_id, scope, cancelled_by, cancelled_at, quote, plan)
  values (b1, 'my_spot', pl[6], '2030-01-14 12:00+02', 'q', '{}');
  -- b5: made this week, lapsed (cancelled with no cancellation row).
  perform pg_temp.booking(v_live, carol, '2030-01-18', '18:00', '19:00', '2030-01-16 11:00+02', p_status => 'cancelled');
  -- b6: made the week before, cancelled the week before, was due Saturday.
  b6 := pg_temp.booking(v_live, alice, '2030-01-19', '18:00', '19:00', '2030-01-08 10:00+02', p_status => 'cancelled');
  insert into public.booking_cancellations (booking_id, scope, cancelled_by, cancelled_at, quote, plan)
  values (b6, 'whole_team', alice, '2030-01-10 12:00+02', 'q', '{}');
  -- b7: an older app build (no booking_kind): not in KPIs 1-3, but its pitch
  -- time is app time in KPI 5.
  perform pg_temp.booking(v_live, alice, '2030-01-14', '18:00', '19:00', '2030-01-14 09:00+02', null,
                          p_pitches => array[p2]);
  -- b8: a venue that isn't live.
  perform pg_temp.booking(v_dark, dave, '2030-01-15', '18:00', '19:00', '2030-01-14 09:00+02');
  -- Erin: one booking 29 days before this week (outside the 4 weeks), one now.
  perform pg_temp.booking(v_live, erin, '2030-01-25', '18:00', '19:00', '2029-12-16 12:00+02');
  perform pg_temp.booking(v_live, erin, '2030-01-26', '18:00', '19:00', '2030-01-17 12:00+02');
  -- The founders' own test bookings: never counted.
  perform pg_temp.booking(v_live, admin, '2030-01-14', '18:00', '19:00', '2030-01-14 09:00+02', p_pitches => array[p1]);
  perform pg_temp.booking(v_live, admin, '2030-01-15', '18:00', '19:00', '2030-01-14 09:30+02');

  -- KPI 3: the shares of the games played this week (b1, b2) ---------------
  perform pg_temp.share(b1, alice, 'card', 'paid');
  perform pg_temp.share(b1, pl[1], 'card', 'covered');
  perform pg_temp.share(b1, pl[2], 'cash', 'paid', p_received_by => staff);   -- ticked at the venue
  perform pg_temp.share(b1, pl[3], 'cash', 'paid', p_received => true);      -- paid the cash part by card after
  v_share := pg_temp.share(b1, pl[4], 'cash', 'paid');                         -- unticked, the guarantee covered it
  perform pg_temp.share(b1, pl[5], 'card', 'refunded');
  perform pg_temp.share(b1, pl[6], 'cash', 'paid');                            -- unticked, still unpaid
  perform pg_temp.share(b1, admin, 'card', 'paid');                            -- a founder: not counted
  perform pg_temp.share(b2, bob, 'card', 'paid');
  perform pg_temp.share(b2, admin, 'cash', 'paid', p_received_by => staff);      -- a founder: not counted
  perform pg_temp.share(b4, bob, 'card', 'paid');                              -- cancelled game
  insert into public.booking_collections (booking_id, venue_id, payment_mode, joined_players, pitch_due_cents)
  values (b1, v_live, 'each_pays_responsible', 7, 6000) returning id into v_collection;
  insert into public.booking_collection_items (collection_id, booking_id, share_id, profile_id, kind, amount_cents,
                                               pitch_cents, fee_cents, status)
  values (v_collection, b1, v_share, pl[4], 'unpaid_cash', 600, 600, 0, 'covered');

  -- KPI 5 ------------------------------------------------------------------
  -- Closed all Wednesday.
  insert into public.venue_closures (venue_id, starts_on, ends_on) values (v_live, '2030-01-16', '2030-01-16');
  -- Pitch 1 blocked all Thursday; Pitch 2 19:00-21:00 and 20:00-22:00 on
  -- Thursday (3 hours, the overlap once); the whole venue 18:00-19:00 Friday.
  insert into public.venue_blocks (venue_id, pitch_id, block_day, starts_at, ends_at) values
    (v_live, p1, '2030-01-17', null, null),
    (v_live, p2, '2030-01-17', '19:00', '21:00'),
    (v_live, p2, '2030-01-17', '20:00', '22:00'),
    (v_live, null, '2030-01-18', '18:00', '19:00');
  -- Training on Pitch 1 Saturday 18:00-20:00 (made by a founder: still a block).
  perform pg_temp.booking(v_live, admin, '2030-01-19', '18:00', '20:00', '2030-01-10 09:00+02', p_type => 'owner_block',
                          p_pitches => array[p1]);
  -- Walk-in and phone: 1 hour each; a cancelled one isn't counted.
  perform pg_temp.counter(v_live, p2, '2030-01-14', '20:00', '21:00', 'walk_in');
  perform pg_temp.counter(v_live, p1, '2030-01-15', '21:00', '22:00', 'phone');
  perform pg_temp.counter(v_live, p1, '2030-01-14', '22:00', '23:00', 'walk_in', true);

  perform tests.act_as_service_role();
  w := pg_temp.kpis('2030-01-14');
  p := pg_temp.kpis('2030-01-07');
  perform tests.act_as_postgres();

  -- KPI 1
  assert w ->> 'week_start' = '2030-01-14', w::text;
  assert w -> 'bookings' = '{"made": 5, "played": 2, "cancelled_by_people": 1, "cancelled_due": 3,
                             "cancelled_due_automatic": 1}'::jsonb, w -> 'bookings';
  assert p -> 'bookings' = '{"made": 2, "played": 0, "cancelled_by_people": 1, "cancelled_due": 0,
                             "cancelled_due_automatic": 0}'::jsonb, p -> 'bookings';
  -- KPI 2: alice and bob booked in the 4 weeks before; carol and erin didn't.
  -- 2+ bookings in the 4 weeks to Sunday: alice, bob, carol (not erin, not
  -- the founder).
  assert w -> 'bookers' = '{"recurring": 2, "frequent": 3}'::jsonb, w -> 'bookers';
  -- KPI 3: app = alice, covered, cash paid by card after; plus bob = 4.
  assert w -> 'shares' = '{"app": 4, "cash": 1, "guarantee_cash": 1, "app_pct": 80}'::jsonb, w -> 'shares';
  assert p -> 'shares' = '{"app": 0, "cash": 0, "guarantee_cash": 0, "app_pct": null}'::jsonb, p -> 'shares';
  -- KPI 4
  assert (w ->> 'venues_live')::integer = 1, w ->> 'venues_live';
  -- KPI 5: 2 open pitches x 6 h x 7 days = 84; Wednesday -12, Pitch 1
  -- Thursday -6, Pitch 2 Thursday -3, Friday -2, Training -2 = 59.
  -- App: b1 on two pitches 2 h, b2 0.5 h, b7 1 h (not the founder's, not the
  -- cancelled b4, not b3 next week) = 3.5. Walk-in/phone 2.
  r := pg_temp.venue_row(w, 'KPI Arena');
  assert r = '{"name": "KPI Arena", "open_h": 59.0, "app_h": 3.5, "counter_h": 2.0, "training_h": 2.0,
               "app_pct": 6}'::jsonb, r::text;
  assert jsonb_array_length(w -> 'venues') = 1, w -> 'venues';
  r := pg_temp.venue_row(p, 'KPI Arena');
  assert r = '{"name": "KPI Arena", "open_h": 84.0, "app_h": 0.0, "counter_h": 0.0, "training_h": 0.0,
               "app_pct": 0}'::jsonb, r::text;
end $$;

-- A venue with no opening hours at all: open is 0 and the app share is null.
do $$
declare
  v uuid := pg_temp.venue('KPI Dark Hours');
  r jsonb;
begin
  perform tests.create_pitch(v, 'Pitch 1');
  perform tests.set_price(v, '5-a-side', 6000);
  delete from public.opening_hours where venue_id = v;
  perform tests.act_as_service_role();
  r := pg_temp.venue_row(pg_temp.kpis('2030-01-14'), 'KPI Dark Hours');
  perform tests.act_as_postgres();
  assert r = '{"name": "KPI Dark Hours", "open_h": 0.0, "app_h": 0.0, "counter_h": 0.0, "training_h": 0.0,
               "app_pct": null}'::jsonb, r::text;
end $$;

-- Only a Monday.
do $$
begin
  perform tests.act_as_service_role();
  assert tests.error_of($q$ select public.founder_kpis('2030-01-15') $q$) = 'not_a_monday';
  assert tests.error_of($q$ select public.founder_kpis(null) $q$) = 'not_a_monday';
  perform tests.act_as_postgres();
end $$;

-- The log: each week once; read back for last week's venues live.
do $$
begin
  perform tests.act_as_service_role();
  assert public.founder_kpis_sent('2030-01-14') is null;
  assert public.founder_kpis_mark_sent('2030-01-14', '{"venues_live": 3}');
  assert not public.founder_kpis_mark_sent('2030-01-14', '{"venues_live": 4}');
  assert public.founder_kpis_sent('2030-01-14') = '{"venues_live": 3}'::jsonb;
  perform tests.act_as_postgres();
end $$;

-- Service role only: signed-in users and anon can't call the functions or
-- read or write the log.
do $$
declare
  v_user uuid := tests.create_user('kpi-nosy@futty.test');
begin
  perform tests.act_as(v_user);
  assert tests.error_of($q$ select public.founder_kpis('2030-01-14') $q$) like 'permission denied%';
  assert tests.error_of($q$ select public.founder_kpis_sent('2030-01-14') $q$) like 'permission denied%';
  assert tests.error_of($q$ select public.founder_kpis_mark_sent('2030-01-21', '{}') $q$) like 'permission denied%';
  assert tests.error_of($q$ select * from public.founder_kpi_emails $q$) like 'permission denied%';
  assert tests.error_of($q$ insert into public.founder_kpi_emails (week_start, kpis) values ('2030-01-28', '{}') $q$)
    like 'permission denied%';
  perform tests.act_as_anon();
  assert tests.error_of($q$ select public.founder_kpis('2030-01-14') $q$) like 'permission denied%';
  assert tests.error_of($q$ select * from public.founder_kpi_emails $q$) like 'permission denied%';
  perform tests.act_as_postgres();
  assert (select relrowsecurity from pg_class where oid = 'public.founder_kpi_emails'::regclass);
end $$;

rollback;
