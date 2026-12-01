-- The founder KPIs leave out the demo venue (spec 13 "Demo venue"): it isn't
-- a live venue, its hours aren't counted, and a booking there, paid at the
-- venue, changes no founder KPI. A booking at any other venue still counts.
begin;

do $$
declare
  v_booker uuid := tests.create_user('kpi-demo-booker@futty.test');
  v_joiner uuid := tests.create_user('kpi-demo-joiner@futty.test');
  v_day date := tests.cyprus_today() + 1;
  -- The week the booking is made in, and the week it's played in.
  v_this_week date := tests.cyprus_today() - (extract(isodow from tests.cyprus_today())::integer - 1);
  v_play_week date := v_day - (extract(isodow from v_day)::integer - 1);
  v_before_made jsonb;
  v_before_played jsonb;
  v_after jsonb;
  v_demo uuid;
  v_other uuid;
  v_booking public.venue_bookings;
begin
  perform tests.act_as_service_role();
  v_before_made := public.founder_kpis(v_this_week);
  v_before_played := public.founder_kpis(v_play_week);
  perform tests.act_as_postgres();

  -- The demo venue: live, with a pitch and a price, so it would count as a
  -- live venue with open hours if it weren't left out.
  v_demo := tests.create_venue();
  update public.venues set is_demo = true, is_live = true where id = v_demo;

  -- A booking there, paid at the venue by the booker and a player who joins.
  perform tests.act_as(v_booker);
  v_booking := public.book_slot(v_demo, v_day, '12:00', '13:00', 1, '5-a-side', 5,
                                'each_pays_responsible', null, null, 'whole', false);
  perform public.pay_demo_share((tests.share_of(v_booking.id, v_booker)).id);
  perform tests.act_as_postgres();
  perform tests.join_booking(v_booking.id, v_joiner);
  perform tests.act_as(v_joiner);
  perform public.pay_demo_share((tests.share_of(v_booking.id, v_joiner)).id);
  perform tests.act_as_postgres();

  perform tests.act_as_service_role();
  assert not exists (select 1 from public.founder_kpi_bookings() b where b.id = v_booking.id),
    'founder_kpi_bookings leaves out the demo booking';
  v_after := public.founder_kpis(v_this_week);
  assert v_after = v_before_made, format('the week it was made: no KPI changes, %s became %s', v_before_made, v_after);
  v_after := public.founder_kpis(v_play_week);
  assert v_after = v_before_played, format('the week it is played: no KPI changes, %s became %s', v_before_played, v_after);
  perform tests.act_as_postgres();

  -- Cancelled, it still changes nothing.
  perform tests.act_as_service_role();
  perform public.cancel_booking_internal(v_booking.id, 'whole_team', v_booker,
                                         public.cancellation_plan(v_booking.id, 'whole_team', v_booker, now()) ->> 'quote');
  assert public.founder_kpis(v_this_week) = v_before_made, 'cancelled: the week it was made is unchanged';
  assert public.founder_kpis(v_play_week) = v_before_played, 'cancelled: the week it is played is unchanged';
  perform tests.act_as_postgres();

  -- The same booking at another venue counts, as before.
  v_other := tests.create_venue();
  perform tests.act_as(v_booker);
  v_booking := public.book_slot(v_other, v_day, '12:00', '13:00', 1, '5-a-side', 5,
                                'each_pays_responsible', null, null, 'whole', false);
  perform tests.act_as_postgres();
  perform tests.act_as_service_role();
  assert exists (select 1 from public.founder_kpi_bookings() b where b.id = v_booking.id), 'another venue''s booking counts';
  v_after := public.founder_kpis(v_this_week);
  assert (v_after -> 'bookings' ->> 'made')::integer = (v_before_made -> 'bookings' ->> 'made')::integer + 1,
    format('made goes up by one at another venue, got %s', v_after -> 'bookings');
  perform tests.act_as_postgres();
end $$;

select 'pay demo venue founder kpis passed' as result;

rollback;
