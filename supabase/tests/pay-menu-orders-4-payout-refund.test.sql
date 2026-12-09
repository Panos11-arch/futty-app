-- P3a: an order's money at payout, and Refund order
-- (docs/specs/13-payments-bookings.md, "In-app orders from the venue's
-- menu"; Panos, 9 December: the items total goes out with its booking's
-- payout):
--   1. the payout includes the items total: a €60 pay-all game (€59.50 after
--      the venue's €0.50 app fee) and a €5.00 order: €64.50 in one transfer,
--      as the ledger says;
--   2. Refund order (the venue's staff only): the player gets €5.33 back
--      (items and service fee), the venue owes Stripe's €0.33, taken from the
--      booking's payout (€59.17), the payable settled by it; refused a second
--      time, refused after the order's money was paid out; the player told;
--   3. an order refunded before kickoff whose booking is then paid out.
begin;

-- A €60 pay-all booking on p_day 22:00-23:00 at a connected venue owned by
-- p_owner, paid by its booker 2 hours before.
create function pg_temp.mo_pay_all(p_owner uuid, p_label text)
returns public.venue_bookings
language plpgsql
as $$
declare
  v_venue uuid := tests.create_venue(p_owner => p_owner, p_pitches => 1);
  v_booking public.venue_bookings;
begin
  perform tests.set_price(v_venue, '5-a-side', 6000);
  perform tests.connect_venue(v_venue);
  v_booking := tests.booking_with_players(tests.create_user(p_label || '-booker@futty.test'), v_venue, 'pay_all', 0,
                                          tests.cyprus_today() + 3, '22:00', '23:00', p_label => p_label, p_policy => 'new');
  perform tests.pay_ago((tests.player(v_booking.id, 0)).id, 'pi_' || p_label || '_0', interval '2 hours');
  select * into v_booking from public.venue_bookings where id = v_booking.id;
  return v_booking;
end;
$$;

-- The match moved so it ended 3 hours ago; an order after the match, paid a
-- minute before it ended (on its Cyprus day).
create function pg_temp.mo_order_after_match(p_booking uuid, p_item uuid)
returns public.venue_orders
language plpgsql
as $$
declare
  v_booking public.venue_bookings;
  v_order public.venue_orders;
begin
  perform tests.end_match(p_booking);
  select * into v_booking from public.venue_bookings where id = p_booking;
  perform tests.act_as_service_role();
  v_order := tests.mo_paid_order((tests.player(p_booking, 0)).profile_id, p_booking, tests.mo_items(p_item),
                                 public.booking_ends_at(v_booking.booking_day, v_booking.end_time) - interval '1 minute',
                                 'after_match');
  perform tests.act_as_postgres();
  return v_order;
end;
$$;

-- 1. The payout includes the items total.
do $$
declare
  v_owner uuid := tests.create_user('mo4-payout-owner@futty.test');
  v_booking public.venue_bookings := pg_temp.mo_pay_all(v_owner, 'mo4-payout');
  v_order public.venue_orders;
begin
  v_order := pg_temp.mo_order_after_match(v_booking.id, tests.mo_item(v_booking.venue_id, 'Toast', 500));
  assert (v_order.status, v_order.total_cents) = ('paid', 533), format('paid €5.33; got %s', row_to_json(v_order));
  assert tests.run_payouts() = 1, 'one transfer for the booking';
  assert tests.payout_amounts(v_booking.venue_id) = array[6450],
    format('€59.50 for the game + €5.00 for the order; got %s', tests.payout_amounts(v_booking.venue_id));
  assert tests.transferred(v_booking.id) = tests.venue_earned(v_booking.id), 'what the ledger says';
  assert exists (select 1 from public.venue_payout_items i join public.money_ledger l on l.id = i.ledger_id
                 where l.venue_order_id = v_order.id and l.kind = 'capture'), 'the order''s capture is in it';
  assert (select balanced from public.money_balance(v_booking.id)), 'the books balance';

  -- Refund order is refused once its money was paid out.
  assert tests.error_of(format('select public.venue_order_refund_by_venue(%L, %L)', v_owner, v_order.id)) = 'order_paid_out',
    'refused after payout';
  assert (select (status, refund_cents) from public.venue_orders where id = v_order.id) = ('paid'::text, 0), 'unchanged';
end $$;

-- 2. Refund order: staff only, in full, the venue owes Stripe's fee, once.
do $$
declare
  v_owner uuid := tests.create_user('mo4-refund-owner@futty.test');
  v_other_owner uuid := tests.create_user('mo4-refund-other@futty.test');
  v_booking public.venue_bookings := pg_temp.mo_pay_all(v_owner, 'mo4-refund');
  v_booker uuid := (tests.player(v_booking.id, 0)).profile_id;
  v_order public.venue_orders;
  v_done jsonb;
  v_books record;
  v_note public.notifications;
  v_sql text := 'select public.venue_order_refund_by_venue(%L, %L)';
begin
  perform tests.create_venue(p_owner => v_other_owner);
  v_order := pg_temp.mo_order_after_match(v_booking.id, tests.mo_item(v_booking.venue_id, 'Toast', 500));

  perform tests.act_as_service_role();
  assert tests.error_of(format(v_sql, v_booker, v_order.id)) = 'not_venue_staff', 'not the player';
  assert tests.error_of(format(v_sql, v_other_owner, v_order.id)) = 'not_venue_staff', 'not another venue''s staff';
  assert tests.error_of(format(v_sql, v_owner, gen_random_uuid())) = 'order_not_found', 'no such order';
  v_done := public.venue_order_refund_by_venue(v_owner, v_order.id);
  assert v_done @> '{"refund_reason": "venue_refund", "refund_cents": 533}', format('€5.33 back; got %s', v_done);
  assert tests.error_of(format(v_sql, v_owner, v_order.id)) = 'order_already_refunded', 'refused twice';
  assert exists (select 1 from public.venue_order_refunds_due(v_order.id) d where d.amount_cents = 533), 'due at Stripe';
  perform tests.act_as_postgres();
  assert tests.run_payouts() = 0, 'the booking waits while the refund is due';

  perform tests.act_as_service_role();
  assert tests.mo_refunded(v_order.id), 'Stripe refunded it';
  assert tests.error_of(format(v_sql, v_owner, v_order.id)) = 'order_already_refunded', 'still refused';
  perform tests.act_as_postgres();

  select * into v_books from tests.order_books(v_order.id);
  assert (v_books.taken, v_books.refunded, v_books.venue, v_books.futty, v_books.stripe) = (533, 533, -33, 0, 33),
    format('all back; the venue owes Stripe''s €0.33, Futty 0; got %s', row_to_json(v_books));
  assert (select (amount_cents, reason, settled_at is null) from public.venue_payables where venue_order_id = v_order.id)
         = (33, 'venue_order_stripe_fee'::text, true), 'a venue payable, not settled yet';
  assert (select reason from public.money_ledger where venue_order_id = v_order.id and kind = 'refund')
         = 'order_refunded_by_venue', 'the refund carries its reason';

  -- Taken from the next payout: the booking's.
  assert tests.run_payouts() = 1, 'then the payout';
  assert tests.payout_amounts(v_booking.venue_id) = array[5917],
    format('€59.50 less Stripe''s €0.33; got %s', tests.payout_amounts(v_booking.venue_id));
  assert (select settled_at is not null from public.venue_payables where venue_order_id = v_order.id), 'the payable settled';
  assert (select balanced from public.money_balance(v_booking.id)), 'the books balance';

  -- The player told once, in the values.
  assert tests.notified(v_booker, 'venue_order_refunded') = 1, 'told once';
  select * into v_note from public.notifications n
  where n.profile_id = v_booker and n.type = 'venue_order_refunded' and n.data ->> 'orderId' = v_order.id::text;
  assert v_note.data @> '{"words": "values", "variant": "venue_refund", "amount_cents": 533, "kept_cents": 0}',
    format('with its values; got %s', v_note.data);
  assert v_note.body = format('%s refunded your order: €5.33 is going back to your card.', v_note.data ->> 'venue'), v_note.body;
end $$;

-- 3. An order refunded in the free hour before the game; the game then goes
-- ahead and its payout carries the venue's payable.
do $$
declare
  v_owner uuid := tests.create_user('mo4-early-owner@futty.test');
  v_booking public.venue_bookings := pg_temp.mo_pay_all(v_owner, 'mo4-early');
  v_booker uuid := (tests.player(v_booking.id, 0)).profile_id;
  v_order public.venue_orders;
begin
  perform tests.act_as_service_role();
  v_order := tests.mo_paid_order(v_booker, v_booking.id, tests.mo_items(tests.mo_item(v_booking.venue_id, 'Toast', 500)),
                                 tests.mo_at(v_booking, '08:00'));
  perform public.venue_order_cancel(v_booker, v_order.id, tests.mo_at(v_booking, '08:20'));
  assert tests.mo_refunded(v_order.id), 'free hour: all back';
  perform tests.act_as_postgres();
  perform tests.end_match(v_booking.id);
  assert tests.run_payouts() = 1, 'the payout';
  assert tests.payout_amounts(v_booking.venue_id) = array[5917],
    format('€59.50 less Stripe''s €0.33 on the refunded order; got %s', tests.payout_amounts(v_booking.venue_id));
  assert (select balanced from public.money_balance(v_booking.id)), 'the books balance';
end $$;

do $$ begin raise notice 'pay-menu-orders-4-payout-refund: passed'; end $$;
rollback;
