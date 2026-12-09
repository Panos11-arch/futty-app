-- P3a: cancelling an order (docs/specs/13-payments-bookings.md, "In-app
-- orders from the venue's menu": "an order follows the booking's
-- cancellation policy (the venue's cutoff). A cancelled game refunds its
-- orders."; "Stripe's fee on a full refund"). The booking kicks off at 22:00
-- on a 12-hour cutoff (10:00) with a €0.50 fee; the order is €5.00 + €0.33 =
-- €5.33, Stripe's fee €0.33:
--   1. the free hour (paid 08:00, cancelled 08:30): €5.33 back, the venue
--      owes Stripe's €0.33 from its next payout;
--   2. window 2 (09:30, and exactly at the 10:00 cutoff): €0.50 kept by
--      Futty (€0.17 after Stripe's €0.33), €4.83 back, the venue nothing;
--   3. after the cutoff (10:01), or paid inside it: nothing back;
--   4. the booking cancelled (by the venue, by the booker for the team) or the
--      player's own spot cancelled: his orders back in full, the venue owes
--      Stripe's fee, a late-cancelled order too;
--   5. the player is told once for each reason, in the N4c-1a values;
--   6. who can cancel what.
-- Every case's books balance (money_balance).
begin;

-- 1-3. The windows.
do $$
declare
  v_owner uuid := tests.create_user('mo3-window-owner@futty.test');
  v_booking public.venue_bookings := tests.mo_booking(v_owner, 'mo3-window');
  v_player uuid := (tests.player(v_booking.id, 1)).profile_id;
  v_items jsonb := tests.mo_items(tests.mo_item(v_booking.venue_id, 'Toast', 500));
  v_order public.venue_orders;
  v_done jsonb;
  v_books record;
  v_case record;
begin
  for v_case in
    select * from (values
      ('free hour', '08:00'::time, '08:30'::time, 'free_hour', 533, 0, 0, 33, 33),
      ('window 2', '08:00', '09:30', 'cancel_fee', 483, 0, 17, 33, 0),
      ('exactly at the cutoff', '08:00', '10:00', 'cancel_fee', 483, 0, 17, 33, 0),
      ('the free hour ends at the cutoff', '09:30', '10:00', 'cancel_fee', 483, 0, 17, 33, 0),
      ('after the cutoff', '08:00', '10:01', 'late', 0, 500, 0, 33, 0),
      ('paid inside the cutoff: no free hour', '18:00', '18:05', 'late', 0, 500, 0, 33, 0)
    ) c (label, paid, cancelled, reason, back, venue, futty, stripe, payable)
  loop
    perform tests.act_as_service_role();
    v_order := tests.mo_paid_order(v_player, v_booking.id, v_items, tests.mo_at(v_booking, v_case.paid));
    assert v_order.total_cents = 533, v_case.label;
    v_done := public.venue_order_cancel(v_player, v_order.id, tests.mo_at(v_booking, v_case.cancelled));
    assert v_done @> jsonb_build_object('refund_reason', v_case.reason, 'refund_cents', v_case.back),
      format('%s: %s back; got %s', v_case.label, v_case.back, v_done);
    select * into v_order from public.venue_orders where id = v_order.id;
    assert (v_order.status, v_order.refund_state is null) = ('cancelled', v_case.back = 0), v_case.label;
    if v_case.back > 0 then
      assert exists (select 1 from public.venue_order_refunds_due(v_order.id) d
                     where d.amount_cents = v_case.back and d.intent_id = v_order.stripe_payment_intent_id),
        format('%s: the refund is due at Stripe', v_case.label);
      assert tests.mo_refunded(v_order.id), v_case.label;
      assert not tests.mo_refunded(v_order.id), format('%s: recorded once', v_case.label);
    end if;
    perform tests.act_as_postgres();

    select * into v_books from tests.order_books(v_order.id);
    assert (v_books.taken, v_books.refunded) = (533, v_case.back),
      format('%s: €5.33 taken, %s back; got %s', v_case.label, v_case.back, row_to_json(v_books));
    -- What each ends with: the venue (its payable counted), Futty, Stripe.
    assert (v_books.venue, v_books.futty, v_books.stripe) = (v_case.venue - v_case.payable, v_case.futty, v_case.stripe),
      format($f$%s: venue %s, Futty %s, Stripe %s; got %s$f$, v_case.label, v_case.venue - v_case.payable,
             v_case.futty, v_case.stripe, row_to_json(v_books));
    assert coalesce((select amount_cents from public.venue_payables where venue_order_id = v_order.id
                     and reason = 'venue_order_stripe_fee'), 0) = v_case.payable,
      format('%s: the venue owes %s', v_case.label, v_case.payable);
    assert (v_books.venue + v_books.futty + v_books.stripe + v_books.refunded) = v_books.taken,
      format('%s: the order balances', v_case.label);
  end loop;
  -- The capture's Futty share is 0 (the fee paid Stripe), so in window 2 Futty
  -- ends with the €0.50 kept less Stripe's €0.33.
  assert (select reason from public.money_ledger where venue_order_id = (
            select o.id from public.venue_orders o where o.booking_id = v_booking.id and o.refund_reason = 'free_hour')
          and kind = 'refund') = 'order_free_hour', 'the refund carries its reason';
  assert (select count(*) from public.money_ledger where booking_id = v_booking.id and kind = 'refund'
          and reason = 'order_cancel_fee') = 3, 'window 2''s reason';
  assert (select balanced from public.money_balance(v_booking.id)), 'the books balance';
end $$;

-- 4-5. The booking cancelled by the venue; the player's own spot; the booker
-- cancelling the team. The player told once for each reason.
do $$
declare
  v_owner uuid := tests.create_user('mo3-venue-owner@futty.test');
  v_booking public.venue_bookings := tests.mo_booking(v_owner, 'mo3-venue');
  v_booker uuid := (tests.player(v_booking.id, 0)).profile_id;
  v_player uuid := (tests.player(v_booking.id, 1)).profile_id;
  v_items jsonb := tests.mo_items(tests.mo_item(v_booking.venue_id, 'Toast', 500));
  v_mine public.venue_orders;
  v_late public.venue_orders;
  v_booker_order public.venue_orders;
  v_order public.venue_orders;
  v_note public.notifications;
begin
  perform tests.act_as_service_role();
  v_mine := tests.mo_paid_order(v_player, v_booking.id, v_items, tests.mo_at(v_booking, '18:00'));
  v_late := tests.mo_paid_order(v_player, v_booking.id, v_items, tests.mo_at(v_booking, '18:00'));
  perform public.venue_order_cancel(v_player, v_late.id, tests.mo_at(v_booking, '18:30'));
  v_booker_order := tests.mo_paid_order(v_booker, v_booking.id, v_items, tests.mo_at(v_booking, '18:00'), 'after_match');
  perform tests.act_as_postgres();
  assert (select refund_cents from public.venue_orders where id = v_late.id) = 0, 'cancelled late, nothing back';

  perform tests.cancel(v_booking.id, 'venue', v_owner);
  for v_order in select * from public.venue_orders where booking_id = v_booking.id order by id loop
    assert (v_order.status, v_order.refund_reason, v_order.refund_cents, v_order.refund_state)
           = ('cancelled', 'booking_cancelled', 533, 'due'), format('back in full; got %s', row_to_json(v_order));
  end loop;
  assert (select count(*) from public.venue_orders where booking_id = v_booking.id) = 3, 'all three, the late one too';
  assert public.payout_ready_at(v_booking) is null, 'no payout while an order refund is due';

  perform tests.act_as_service_role();
  assert (select count(*) from public.venue_order_refunds_due(null, v_booking.id)) = 3, 'three refunds due';
  perform tests.mo_refunded(o.id) from public.venue_orders o where o.booking_id = v_booking.id;
  perform tests.act_as_postgres();
  assert (select count(*) from public.venue_payables where booking_id = v_booking.id and reason = 'venue_order_stripe_fee'
          and amount_cents = 33) = 3, 'the venue owes Stripe''s €0.33 on each';
  assert (select sum(venue_cents) from public.money_ledger where booking_id = v_booking.id and venue_order_id is not null)
         = -99, 'the venue ends at −€0.99 on the orders';
  assert (select sum(futty_cents) from public.money_ledger where booking_id = v_booking.id and venue_order_id is not null)
         = 0, 'Futty at 0';
  assert (select balanced from public.money_balance(v_booking.id)), 'the books balance';

  assert tests.notified(v_player, 'venue_order_refunded') = 2, 'the player is told once per order';
  assert tests.notified(v_booker, 'venue_order_refunded') = 1, 'the booker too';
  select * into v_note from public.notifications n
  where n.profile_id = v_player and n.type = 'venue_order_refunded' and n.data ->> 'orderId' = v_mine.id::text;
  assert v_note.data @> jsonb_build_object('words', 'values', 'variant', 'booking_cancelled', 'amount_cents', 533,
                                           'kept_cents', 0, 'orderId', v_mine.id, 'bookingId', v_booking.id),
    format('with its values; got %s', v_note.data);
  assert v_note.data ->> 'venue' = (select name from public.venues where id = v_booking.venue_id), 'and the venue';
  assert (v_note.title, v_note.body) = ('Order refunded', format(
           'You''re no longer in the game at %s, so your order''s €5.33 is going back to your card.', v_note.data ->> 'venue')),
    format('today''s English stored as well; got %s', v_note.body);
end $$;

-- The player's own spot cancelled: only his orders back.
do $$
declare
  v_owner uuid := tests.create_user('mo3-spot-owner@futty.test');
  v_booking public.venue_bookings := tests.mo_booking(v_owner, 'mo3-spot');
  v_booker uuid := (tests.player(v_booking.id, 0)).profile_id;
  v_player uuid := (tests.player(v_booking.id, 1)).profile_id;
  v_items jsonb := tests.mo_items(tests.mo_item(v_booking.venue_id, 'Toast', 500));
  v_mine public.venue_orders;
  v_booker_order public.venue_orders;
begin
  perform tests.act_as_service_role();
  v_mine := tests.mo_paid_order(v_player, v_booking.id, v_items, tests.mo_at(v_booking, '18:00'));
  v_booker_order := tests.mo_paid_order(v_booker, v_booking.id, v_items, tests.mo_at(v_booking, '18:00'));
  perform tests.act_as_postgres();

  perform tests.cancel(v_booking.id, 'my_spot', v_player);
  assert (select (refund_reason, refund_cents) from public.venue_orders where id = v_mine.id)
         = ('booking_cancelled'::text, 533), 'his order back in full';
  assert (select (status, refund_cents) from public.venue_orders where id = v_booker_order.id) = ('paid'::text, 0),
    'the booker''s stays';
  perform tests.act_as_service_role();
  assert tests.mo_refunded(v_mine.id), 'refunded';
  perform tests.act_as_postgres();
  assert (select amount_cents from public.venue_payables where venue_order_id = v_mine.id) = 33, 'the venue owes Stripe''s fee';
  assert tests.notified(v_player, 'venue_order_refunded') = 1, 'told once';
  assert tests.notified(v_booker, 'venue_order_refunded') = 0, 'the booker isn''t';
  assert (select balanced from public.money_balance(v_booking.id)), 'the books balance';

  -- The booker cancels the team: his order back too.
  perform tests.cancel(v_booking.id, 'whole_team', v_booker);
  assert (select (refund_reason, refund_cents) from public.venue_orders where id = v_booker_order.id)
         = ('booking_cancelled'::text, 533), 'the booker''s order back in full';
end $$;

-- 5. Told once for each reason: the free hour, window 2 (the fee kept).
do $$
declare
  v_booking public.venue_bookings := tests.mo_booking(tests.create_user('mo3-words-owner@futty.test'), 'mo3-words');
  v_player uuid := (tests.player(v_booking.id, 1)).profile_id;
  v_items jsonb := tests.mo_items(tests.mo_item(v_booking.venue_id, 'Toast', 500));
  v_free public.venue_orders;
  v_fee public.venue_orders;
  v_late public.venue_orders;
  v_note public.notifications;
begin
  perform tests.act_as_service_role();
  v_free := tests.mo_paid_order(v_player, v_booking.id, v_items, tests.mo_at(v_booking, '08:00'));
  v_fee := tests.mo_paid_order(v_player, v_booking.id, v_items, tests.mo_at(v_booking, '08:00'));
  v_late := tests.mo_paid_order(v_player, v_booking.id, v_items, tests.mo_at(v_booking, '08:00'));
  perform public.venue_order_cancel(v_player, v_free.id, tests.mo_at(v_booking, '08:10'));
  perform public.venue_order_cancel(v_player, v_fee.id, tests.mo_at(v_booking, '09:10'));
  perform public.venue_order_cancel(v_player, v_late.id, tests.mo_at(v_booking, '11:00'));
  perform tests.mo_refunded(v_free.id);
  perform tests.mo_refunded(v_fee.id);
  perform tests.mo_refunded(v_free.id);
  perform tests.act_as_postgres();

  assert tests.notified(v_player, 'venue_order_refunded') = 2, 'once each; nothing for the late cancel';
  select * into v_note from public.notifications n
  where n.profile_id = v_player and n.type = 'venue_order_refunded' and n.data ->> 'orderId' = v_free.id::text;
  assert v_note.data @> '{"variant": "free_hour", "amount_cents": 533, "kept_cents": 0}', format('free hour; got %s', v_note.data);
  assert v_note.body = format('€5.33 for your order at %s is going back to your card.', v_note.data ->> 'venue'), v_note.body;
  select * into v_note from public.notifications n
  where n.profile_id = v_player and n.type = 'venue_order_refunded' and n.data ->> 'orderId' = v_fee.id::text;
  assert v_note.data @> '{"variant": "cancel_fee", "amount_cents": 483, "kept_cents": 50}', format('window 2; got %s', v_note.data);
  assert v_note.body = format('€4.83 for your order at %s is going back to your card. The €0.50 cancellation fee was kept.',
                              v_note.data ->> 'venue'), v_note.body;
end $$;

-- 6. Who can cancel what.
do $$
declare
  v_owner uuid := tests.create_user('mo3-who-owner@futty.test');
  v_booking public.venue_bookings := tests.mo_booking(v_owner, 'mo3-who');
  v_booker uuid := (tests.player(v_booking.id, 0)).profile_id;
  v_player uuid := (tests.player(v_booking.id, 1)).profile_id;
  v_items jsonb := tests.mo_items(tests.mo_item(v_booking.venue_id, 'Toast', 500));
  v_order public.venue_orders;
  v_unpaid public.venue_orders;
  v_sql text := 'select public.venue_order_cancel(%L, %L, %L)';
  v_at timestamptz := tests.mo_at(v_booking, '08:30');
begin
  perform tests.act_as_service_role();
  v_order := tests.mo_paid_order(v_player, v_booking.id, v_items, tests.mo_at(v_booking, '08:00'));
  v_unpaid := tests.mo_order(v_player, v_booking.id, v_items, tests.mo_at(v_booking, '08:00'));
  assert tests.error_of(format(v_sql, v_booker, v_order.id, v_at)) = 'order_not_found', 'someone else''s order';
  assert tests.error_of(format(v_sql, v_player, v_unpaid.id, v_at)) = 'order_not_paid', 'an unpaid order';
  perform tests.act_as_postgres();
  update public.venue_orders set done_at = now() where id = v_order.id;
  perform tests.act_as_service_role();
  assert tests.error_of(format(v_sql, v_player, v_order.id, v_at)) = 'order_done', 'an order staff marked done';
  perform tests.act_as_postgres();
  update public.venue_orders set done_at = null where id = v_order.id;
  perform tests.act_as_service_role();
  perform public.venue_order_cancel(v_player, v_order.id, v_at);
  assert tests.error_of(format(v_sql, v_player, v_order.id, v_at)) = 'order_cancelled', 'once';
  assert tests.error_of(format('select public.venue_order_refunded(%L, ''re_x'', 1)', v_order.id)) = 'amount_mismatch',
    'a refund of another amount isn''t this one';
  perform tests.act_as_postgres();
  assert tests.error_as(v_player, format(v_sql, v_player, v_order.id, v_at)) like 'permission denied%',
    'only cancel-order (the service role) calls it';
end $$;

do $$ begin raise notice 'pay-menu-orders-3-cancel: passed'; end $$;
rollback;
