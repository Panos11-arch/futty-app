-- Bug hunt 15 December (venue report, 8): each «Πριν από τις εκκαθαρίσεις
-- Futty» row of venue_payouts_overview carries the booking's Cyprus day,
-- start time and venue name (the app writes the line in the venue's
-- language), keeps booking_label for older apps, and the rows come by
-- day desc, then start time desc. Staff of the venue only.
begin;

do $$
declare
  v_owner uuid := tests.create_user('pbf-owner@futty.test');
  v_stranger uuid := tests.create_user('pbf-stranger@futty.test');
  v_venue uuid;
  v_early public.venue_bookings;  -- made first, played last
  v_late public.venue_bookings;   -- made last, played first-day at 18:00
  v_mid public.venue_bookings;    -- same day as v_late, 20:00
  v_rows jsonb;
  v_refused boolean := false;
  i integer;
begin
  v_venue := tests.create_venue(p_owner => v_owner, p_pitches => 2);
  update public.venues set name = 'Λατσιά Arena' where id = v_venue;
  perform tests.set_price(v_venue, '5-a-side', 6000);

  v_early := tests.booking_with_players(tests.create_user('pbf-b1@futty.test'), v_venue, 'each_pays_own_spot', 9,
                                        tests.cyprus_today() + 5, '10:00', '11:00', 'pbf-1');
  v_late := tests.booking_with_players(tests.create_user('pbf-b2@futty.test'), v_venue, 'each_pays_own_spot', 9,
                                       tests.cyprus_today() + 2, '18:00', '19:00', 'pbf-2');
  v_mid := tests.booking_with_players(tests.create_user('pbf-b3@futty.test'), v_venue, 'each_pays_own_spot', 9,
                                      tests.cyprus_today() + 2, '20:00', '21:00', 'pbf-3');
  for i in 0 .. 9 loop
    perform tests.pay_ago((tests.player(v_early.id, i)).id, 'pi_pbf_1_' || i, interval '2 hours');
    perform tests.pay_ago((tests.player(v_late.id, i)).id, 'pi_pbf_2_' || i, interval '2 hours');
    perform tests.pay_ago((tests.player(v_mid.id, i)).id, 'pi_pbf_3_' || i, interval '2 hours');
  end loop;
  -- Made in the opposite order to when they're played.
  update public.venue_bookings set created_at = now() - interval '3 days' where id = v_early.id;
  update public.venue_bookings set created_at = now() - interval '2 days' where id = v_mid.id;
  update public.venue_bookings set created_at = now() - interval '1 day' where id = v_late.id;
  update public.venues set payouts_from = null where id = v_venue;

  perform tests.act_as(v_owner);
  v_rows := public.venue_payouts_overview(v_venue) -> 'before_payouts';
  perform tests.act_as_postgres();

  assert jsonb_array_length(v_rows) = 3, format('three rows, got %s', v_rows);
  assert (select array_agg((r ->> 'booking_id')::uuid order by o) from jsonb_array_elements(v_rows) with ordinality x(r, o))
         = array[v_early.id, v_mid.id, v_late.id],
    format('day desc, then start time desc (not when made), got %s', v_rows);
  assert v_rows -> 0 = jsonb_build_object(
           'booking_id', v_early.id,
           'label', public.booking_label((select b from public.venue_bookings b where b.id = v_early.id)),
           'venue_cents', 6000,
           'booking_day', tests.cyprus_today() + 5,
           'start_time', '10:00:00',
           'venue_name', 'Λατσιά Arena'),
    format('day, start time (Cyprus, as stored), venue name, and the old label, got %s', v_rows -> 0);
  assert v_rows -> 1 ->> 'start_time' = '20:00:00' and v_rows -> 2 ->> 'start_time' = '18:00:00'
         and v_rows -> 1 ->> 'booking_day' = (tests.cyprus_today() + 2)::text,
    format('same day: 20:00 before 18:00, got %s', v_rows);

  -- Not staff of the venue: refused.
  perform tests.act_as(v_stranger);
  begin
    perform public.venue_payouts_overview(v_venue);
  exception when others then
    v_refused := sqlerrm = 'not_venue_staff';
  end;
  perform tests.act_as_postgres();
  assert v_refused, 'a non-staff caller is refused';

  -- Signed out: no execute.
  perform tests.act_as_anon();
  v_refused := false;
  begin
    perform public.venue_payouts_overview(v_venue);
  exception when insufficient_privilege then
    v_refused := true;
  end;
  perform tests.act_as_postgres();
  assert v_refused, 'anon has no execute';
end $$;

-- Still security definer with an empty search_path, and not callable by anon.
do $$
begin
  assert (select prosecdef and proconfig @> array['search_path=""']
          from pg_proc where oid = 'public.venue_payouts_overview(uuid)'::regprocedure),
    'security definer, search_path = ''''';
  assert not has_function_privilege('anon', 'public.venue_payouts_overview(uuid)', 'execute'), 'anon: no';
  assert has_function_privilege('authenticated', 'public.venue_payouts_overview(uuid)', 'execute'), 'authenticated: yes';
end $$;

rollback;
