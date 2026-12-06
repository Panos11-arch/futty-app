-- D1: the demo venue never shows anything to pay (spec 13 "Demo venue",
-- decided by Panos 1 December: no cash prompt, tick, collection, top-up,
-- debt, refund, credit, payout or ledger row, and no Stripe call). my_owed
-- lists nothing for a booking there, in any branch, and pay-owed's planners
-- refuse it (demo_not_available) before any Stripe call. Every other venue
-- is unchanged.
begin;

-- The demo venue (as pay-demo-venue.test.sql makes it).
create function tests.d1_demo_venue()
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid := (select v.id from public.venues v where v.is_demo);
begin
  update public.app_rules set demo_venue_visibility = 'everyone';
  if v_id is null then
    v_id := tests.create_venue();
    update public.venues set is_demo = true, name = 'Demo Arena', city = 'Nicosia', is_live = true where id = v_id;
  end if;
  return v_id;
end;
$$;

-- my_owed as p_user.
create function tests.d1_owed(p_user uuid)
returns jsonb
language plpgsql
as $$
declare
  v jsonb;
begin
  perform tests.act_as(p_user);
  v := public.my_owed();
  perform tests.act_as_postgres();
  return v;
end;
$$;

-- The demo venue: nothing owed before or after the game, and nothing payable.
do $$
declare
  v_demo uuid := tests.d1_demo_venue();
  v_booker uuid := tests.create_user('d1-booker@futty.test');
  v_joiner uuid := tests.create_user('d1-joiner@futty.test');
  v_late uuid := tests.create_user('d1-late@futty.test');
  v_booking public.venue_bookings;
  v_share public.booking_payment_shares;
  v_debt uuid;
  o jsonb;
  v_error text;
begin
  perform tests.set_price(v_demo, '5-a-side', 6000);
  perform tests.act_as(v_booker);
  v_booking := public.book_slot(v_demo, tests.cyprus_today() + 2, '12:00', '13:00', 1, '5-a-side', 5,
                                'each_pays_responsible', null, null, 'whole', false);
  perform tests.act_as_postgres();
  perform tests.act_as(v_booker);
  perform public.pay_demo_share((tests.share_of(v_booking.id, v_booker)).id);
  perform tests.act_as_postgres();
  perform tests.join_booking(v_booking.id, v_joiner);
  perform tests.join_booking(v_booking.id, v_late);
  perform tests.act_as(v_joiner);
  perform public.pay_demo_share((tests.share_of(v_booking.id, v_joiner)).id);
  perform tests.act_as_postgres();

  -- Before the game: a player who joined and hasn't paid at the venue yet has no payment_due.
  o := tests.d1_owed(v_late);
  assert o -> 'payments' = '[]'::jsonb, format('demo: no payment_due before the game, got %s', o);

  -- After the game, cash not ticked (nobody can tick there): no cash_unpaid.
  perform tests.set_kickoff(v_booking.id, now() - interval '2 hours');
  o := tests.d1_owed(v_joiner);
  assert o -> 'payments' = '[]'::jsonb, format('demo: no cash_unpaid for the joiner, got %s', o);
  o := tests.d1_owed(v_booker);
  assert o -> 'payments' = '[]'::jsonb, format('demo: no cash_unpaid for the booker, got %s', o);
  assert o -> 'debts' = '[]'::jsonb and (o ->> 'debt_cents')::integer = 0, format('demo: no debt, got %s', o);

  -- Paying it by card is refused before any Stripe call (pay-owed plans as the service role).
  v_share := tests.share_of(v_booking.id, v_joiner);
  perform tests.act_as_service_role();
  v_error := tests.error_of(format('select public.plan_cash_payment(%L, %L)', v_share.id, v_joiner));
  assert v_error = 'demo_not_available', 'demo cash part refused, got ' || coalesce(v_error, 'no error');
  perform tests.act_as_postgres();

  -- Even a debt row there (none is ever made: this checks the guard) is neither listed nor payable.
  insert into public.venue_debts (profile_id, owed_to, venue_id, booking_id, amount_cents, venue_cents, futty_cents, reason)
  values (v_joiner, 'venue', v_demo, v_booking.id, 600, 600, 0, 'cash_unpaid')
  returning id into v_debt;
  o := tests.d1_owed(v_joiner);
  assert o -> 'debts' = '[]'::jsonb and (o ->> 'debt_cents')::integer = 0, format('demo: a debt there is not listed, got %s', o);
  perform tests.act_as_service_role();
  v_error := tests.error_of(format('select public.plan_debt_payment(%L, %L)', v_debt, v_joiner));
  assert v_error = 'demo_not_available', 'demo debt refused, got ' || coalesce(v_error, 'no error');
  perform tests.act_as_postgres();
  -- One owed to Futty (no venue on the debt) for a demo booking: the same.
  insert into public.venue_debts (profile_id, owed_to, venue_id, booking_id, amount_cents, venue_cents, futty_cents, reason)
  values (v_joiner, 'futty', null, v_booking.id, 45, 0, 45, 'cancellation_fee')
  returning id into v_debt;
  o := tests.d1_owed(v_joiner);
  assert o -> 'debts' = '[]'::jsonb and (o ->> 'debt_cents')::integer = 0, format('demo: a Futty debt there is not listed, got %s', o);
  perform tests.act_as_service_role();
  v_error := tests.error_of(format('select public.plan_debt_payment(%L, %L)', v_debt, v_joiner));
  assert v_error = 'demo_not_available', 'demo Futty debt refused, got ' || coalesce(v_error, 'no error');
  perform tests.act_as_postgres();
end $$;

-- Any other venue, unchanged: the unticked cash part is owed (EUR 60 pitch,
-- 3 of 10 played: EUR 20.00), it can be planned, and a debt is listed and payable.
do $$
declare
  v_booker uuid := tests.create_user('d1-normal-booker@futty.test');
  v_venue uuid := tests.create_venue(p_pitches => 2);
  v_booking public.venue_bookings;
  v_player public.booking_payment_shares;
  v_debt uuid;
  v_plan jsonb;
  o jsonb;
begin
  perform tests.set_price(v_venue, '5-a-side', 6000);
  v_booking := tests.booking_with_players(v_booker, v_venue, 'each_pays_own_spot', 2, tests.cyprus_today() + 3,
                                          '12:00', '13:00', 'd1-normal');
  perform tests.hold_share((tests.player(v_booking.id, 0)).id, 'pi_d1_booker', p_method => 'cash');
  v_player := tests.player(v_booking.id, 1);
  perform tests.hold_share(v_player.id, 'pi_d1_player', p_method => 'cash');
  perform tests.set_kickoff(v_booking.id, now() - interval '45 minutes');

  o := tests.d1_owed(v_player.profile_id);
  assert jsonb_array_length(o -> 'payments') = 1
     and o -> 'payments' -> 0 ->> 'kind' = 'cash_unpaid'
     and (o -> 'payments' -> 0 ->> 'amount_cents')::integer = 2000,
    format('normal venue: cash_unpaid EUR 20.00 as before, got %s', o);

  perform tests.act_as_service_role();
  v_plan := public.plan_cash_payment(v_player.id, v_player.profile_id);
  assert (v_plan ->> 'amount_cents')::integer = 2000, format('normal venue: planned EUR 20.00, got %s', v_plan);
  perform tests.act_as_postgres();

  insert into public.venue_debts (profile_id, owed_to, venue_id, booking_id, amount_cents, venue_cents, futty_cents, reason)
  values (v_player.profile_id, 'venue', v_venue, v_booking.id, 645, 600, 45, 'unpaid_share')
  returning id into v_debt;
  o := tests.d1_owed(v_player.profile_id);
  assert jsonb_array_length(o -> 'debts') = 1 and (o ->> 'debt_cents')::integer = 645,
    format('normal venue: the debt listed, EUR 6.45, got %s', o);
  perform tests.act_as_service_role();
  v_plan := public.plan_debt_payment(v_debt, v_player.profile_id);
  assert (v_plan ->> 'amount_cents')::integer = 645, format('normal venue: debt planned EUR 6.45, got %s', v_plan);
  perform tests.act_as_postgres();
end $$;

-- Who may call them, unchanged.
do $$
declare
  v_error text;
begin
  v_error := tests.error_as(null, 'select public.my_owed()');
  assert v_error = 'not_authenticated', 'my_owed signed out, got ' || coalesce(v_error, 'no error');
  perform tests.act_as_anon();
  assert tests.error_of('select public.my_owed()') like 'permission denied%', 'anon cannot read my_owed';
  perform tests.act_as_postgres();
  v_error := tests.error_as(tests.create_user('d1-player@futty.test'),
    format('select public.plan_debt_payment(%L, %L)', gen_random_uuid(), gen_random_uuid()));
  assert v_error like 'permission denied%', 'plan_debt_payment is service-role only, got ' || coalesce(v_error, 'no error');
end $$;

rollback;
