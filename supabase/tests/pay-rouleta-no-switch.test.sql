-- A La Rouleta never switches format (docs/specs/13-payments-bookings.md,
-- "Switching after booking" and "La Rouleta quick tournaments"; Panos, 11
-- December): 4 teams on two pitches of the same format, so 5 v 5 <-> 6 v 6
-- and 7 v 7 -> 5 v 5 never apply.
--   1. booking_switch_info shows nothing to the booker or to a team captain,
--      just after booking (1 of 20 places taken) and once 4 teams are in;
--   2. switch_players_per_side(..., 5) and (..., 6) on it raise not_switchable;
--   3. an ordinary 5-a-side still switches to 6 v 6, and a 7 v 7 on two
--      pitches combined still switches to 5 v 5.
begin;
-- N4c-1e2: each money notice written here rebuilds word for word from the app's words (helpers.sql).
select tests.words_guard();

-- 1 and 2. A La Rouleta, as the bug page showed it, then full.
do $$
declare
  v_venue uuid := tests.rl_venue('rlns');
  v_booker_team uuid[] := tests.rl_team('rlns-t1', 5);
  v_booking uuid;
  v_captain uuid;
begin
  update public.venues set allows_6v6_on_5s = true where id = v_venue;
  v_booking := tests.rl_book(v_booker_team, v_venue);
  assert (select booking_kind from public.venue_bookings where id = v_booking) = 'la_rouleta', 'a La Rouleta';
  assert public.booking_spots_taken(v_booking) = 1, 'just the booker: 1 of 20 places taken';

  -- What the booking page reads: nothing to switch.
  assert public.booking_switch_info(v_booking, v_booker_team[2]) is null,
    format('no switch for the booker, got %s', public.booking_switch_info(v_booking, v_booker_team[2]));
  assert public.switch_refusal((select b from public.venue_bookings b where b.id = v_booking), v_booker_team[2], 5)
         = 'not_switchable', 'refused to 5 v 5';
  assert public.switch_refusal((select b from public.venue_bookings b where b.id = v_booking), v_booker_team[2], 6)
         = 'not_switchable', 'refused to 6 v 6';

  -- Called directly, the switch is refused both ways.
  assert tests.error_as(v_booker_team[2], format('select public.switch_players_per_side(%L, 5)', v_booking))
         = 'not_switchable', 'switch_players_per_side(..., 5) refused';
  assert tests.error_as(v_booker_team[2], format('select public.switch_players_per_side(%L, 6)', v_booking))
         = 'not_switchable', 'switch_players_per_side(..., 6) refused';

  -- Every team in: still nothing, for the booker and for another captain.
  perform tests.rl_join(v_booking, v_booker_team);
  for i in 2 .. 4 loop
    perform tests.rl_join(v_booking, tests.rl_team(format('rlns-t%s', i), 5));
  end loop;
  v_captain := (select s.profile_id from public.booking_payment_shares s
                join public.team_members tm on tm.profile_id = s.profile_id and tm.role = 'captain'
                where s.booking_id = v_booking and s.profile_id <> v_booker_team[2] limit 1);
  assert v_captain is not null, 'another team''s captain is in';
  assert public.booking_switch_info(v_booking, v_booker_team[2]) is null, 'full: no switch for the booker';
  assert public.booking_switch_info(v_booking, v_captain) is null, 'no switch for a team captain';
  assert tests.error_as(v_booker_team[2], format('select public.switch_players_per_side(%L, 5)', v_booking))
         = 'not_switchable', 'full: still refused to 5 v 5';
  assert tests.error_as(v_captain, format('select public.switch_players_per_side(%L, 6)', v_booking))
         = 'not_switchable', 'a captain is refused too';
  assert (select (capacity, switched_at) from public.venue_bookings where id = v_booking) = (20, null::timestamptz),
    'the booking is unchanged';
end $$;

-- 3a. An ordinary 5-a-side still switches to 6 v 6.
do $$
declare
  v_booker uuid := tests.create_user('rlns-five-booker@futty.test');
  v_venue uuid := tests.create_venue(p_pitches => 1);
  v_booking public.venue_bookings;
  v_result jsonb;
  i integer;
begin
  perform tests.set_price(v_venue, '5-a-side', 6000);
  update public.venues set allows_6v6_on_5s = true where id = v_venue;
  v_booking := tests.booking_with_players(v_booker, v_venue, 'each_pays_own_spot', 9, tests.cyprus_today() + 3,
                                          p_label => 'rlns-five');
  for i in 0 .. 9 loop
    perform tests.pay_ago((tests.player(v_booking.id, i)).id, 'pi_rlns_five_' || i, interval '2 hours');
  end loop;
  assert public.booking_switch_info(v_booking.id, v_booker) @> '{"can_switch": true, "to_players_per_side": 6}',
    format('the 5 v 5 booker is offered 6 v 6, got %s', public.booking_switch_info(v_booking.id, v_booker));
  v_result := tests.switch(v_booking.id, 6);
  assert (v_result ->> 'capacity')::integer = 12, format('now 12 spots, got %s', v_result);
end $$;

-- 3b. A 7 v 7 on two 5-a-side pitches combined still switches to 5 v 5.
do $$
declare
  v_owner uuid := tests.create_user('rlns-seven-owner@futty.test');
  v_venue uuid := tests.create_venue(p_owner => v_owner, p_pitches => 2);
  v_booking public.venue_bookings;
  v_result jsonb;
  i integer;
begin
  update public.profiles set role = 'venue_owner' where id = v_owner;
  perform tests.set_price(v_venue, '7-a-side', 10000);
  perform tests.set_price(v_venue, '5-a-side', 6000);
  perform tests.act_as(tests.create_user('rlns-seven-booker@futty.test'));
  v_booking := public.book_slot(v_venue, tests.cyprus_today() + 3, '12:00', '13:00', 2, '7-a-side', 5, 'each_pays_own_spot');
  perform tests.act_as_postgres();
  for i in 1 .. 9 loop
    perform public.add_booking_share_internal(v_booking.id, tests.create_user(format('rlns-seven-%s@futty.test', i)));
  end loop;
  for i in 0 .. 9 loop
    perform tests.pay_ago((tests.player(v_booking.id, i)).id, 'pi_rlns_seven_' || i, interval '2 hours');
  end loop;
  assert public.booking_switch_info(v_booking.id, v_booking.created_by)
         @> '{"can_switch": true, "from_players_per_side": 7, "to_players_per_side": 5}',
    format('the 7 v 7 booker is offered 5 v 5, got %s', public.booking_switch_info(v_booking.id, v_booking.created_by));
  v_result := tests.switch(v_booking.id, 5);
  assert (select (capacity, switched_at is not null) from public.venue_bookings where id = v_booking.id) = (10, true),
    format('now 5 v 5, got %s', v_result);
end $$;

select 'pay-rouleta-no-switch: passed' as result;
rollback;
