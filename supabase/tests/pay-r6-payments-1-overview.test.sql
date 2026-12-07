-- R6: my_payments_overview, the top of Payments (docs/specs/13-payments-
-- bookings.md, "Seeing your money (Payments)", "Venue credit"): the total
-- credit, how many venues, and each venue's credit with its expiry, from
-- the same rows and in the same order as my_credit(). soonest_expiring_cents
-- is what expires on the soonest expiry day (Cyprus day).
begin;

do $$
declare
  v_me uuid := tests.create_user('r6-overview-me@futty.test');
  v_other uuid := tests.create_user('r6-overview-other@futty.test');
  v_a uuid := tests.create_venue(p_pitches => 1);
  v_b uuid := tests.create_venue(p_pitches => 1);
  v_day timestamptz := (((now() at time zone 'Asia/Nicosia')::date + 200) + time '09:00') at time zone 'Asia/Nicosia';
  o jsonb;
  c jsonb;
begin
  -- Nothing yet.
  perform tests.act_as(v_me);
  o := public.my_payments_overview();
  assert o = jsonb_build_object('total_credit_cents', 0, 'venue_count', 0, 'venues', '[]'::jsonb),
    format('no credit, got %s', o);
  perform tests.act_as_postgres();

  -- Venue A: 500 and 300 expiring the same Cyprus day (09:00 and 23:30),
  -- 200 later. Venue B: 480 expiring sooner than anything at A.
  insert into public.venue_credits (profile_id, venue_id, amount_cents, remaining_cents, source, source_booking_id,
                                    issued_at, expires_at)
  values (v_me, v_a, 500, 500, 'player_cancelled', gen_random_uuid(), now(), v_day),
         (v_me, v_a, 300, 300, 'venue_cancelled', gen_random_uuid(), now(), v_day + interval '14 hours 30 minutes'),
         (v_me, v_a, 400, 200, 'booking_cancelled', gen_random_uuid(), now(), v_day + interval '20 days'),
         (v_me, v_b, 480, 480, 'player_cancelled', gen_random_uuid(), now(), v_day - interval '30 days'),
         -- Spent, expired, or someone else's: left out.
         (v_me, v_b, 300, 0, 'player_cancelled', gen_random_uuid(), now(), v_day - interval '40 days'),
         (v_other, v_a, 900, 900, 'player_cancelled', gen_random_uuid(), now(), v_day);
  perform tests.give_credit(v_me, v_b, 700, interval '13 months');

  perform tests.act_as(v_me);
  o := public.my_payments_overview();
  c := public.my_credit();
  assert (o ->> 'total_credit_cents')::integer = 1480, format('500 + 300 + 200 + 480, got %s', o);
  assert (o ->> 'venue_count')::integer = 2, 'two venues';
  -- C1 adds on_hold_cents (per venue) and on_hold (per credit) to the overview.
  assert (select jsonb_agg((v - 'soonest_expires_at' - 'soonest_expiring_cents' - 'on_hold_cents')
                           || jsonb_build_object('credits', (select jsonb_agg(x - 'on_hold' order by i)
                                                             from jsonb_array_elements(v -> 'credits') with ordinality e(x, i))))
          from jsonb_array_elements(o -> 'venues') v) = c,
    format('the same rows and order as my_credit: %s vs %s', o -> 'venues', c);
  assert not exists (select 1 from jsonb_array_elements(o -> 'venues') v
                     where (v ->> 'on_hold_cents')::integer <> 0
                        or exists (select 1 from jsonb_array_elements(v -> 'credits') x where (x ->> 'on_hold')::boolean)),
    'C1: nothing on hold';
  assert (o -> 'venues' -> 0 ->> 'venue_id')::uuid = v_b, 'the venue whose credit expires soonest first';
  assert o -> 'venues' -> 0 @> jsonb_build_object('available_cents', 480, 'soonest_expiring_cents', 480),
    'all of B''s credit expires on its soonest day';
  assert (o -> 'venues' -> 0 ->> 'soonest_expires_at')::timestamptz = v_day - interval '30 days', 'with that date';
  assert o -> 'venues' -> 1 @> jsonb_build_object('available_cents', 1000, 'soonest_expiring_cents', 800),
    format('500 + 300 expire on A''s soonest day, the 200 later; got %s', o -> 'venues' -> 1);
  assert (o -> 'venues' -> 1 ->> 'soonest_expires_at')::timestamptz = v_day, 'A''s soonest expiry';
  assert jsonb_array_length(o -> 'venues' -> 1 -> 'credits') = 3
         and (o -> 'venues' -> 1 -> 'credits' -> 0 ->> 'remaining_cents')::integer = 500,
    'each credit, soonest first';
  assert o -> 'venues' -> 1 ->> 'venue_name' like 'Test venue%', 'with the venue''s name';

  perform tests.act_as(v_other);
  assert (public.my_payments_overview() ->> 'total_credit_cents')::integer = 900, 'another player sees only theirs';
  perform tests.act_as_postgres();
end $$;

rollback;
