-- P3a: an order's payment (docs/specs/13-payments-bookings.md, "In-app
-- orders from the venue's menu"), as the verified webhook reports it:
--   1. paid: the capture in the ledger (the venue is owed the items total,
--      the fee pays Stripe, Futty keeps nothing), the books balance, the
--      venue's staff told once (venue_staff_notify_once) with the pitch, the
--      time, before kickoff or after the match, and the items; a repeated
--      event changes nothing;
--   2. each staff member gets the words in his own profiles.language, English
--      when none is set (D1, Panos, 9 December): the push is built from the
--      values in the receiver's language (push_deliveries_due hands it over;
--      notification-text.test.ts renders both);
--   3. failed: the order failed, nothing owed; a wrong amount or no order:
--      the founders are told, nothing recorded;
--   4. paid after his spot went: straight back in full;
--   5. staff mark it done (staff of that venue only); the order expires
--      after 30 minutes unpaid.
begin;

-- 1. Paid.
do $$
declare
  v_owner uuid := tests.create_user('mo2-paid-owner@futty.test');
  v_booking public.venue_bookings := tests.mo_booking(v_owner, 'mo2-paid');
  v_player uuid := (tests.player(v_booking.id, 1)).profile_id;
  v_water uuid := tests.mo_item(v_booking.venue_id, 'Water', 150);
  v_toast uuid := tests.mo_item(v_booking.venue_id, 'Toast', 350);
  v_order public.venue_orders;
  v_done jsonb;
  v_books record;
  v_note public.notifications;
begin
  update public.profiles set full_name = 'Nikos' where id = v_player;
  perform tests.act_as_service_role();
  v_order := tests.mo_order(v_player, v_booking.id,
                            jsonb_build_array(jsonb_build_object('item_id', v_water, 'quantity', 1),
                                              jsonb_build_object('item_id', v_toast, 'quantity', 1)),
                            tests.mo_at(v_booking, '18:00'));
  assert (v_order.items_cents, v_order.service_fee_cents, v_order.total_cents) = (500, 33, 533), '€5.00 + €0.33';
  v_done := public.venue_order_paid(v_order.stripe_payment_intent_id, 533, 33, null, tests.mo_at(v_booking, '18:01'));
  assert v_done ->> 'result' = 'paid', format('paid, got %s', v_done);
  assert public.venue_order_paid(v_order.stripe_payment_intent_id, 533, 33) ->> 'result' = 'duplicate', 'once';
  perform tests.act_as_postgres();

  select * into v_order from public.venue_orders where id = v_order.id;
  assert (v_order.status, v_order.paid_at, v_order.stripe_fee_cents) = ('paid', tests.mo_at(v_booking, '18:01'), 33),
    format('paid; got %s', row_to_json(v_order));
  select * into v_books from tests.order_books(v_order.id);
  assert (v_books.taken, v_books.venue, v_books.futty, v_books.stripe, v_books.refunded) = (533, 500, 0, 33, 0),
    format('the venue is owed €5.00, Stripe €0.33, Futty nothing; got %s', row_to_json(v_books));
  assert (select (booking_id, kind, reason) from public.money_ledger where venue_order_id = v_order.id)
         = (v_booking.id, 'capture'::text, 'venue_order'::text), 'one capture, the booking''s, with its reason';
  assert (select balanced from public.money_balance(v_booking.id)), 'the books balance';

  assert tests.notified(v_owner, 'venue_order_paid') = 1, 'the venue''s staff are told once';
  v_note := tests.last_notification(v_owner, 'venue_order_paid');
  assert v_note.data @> jsonb_build_object(
    'words', 'values', 'variant', 'before_kickoff', 'name', 'Nikos', 'time', '22:00', 'items', '1 × Toast, 1 × Water',
    'orderId', v_order.id, 'bookingId', v_booking.id, 'venueId', v_booking.venue_id),
    format('with the values; got %s', v_note.data);
  assert v_note.data ->> 'pitch' is not null and v_note.data ->> 'pitch' <> '', 'and the pitch';
  assert (v_note.title, v_note.body) = ('New order', format('Nikos, %s at 22:00, before kickoff: 1 × Toast, 1 × Water',
                                                           v_note.data ->> 'pitch')),
    format('today''s English stored as well; got %s / %s', v_note.title, v_note.body);
  assert tests.notified(v_player, 'venue_order_paid') = 0, 'the player isn''t';

  -- A repeat of the staff notice is never sent.
  perform tests.act_as_service_role();
  assert public.venue_order_notify_staff(v_order) = 0, 'nothing sent twice';
  perform tests.act_as_postgres();

  -- After the match: the other words.
  perform tests.act_as_service_role();
  v_order := tests.mo_paid_order(v_player, v_booking.id, tests.mo_items(v_water, 2), tests.mo_at(v_booking, '18:05'),
                                 'after_match');
  perform tests.act_as_postgres();
  select * into v_note from public.notifications n
  where n.profile_id = v_owner and n.type = 'venue_order_paid' and n.data ->> 'orderId' = v_order.id::text;
  assert v_note.data @> '{"variant": "after_match", "items": "2 × Water"}', format('after the match; got %s', v_note.data);
  assert v_note.body like '%after the match: 2 × Water', v_note.body;
  assert tests.notified(v_owner, 'venue_order_paid') = 2, 'one notice per order';
end $$;

-- 2. Each staff member in his own language: Greek for one with
-- profiles.language 'el', English for one with none.
do $$
declare
  v_greek uuid := tests.create_user('mo2-lang-greek@futty.test');
  v_none uuid := tests.create_user('mo2-lang-none@futty.test');
  v_greek_booking public.venue_bookings := tests.mo_booking(v_greek, 'mo2-lang-el');
  v_none_booking public.venue_bookings := tests.mo_booking(v_none, 'mo2-lang-en');
  v_due record;
  v_langs text[] := '{}';
begin
  update public.profiles set language = 'el' where id = v_greek;
  update public.profiles set language = null where id = v_none;
  update public.notification_deliveries set status = 'sent' where status = 'queued';
  insert into public.push_tokens (profile_id, token, platform) values (v_greek, 'ExponentPushToken[mo2-greek]', 'ios');
  insert into public.push_tokens (profile_id, token, platform) values (v_none, 'ExponentPushToken[mo2-none]', 'ios');

  perform tests.act_as_service_role();
  perform tests.mo_paid_order((tests.player(v_greek_booking.id, 1)).profile_id, v_greek_booking.id,
                              tests.mo_items(tests.mo_item(v_greek_booking.venue_id, 'Water', 150), 4),
                              tests.mo_at(v_greek_booking, '18:00'));
  perform tests.mo_paid_order((tests.player(v_none_booking.id, 1)).profile_id, v_none_booking.id,
                              tests.mo_items(tests.mo_item(v_none_booking.venue_id, 'Water', 150), 4),
                              tests.mo_at(v_none_booking, '18:00'));
  for v_due in select * from public.push_deliveries_due(100) where type = 'venue_order_paid' order by token loop
    assert v_due.data @> '{"words": "values", "variant": "before_kickoff", "items": "4 × Water"}', 'built from the values';
    v_langs := v_langs || (v_due.token || '=' || coalesce(v_due.language, 'none'));
  end loop;
  perform tests.act_as_postgres();
  assert v_langs = array['ExponentPushToken[mo2-greek]=el', 'ExponentPushToken[mo2-none]=none'],
    format('each push carries its receiver''s own language (none: English); got %s', v_langs);
end $$;

-- 3. Failed; a wrong amount; no order.
do $$
declare
  v_booking public.venue_bookings := tests.mo_booking(tests.create_user('mo2-fail-owner@futty.test'), 'mo2-fail');
  v_player uuid := (tests.player(v_booking.id, 1)).profile_id;
  v_water uuid := tests.mo_item(v_booking.venue_id, 'Water', 150);
  v_order public.venue_orders;
  v_other public.venue_orders;
begin
  perform tests.act_as_service_role();
  v_order := tests.mo_order(v_player, v_booking.id, tests.mo_items(v_water, 4), tests.mo_at(v_booking, '18:00'));
  assert public.venue_order_failed(v_order.stripe_payment_intent_id) ->> 'result' = 'failed', 'failed';
  assert public.venue_order_failed(v_order.stripe_payment_intent_id) ->> 'result' = 'ignored', 'once';
  assert public.venue_order_failed('pi_not_an_order') ->> 'result' = 'unknown', 'not an order''s';
  perform tests.act_as_postgres();
  assert (select status from public.venue_orders where id = v_order.id) = 'failed', 'the order failed';
  assert not exists (select 1 from public.money_ledger where venue_order_id = v_order.id), 'nothing owed';
  assert tests.notified((select owner_profile_id from public.venues where id = v_booking.venue_id), 'venue_order_paid') = 0,
    'nobody told';

  perform tests.act_as_service_role();
  v_other := tests.mo_order(v_player, v_booking.id, tests.mo_items(v_water, 4), tests.mo_at(v_booking, '18:00'));
  assert public.venue_order_paid(v_other.stripe_payment_intent_id, 999, 33) ->> 'result' = 'mismatch', 'a wrong amount';
  assert public.venue_order_paid('pi_nobody', 533, 33) ->> 'result' = 'unknown', 'no order';
  assert tests.error_of(format('select public.venue_order_paid(%L, 633, -1)', v_other.stripe_payment_intent_id))
         = 'invalid_split', 'a negative fee';
  perform tests.act_as_postgres();
  assert (select count(*) from public.admin_alerts where kind = 'venue_order_mismatch'
          and (details ->> 'venue_order_id' = v_other.id::text or details ->> 'intent_id' = 'pi_nobody')) = 2,
    'the founders are told of each';
  assert not exists (select 1 from public.money_ledger where venue_order_id = v_other.id), 'nothing recorded';

  -- Money taken for an order that failed meanwhile still makes it paid.
  perform tests.act_as_service_role();
  assert public.venue_order_paid(v_order.stripe_payment_intent_id, v_order.total_cents, 35, null, tests.mo_at(v_booking, '18:30')) ->> 'result'
         = 'paid', 'paid after all';
  perform tests.act_as_postgres();
  assert (select status from public.venue_orders where id = v_order.id) = 'paid', 'paid';
  assert (select balanced from public.money_balance(v_booking.id)), 'the books balance';
end $$;

-- 4. Paid after his spot went: straight back in full.
do $$
declare
  v_booking public.venue_bookings := tests.mo_booking(tests.create_user('mo2-gone-owner@futty.test'), 'mo2-gone');
  v_share public.booking_payment_shares := tests.player(v_booking.id, 1);
  v_order public.venue_orders;
begin
  perform tests.act_as_service_role();
  v_order := tests.mo_order(v_share.profile_id, v_booking.id,
                            tests.mo_items(tests.mo_item(v_booking.venue_id, 'Water', 150), 4), tests.mo_at(v_booking, '18:00'));
  perform tests.act_as_postgres();
  update public.booking_payment_shares set status = 'cancelled' where id = v_share.id;
  perform tests.act_as_service_role();
  assert (tests.mo_paid(v_order, tests.mo_at(v_booking, '18:01'))) ->> 'result' = 'refund_due', 'paid, and due back';
  perform tests.act_as_postgres();
  select * into v_order from public.venue_orders where id = v_order.id;
  assert (v_order.status, v_order.refund_reason, v_order.refund_cents, v_order.refund_state)
         = ('cancelled', 'booking_cancelled', 635, 'due'), format('all of it back; got %s', row_to_json(v_order));
  assert tests.notified((select owner_profile_id from public.venues where id = v_booking.venue_id), 'venue_order_paid') = 0,
    'the venue isn''t asked to make it';
end $$;

-- 5. Staff mark it done; an unpaid order expires.
do $$
declare
  v_owner uuid := tests.create_user('mo2-done-owner@futty.test');
  v_booking public.venue_bookings := tests.mo_booking(v_owner, 'mo2-done');
  v_player uuid := (tests.player(v_booking.id, 1)).profile_id;
  v_other_owner uuid := tests.create_user('mo2-done-other@futty.test');
  v_water uuid := tests.mo_item(v_booking.venue_id, 'Water', 150);
  v_order public.venue_orders;
  v_unpaid public.venue_orders;
  v_at timestamptz;
begin
  perform tests.create_venue(p_owner => v_other_owner);
  perform tests.act_as_service_role();
  v_order := tests.mo_paid_order(v_player, v_booking.id, tests.mo_items(v_water, 4), tests.mo_at(v_booking, '18:00'));
  v_unpaid := tests.mo_order(v_player, v_booking.id, tests.mo_items(v_water, 4), tests.mo_at(v_booking, '18:00'));
  perform tests.act_as_postgres();

  assert tests.error_as(v_player, format('select public.venue_order_mark_done(%L)', v_order.id)) = 'order_not_found',
    'not the player';
  assert tests.error_as(v_other_owner, format('select public.venue_order_mark_done(%L)', v_order.id)) = 'order_not_found',
    'not another venue''s staff';
  assert tests.error_as(v_owner, format('select public.venue_order_mark_done(%L)', v_unpaid.id)) = 'order_not_paid',
    'not an unpaid order';
  perform tests.act_as(v_owner);
  v_at := public.venue_order_mark_done(v_order.id);
  assert public.venue_order_mark_done(v_order.id) = v_at, 'marking it again changes nothing';
  perform tests.act_as_postgres();
  assert (select (done_at, done_by) from public.venue_orders where id = v_order.id) = (v_at, v_owner), 'done, by whom';

  -- Started 31 minutes ago and never paid: the job expires it.
  update public.venue_orders set created_at = now() - interval '31 minutes' where id = v_unpaid.id;
  perform tests.act_as_service_role();
  assert exists (select 1 from public.venue_orders_to_expire() e where e.order_id = v_unpaid.id
                 and e.intent_id = v_unpaid.stripe_payment_intent_id), 'due to expire';
  assert public.venue_order_expired(v_unpaid.id), 'expired';
  assert not public.venue_order_expired(v_unpaid.id), 'once';
  assert not public.venue_order_expired(v_order.id), 'never a paid one';
  perform tests.act_as_postgres();
end $$;

do $$ begin raise notice 'pay-menu-orders-2-paid: passed'; end $$;
rollback;
