-- Moving a booking and changing its format (docs/specs/13-payments-bookings.md,
-- "Moving bookings, refunds until kickoff and phone numbers", sections 4 and
-- 5; worked examples E, F and G with their exact amounts):
--   1. worked example E: a 5 v 5 the booker paid for everyone (€64.50) moved
--      to a 7 v 7 on Pitch 1 + 2: the check says €41.80 (€40.00 + 4 × €0.45),
--      the target is held while the charge is made, and the booking moves
--      only when Stripe's webhook says it's paid: €106.30 in total, the venue
--      gets €99.30 (€100.00 − 14 × €0.05). Once per booking, as its one
--      format switch;
--   2. after E, the booker cancels in window 2: €7.00 kept (14 × €0.50) and
--      €99.30 back, from the original payment first, then the difference
--      (Panos, 13 December; the difference has no free hour of its own);
--   3. after E, the venue cancels: all €106.30 back, and the venue owes
--      Stripe's fee on both payments (Panos, 13 December);
--   4. worked example F: the bank asks for 3-D Secure, the booker is told
--      (booking_move_pay_difference) and doesn't pay within 15 minutes:
--      nothing changes and the 7 v 7 slot is released; the venue can try
--      again (Panos, 13 December: only a change that happened counts);
--   5. worked example G: a 7 v 7 the booker paid for everyone (€106.30) moved
--      to a 5 v 5: €40.00 back to the card (move_format_refund), the fee
--      stays, the venue gets €59.50 (€60.00 − 10 × €0.05); only when the
--      players who joined fit (remove_players_first);
--   6. the refusals: only a whole pitch the booker paid for everyone by
--      card, taken, with no credit (Panos, 13 December);
--   7. security.
begin;

-- Pitch 1 and Pitch 2 (5-a-side, €60.00) and "Pitch 1 + 2" (7-a-side,
-- €100.00), as in spec 13's examples.
create function tests.mf3_venue(p_label text, out venue uuid, out owner uuid, out p1 uuid, out p2 uuid)
language plpgsql
as $$
begin
  owner := tests.create_user(p_label || '-owner-' || left(gen_random_uuid()::text, 8) || '@futty.test');
  venue := tests.create_venue(p_owner => owner, p_pitches => 0);
  p1 := tests.create_pitch(venue, 'Pitch 1', '5-a-side', null, 1);
  p2 := tests.create_pitch(venue, 'Pitch 2', '5-a-side', null, 2);
  insert into public.pitch_combinations (venue_id, format, pitch_ids) values (venue, '7-a-side', array[p1, p2]);
  perform tests.set_price(venue, '5-a-side', 6000);
  perform tests.set_price(venue, '7-a-side', 10000);
end;
$$;

-- A whole-pitch booking p_booker paid for everyone two hours ago (taken),
-- with p_players more players who joined a day ago.
create function tests.mf3_book(p_venue uuid, p_booker uuid, p_day date, p_start time, p_end time, p_pitches uuid[],
                               p_format text default '5-a-side', p_players integer default 0, p_intent text default null,
                               p_mode text default 'pay_all')
returns public.venue_bookings
language plpgsql
as $$
declare
  v public.venue_bookings;
  i integer;
begin
  perform tests.act_as(p_booker);
  v := public.book_slot(p_venue, p_day, p_start, p_end, cardinality(p_pitches), p_format, 5, p_mode, null, p_pitches);
  perform tests.act_as_postgres();
  if p_intent is not null then
    perform tests.pay_ago((tests.player(v.id, 0)).id, p_intent, interval '2 hours');
  end if;
  for i in 1 .. p_players loop
    perform public.add_booking_share_internal(v.id, tests.create_user(format('mf3-p%s-%s@futty.test', i, gen_random_uuid())));
  end loop;
  update public.booking_payment_shares s set created_at = now() - interval '1 day' where s.booking_id = v.id;
  select * into v from public.venue_bookings where id = v.id;
  return v;
end;
$$;

create function tests.mf3_check(p_user uuid, p_booking uuid, p_day date, p_start time, p_pitches uuid[])
returns jsonb
language plpgsql
as $$
declare
  v jsonb;
begin
  perform tests.act_as(p_user);
  v := public.booking_move_check(p_booking, p_day, p_start, p_pitches);
  perform tests.act_as_postgres();
  return v;
end;
$$;

create function tests.mf3_move(p_user uuid, p_booking uuid, p_day date, p_start time, p_pitches uuid[])
returns jsonb
language plpgsql
as $$
declare
  v jsonb;
begin
  perform tests.act_as(p_user);
  v := public.booking_move(p_booking, p_day, p_start, p_pitches);
  perform tests.act_as_postgres();
  return v;
end;
$$;

-- The format change of a booking (the latest).
create function tests.mf3_change(p_booking uuid)
returns public.booking_format_moves
language sql
stable
as $$
  select * from public.booking_format_moves where booking_id = p_booking order by created_at desc, id desc limit 1;
$$;

-- What the webhook does when Stripe says the difference is paid.
create function tests.mf3_paid(p_move uuid, p_intent text, p_amount integer)
returns jsonb
language plpgsql
as $$
declare
  v jsonb;
begin
  perform tests.act_as_service_role();
  v := public.booking_move_format_paid(p_move, p_intent, p_amount, tests.stripe_fee(p_amount));
  perform tests.act_as_postgres();
  return v;
end;
$$;

-- A bigger-format move made and paid, as in worked example E. Returns the
-- format change.
create function tests.mf3_upsize(p record, p_booking uuid, p_day date, p_intent text)
returns public.booking_format_moves
language plpgsql
as $$
declare
  v_change public.booking_format_moves;
begin
  perform tests.mf3_move(p.owner, p_booking, p_day, '18:00', array[p.p1, p.p2]);
  v_change := tests.mf3_change(p_booking);
  perform tests.act_as_service_role();
  perform public.move_format_charge_sent(v_change.id, p_intent);
  perform tests.act_as_postgres();
  perform tests.mf3_paid(v_change.id, p_intent, v_change.amount_cents);
  return tests.mf3_change(p_booking);
end;
$$;

-- 1. Worked example E.
do $$
declare
  v record := tests.mf3_venue('mf3-e');
  v_day date := tests.cyprus_today() + 3;
  v_booker uuid := tests.create_user('mf3-e-booker@futty.test');
  v_booking public.venue_bookings;
  v_share public.booking_payment_shares;
  v_check jsonb;
  v_result jsonb;
  v_change public.booking_format_moves;
  v_due jsonb;
  v_other public.venue_bookings;
  v_paid jsonb;
  v_error text;
begin
  v_booking := tests.mf3_book(v.venue, v_booker, v_day, '18:00', '19:00', array[v.p1], p_players => 3, p_intent => 'pi_mf3_e');
  v_share := tests.player(v_booking.id, 0);
  assert v_share.status = 'paid' and v_share.amount_cents = 6450, format('the booker paid €64.50, got %s', row_to_json(v_share));

  -- The dashboard asks first: the server's amounts.
  v_check := tests.mf3_check(v.owner, v_booking.id, v_day, '18:00', array[v.p1, v.p2]);
  assert v_check @> '{"ok": true, "reason": null}', format('the 7 v 7 on Pitch 1 + 2 is free, got %s', v_check);
  assert v_check -> 'format_change' @> jsonb_build_object(
    'direction', 'bigger', 'from_format', '5-a-side', 'to_format', '7-a-side', 'from_capacity', 10, 'to_capacity', 14,
    'new_price_cents', 10000, 'price_difference_cents', 4000, 'extra_players', 4, 'fee_per_player_cents', 45,
    'charge_cents', 4180, 'refund_cents', 0, 'total_paid_cents', 10630, 'venue_gets_cents', 9930),
    format('E: €41.80 (€40.00 + 4 × €0.45), €106.30 in total, the venue gets €99.30, got %s', v_check -> 'format_change');
  assert tests.mf3_check(v.owner, v_booking.id, v_day, '19:00', array[v.p2]) -> 'format_change' = 'null'::jsonb,
    'a move within the format has no format change';

  -- The move: the charge first; the booking stays where it is.
  v_result := tests.mf3_move(v.owner, v_booking.id, v_day, '18:00', array[v.p1, v.p2]);
  assert v_result @> '{"status": "awaiting_payment"}' and v_result -> 'format_change' @> '{"charge_cents": 4180}',
    format('waiting for the difference, got %s', v_result);
  v_change := tests.mf3_change(v_booking.id);
  assert v_change.status = 'charging' and v_change.direction = 'bigger' and v_change.amount_cents = 4180
         and v_change.fee_cents = 180 and v_change.pay_by = now() + interval '15 minutes'
         and v_change.requested_by = v.owner,
    format('the charge is due, with 15 minutes to pay, got %s', row_to_json(v_change));
  assert v_result ->> 'move_id' = v_change.id::text, 'the move id the dashboard gets';
  assert (select (format, capacity, amount_cents, start_time) from public.venue_bookings where id = v_booking.id)
         = ('5-a-side'::text, 10, 6000, time '18:00'), 'nothing changes until it is paid';
  assert (select array_agg(pitch_id) from public.booking_pitches where booking_id = v_booking.id) = array[v.p1], 'still Pitch 1';
  assert tests.notified(v_booker, 'booking_moved') = 0, 'nobody is told yet';

  -- The target is held for it.
  assert tests.mf3_check(v.owner, v_booking.id, v_day, '18:00', array[v.p1, v.p2]) ->> 'reason' = 'awaiting_payment',
    'one format change at a time';
  v_other := tests.mf3_book(v.venue, tests.create_user('mf3-e-other@futty.test'), v_day, '20:00', '21:00', array[v.p2],
                            p_mode => 'each_pays_own_spot');
  assert tests.mf3_check(v.owner, v_other.id, v_day, '18:00', array[v.p2]) ->> 'reason' = 'slot_held',
    'Pitch 2 at 18:00 is held for the payment';
  perform tests.act_as(tests.create_user('mf3-e-walkin@futty.test'));
  v_error := tests.error_of(format('select public.book_slot(%L, %L, %L, %L, 1, %L, 5, %L, null, %L)',
                                   v.venue, v_day, '18:00', '19:00', '5-a-side', 'each_pays_own_spot', array[v.p2]));
  perform tests.act_as_postgres();
  assert v_error is not null, 'and nobody can book it';

  -- run-payment-jobs: the charge, off-session on the card he paid with.
  perform tests.act_as_service_role();
  select to_jsonb(d) into v_due from public.move_format_charges_due() d where d.move_id = v_change.id;
  perform tests.act_as_postgres();
  assert v_due @> jsonb_build_object('booking_id', v_booking.id, 'amount_cents', 4180, 'fee_cents', 180,
                                     'stripe_payment_method_id', 'pm_pi_mf3_e', 'previous_intent_id', null),
    format('the charge to make, got %s', v_due);
  perform tests.act_as_service_role();
  perform public.move_format_charge_sent(v_change.id, 'pi_mf3_e_move');
  perform tests.act_as_postgres();
  assert not exists (select 1 from public.move_format_charges_due() d where d.move_id = v_change.id),
    'sent once: the webhook decides';

  -- The webhook: paid, so the booking moves.
  v_paid := tests.mf3_paid(v_change.id, 'pi_mf3_e_move', 4180);
  assert v_paid @> '{"result": "moved"}', format('moved, got %s', v_paid);
  v_booking := (select b from public.venue_bookings b where b.id = v_booking.id);
  assert (v_booking.format, v_booking.capacity, v_booking.amount_cents, v_booking.start_time, v_booking.pitches)
         = ('7-a-side'::text, 14, 10000, time '18:00', 2), format('a 7 v 7 now, got %s', row_to_json(v_booking));
  assert v_booking.switched_at = now() and v_booking.switched_by = v.owner, 'its one format switch';
  assert (select array_agg(pitch_id order by pitch_id) from public.booking_pitches where booking_id = v_booking.id)
         = (select array_agg(x order by x) from unnest(array[v.p1, v.p2]) x), 'on Pitch 1 + 2';
  assert (select id from public.booking_moves where booking_id = v_booking.id) = v_change.id, 'the move keeps its id';
  assert (tests.mf3_change(v_booking.id)).status = 'moved', 'done';
  assert tests.notified(v_booker, 'booking_moved') = 1, 'the booker is told it moved';
  assert (select (amount_cents, venue_cents, reason) from public.money_ledger
          where kind = 'capture' and stripe_id = 'pi_mf3_e_move') = (4180, 4000, 'move_format_charge'::text),
    'the charge is in the ledger: €40.00 the venue''s, the €1.80 fee Futty''s';
  assert (select sum(amount_cents) from public.money_ledger where booking_id = v_booking.id and kind = 'capture') = 10630,
    'E: €106.30 in total';
  assert (select sum(venue_cents) from public.money_ledger where booking_id = v_booking.id)
         - public.venue_app_fee_players(v_booking) * v_booking.venue_fee_per_player_cents = 9930,
    'E: the venue gets €99.30 (€100.00 − 14 × €0.05)';
  assert (select balanced from public.money_balance(v_booking.id)), 'the books balance';
  -- A second delivery of the same event changes nothing.
  assert tests.mf3_paid(v_change.id, 'pi_mf3_e_move', 4180) @> '{"result": "duplicate"}', 'once';

  -- Once per booking, counting as its one format switch.
  assert tests.mf3_check(v.owner, v_booking.id, v_day, '18:00', array[v.p1]) ->> 'reason' = 'already_switched',
    'no second format change';
  assert tests.mf3_check(v.owner, v_booking.id, v_day, '21:00', array[v.p1, v.p2]) @> '{"ok": true}',
    'it can still move within its format';
end $$;

-- 2. After E, the booker cancels in window 2: €7.00 kept, €99.30 back,
-- from the original payment first, then the difference.
do $$
declare
  v record := tests.mf3_venue('mf3-e2');
  v_day date := tests.cyprus_today() + 3;
  v_booker uuid := tests.create_user('mf3-e2-booker@futty.test');
  v_booking public.venue_bookings;
  v_share public.booking_payment_shares;
  v_change public.booking_format_moves;
  v_plan jsonb;
  v_line jsonb;
  v_move_line jsonb;
  v_done jsonb;
  v_row public.booking_cancellation_lines;
begin
  v_booking := tests.mf3_book(v.venue, v_booker, v_day, '18:00', '19:00', array[v.p1], p_intent => 'pi_mf3_e2');
  v_share := tests.player(v_booking.id, 0);
  v_change := tests.mf3_upsize(v, v_booking.id, v_day, 'pi_mf3_e2_move');
  assert v_change.status = 'moved', 'E done';

  v_plan := tests.plan(v_booking.id, 'whole_team', v_booker);
  v_line := tests.quote_line(v_plan, v_share.id);
  select l into v_move_line from jsonb_array_elements(v_plan -> 'lines') l where l ->> 'move_charge_id' = v_change.id::text;
  assert v_line @> jsonb_build_object('window', 'middle', 'action', 'keep_and_refund', 'paid_cents', 6450,
                                      'kept_cents', 0, 'refund_cents', 6450, 'stripe_intent_id', 'pi_mf3_e2'),
    format('the original payment comes back first, all of it, got %s', v_line);
  assert v_move_line @> jsonb_build_object('window', 'middle', 'action', 'keep_and_refund', 'paid_cents', 4180,
                                           'kept_cents', 700, 'refund_cents', 3480, 'share_id', null,
                                           'stripe_intent_id', 'pi_mf3_e2_move', 'is_booker', true),
    format('then €34.80 of the difference; €7.00 kept (14 × €0.50), got %s', v_move_line);
  assert (select sum((l ->> 'kept_cents')::integer) from jsonb_array_elements(v_plan -> 'lines') l) = 700, '€7.00 kept';
  assert (select sum((l ->> 'refund_cents')::integer) from jsonb_array_elements(v_plan -> 'lines') l) = 9930, '€99.30 back';

  v_done := tests.cancel(v_booking.id, 'whole_team', v_booker);
  perform tests.act_as_service_role();
  for v_row in select * from public.booking_cancellation_lines
               where cancellation_id = (v_done ->> 'cancellation_id')::uuid and work = 'pending' order by id loop
    perform public.cancellation_line_card_refunded(v_row.id, 're_' || replace(v_row.id::text, '-', ''),
                                                   public.cancellation_line_amount(v_row));
  end loop;
  perform tests.act_as_postgres();
  assert (select sum(amount_cents) from public.money_ledger where kind = 'refund' and stripe_intent_id = 'pi_mf3_e2') = 6450,
    '€64.50 back from the original payment';
  assert (select sum(amount_cents) from public.money_ledger where kind = 'refund' and stripe_intent_id = 'pi_mf3_e2_move') = 3480,
    '€34.80 back from the difference';
  assert (select sum(venue_cents) from public.money_ledger where booking_id = v_booking.id) = 0, 'the venue keeps nothing';
  assert (select balanced from public.money_balance(v_booking.id)), 'the books balance';
  assert (select status from public.venue_bookings where id = v_booking.id) = 'cancelled', 'the booking is cancelled';
end $$;

-- 3. After E, the venue cancels: all €106.30 back, and the venue owes
-- Stripe's fee on both payments.
do $$
declare
  v record := tests.mf3_venue('mf3-e3');
  v_day date := tests.cyprus_today() + 3;
  v_booker uuid := tests.create_user('mf3-e3-booker@futty.test');
  v_booking public.venue_bookings;
  v_share public.booking_payment_shares;
  v_change public.booking_format_moves;
  v_plan jsonb;
  v_done jsonb;
  v_row public.booking_cancellation_lines;
begin
  v_booking := tests.mf3_book(v.venue, v_booker, v_day, '18:00', '19:00', array[v.p1], p_intent => 'pi_mf3_e3');
  v_share := tests.player(v_booking.id, 0);
  v_change := tests.mf3_upsize(v, v_booking.id, v_day, 'pi_mf3_e3_move');

  v_plan := tests.plan(v_booking.id, 'venue', v.owner);
  assert tests.quote_line(v_plan, v_share.id) @> '{"window": "venue", "action": "refund", "refund_cents": 6450}',
    format('the original payment back, got %s', v_plan);
  assert exists (select 1 from jsonb_array_elements(v_plan -> 'lines') l
                 where l @> jsonb_build_object('move_charge_id', v_change.id, 'window', 'venue', 'action', 'refund',
                                               'refund_cents', 4180, 'kept_cents', 0)),
    format('and the difference, got %s', v_plan);
  assert (select sum((l ->> 'refund_cents')::integer) from jsonb_array_elements(v_plan -> 'lines') l) = 10630,
    'all €106.30 back';

  v_done := tests.cancel(v_booking.id, 'venue', v.owner);
  perform tests.act_as_service_role();
  for v_row in select * from public.booking_cancellation_lines
               where cancellation_id = (v_done ->> 'cancellation_id')::uuid and work = 'pending' order by id loop
    perform public.cancellation_line_card_refunded(v_row.id, 're_' || replace(v_row.id::text, '-', ''),
                                                   public.cancellation_line_amount(v_row));
  end loop;
  perform tests.act_as_postgres();
  assert (select sum(amount_cents) from public.money_ledger where booking_id = v_booking.id and kind = 'refund') = 10630,
    '€106.30 refunded';
  assert (select sum(amount_cents) from public.venue_payables
          where booking_id = v_booking.id and reason = 'venue_cancelled_stripe_fee')
         = tests.stripe_fee(6450) + tests.stripe_fee(4180),
    'the venue owes Stripe''s fee on both payments';
  -- Recording the line again changes nothing.
  perform tests.act_as_service_role();
  for v_row in select * from public.booking_cancellation_lines where cancellation_id = (v_done ->> 'cancellation_id')::uuid loop
    perform public.cancellation_venue_payable(v_row);
  end loop;
  perform tests.act_as_postgres();
  assert (select count(*) from public.venue_payables where booking_id = v_booking.id and reason = 'venue_cancelled_stripe_fee') = 2,
    'each fee once';
  assert (select balanced from public.money_balance(v_booking.id)), 'the books balance';
end $$;

-- 4. Worked example F.
do $$
declare
  v record := tests.mf3_venue('mf3-f');
  v_day date := tests.cyprus_today() + 3;
  v_booker uuid := tests.create_user('mf3-f-booker@futty.test');
  v_player uuid;
  v_booking public.venue_bookings;
  v_change public.booking_format_moves;
  v_mine jsonb;
  v_app jsonb;
  v_other public.venue_bookings;
  n public.notifications;
  v_pay_by text;
begin
  v_booking := tests.mf3_book(v.venue, v_booker, v_day, '18:00', '19:00', array[v.p1], p_players => 1, p_intent => 'pi_mf3_f');
  v_player := (tests.player(v_booking.id, 1)).profile_id;
  perform tests.mf3_move(v.owner, v_booking.id, v_day, '18:00', array[v.p1, v.p2]);
  v_change := tests.mf3_change(v_booking.id);

  -- The bank asks for 3-D Secure: the booker has 15 minutes to pay in the app.
  perform tests.act_as_service_role();
  perform public.move_format_charge_needs_booker(v_change.id, 'pi_mf3_f_move', 'requires_action');
  perform tests.act_as_postgres();
  v_change := tests.mf3_change(v_booking.id);
  assert v_change.status = 'awaiting_booker' and v_change.stripe_payment_intent_id = 'pi_mf3_f_move',
    format('waiting for the booker, got %s', row_to_json(v_change));
  v_pay_by := to_char(v_change.pay_by at time zone 'Asia/Nicosia', 'HH24:MI');

  -- booking_move_pay_difference: to the booker only, always sent.
  assert tests.notified(v_booker, 'booking_move_pay_difference') = 1, 'the booker is told';
  assert tests.notified(v_player, 'booking_move_pay_difference') = 0, 'nobody else';
  assert tests.notified(v.owner, 'booking_move_pay_difference') = 0, 'not the staff';
  assert (select always_sent from public.notification_types where type = 'booking_move_pay_difference'), 'always sent';
  n := tests.last_notification(v_booker, 'booking_move_pay_difference');
  assert n.title = 'Pay the difference', format('the stored title, got %s', n.title);
  assert n.body = format('Pay the difference for your new booking: €41.80 by %s', v_pay_by),
    format('the stored body, got %s', n.body);
  assert n.data @> jsonb_build_object('words', 'values', 'bookingId', v_booking.id, 'venue',
                                      (select name from public.venues where id = v.venue),
                                      'game_padday', to_char(v_day, 'YYYY-MM-DD'), 'time', '18:00',
                                      'amount_cents', 4180, 'pay_by_time', v_pay_by),
    format('the values the words are built from, got %s', n.data);
  assert jsonb_typeof(n.data -> 'amount_cents') = 'number', 'the amount in integer cents';
  assert not (n.data ? 'booking_id'), 'bookingId, not booking_id';
  -- Asked again (a retry of the job): told once.
  perform tests.act_as_service_role();
  perform public.move_format_charge_needs_booker(v_change.id, 'pi_mf3_f_move', 'requires_action');
  perform tests.act_as_postgres();
  assert tests.notified(v_booker, 'booking_move_pay_difference') = 1, 'told once';

  -- /booking-payment reads the difference and its deadline.
  perform tests.act_as(v_booker);
  v_mine := public.my_share_payment(v_booking.id);
  perform tests.act_as_postgres();
  assert v_mine -> 'move_difference' @> jsonb_build_object('move_id', v_change.id, 'status', 'awaiting_booker',
                                                           'amount_cents', 4180, 'expired', false)
         and (v_mine -> 'move_difference' ->> 'pay_by')::timestamptz = v_change.pay_by,
    format('the difference to pay by its deadline, got %s', v_mine);
  assert v_mine ->> 'status' = 'paid', 'his own share stays paid';
  perform tests.act_as(v_player);
  assert public.my_share_payment(v_booking.id) -> 'move_difference' = 'null'::jsonb, 'only the booker pays it';
  perform tests.act_as_postgres();
  -- pay-move-difference: what to pay, for the booker only.
  perform tests.act_as_service_role();
  v_app := public.move_format_app_payment(v_booking.id, v_booker);
  perform tests.act_as_postgres();
  assert v_app @> jsonb_build_object('move_id', v_change.id, 'amount_cents', 4180, 'fee_cents', 180,
                                     'intent_id', 'pi_mf3_f_move', 'app_intent', false),
    format('what the app pays, got %s', v_app);
  perform tests.act_as_service_role();
  assert tests.error_of(format('select public.move_format_app_payment(%L, %L)', v_booking.id, v_player)) = 'nothing_to_pay',
    'nobody else pays it';
  perform public.move_format_app_intent(v_change.id, 'pi_mf3_f_app');
  perform tests.act_as_postgres();
  assert (tests.mf3_change(v_booking.id)).stripe_payment_intent_id = 'pi_mf3_f_app'
         and (tests.mf3_change(v_booking.id)).app_intent, 'the app''s payment is the one now';

  -- 15 minutes go by unpaid.
  update public.booking_format_moves set pay_by = now() - interval '1 second' where id = v_change.id;
  perform tests.act_as_service_role();
  assert exists (select 1 from public.move_format_expired_due() d where d.move_id = v_change.id and d.intent_id = 'pi_mf3_f_app'),
    'due to expire, with the payment to cancel first';
  assert tests.error_of(format('select public.move_format_app_payment(%L, %L)', v_booking.id, v_booker)) = 'payment_expired',
    'too late to pay';
  perform public.move_format_expired(v_change.id);
  perform tests.act_as_postgres();

  -- F: nothing changes; the 7 v 7 slot is released.
  assert (tests.mf3_change(v_booking.id)).status = 'expired', 'expired';
  assert (select (format, capacity, amount_cents, start_time, switched_at) from public.venue_bookings where id = v_booking.id)
         = ('5-a-side'::text, 10, 6000, time '18:00', null::timestamptz), 'F: still a 5 v 5 at its old time';
  assert (select array_agg(pitch_id) from public.booking_pitches where booking_id = v_booking.id) = array[v.p1], 'on Pitch 1';
  assert not exists (select 1 from public.money_ledger where booking_id = v_booking.id and reason = 'move_format_charge'),
    'no money moved';
  v_other := tests.mf3_book(v.venue, tests.create_user('mf3-f-other@futty.test'), v_day, '20:00', '21:00', array[v.p2],
                            p_mode => 'each_pays_own_spot');
  assert tests.mf3_check(v.owner, v_other.id, v_day, '18:00', array[v.p2]) @> '{"ok": true}', 'the 7 v 7 slot is released';
  perform tests.act_as(v_booker);
  assert public.my_share_payment(v_booking.id) -> 'move_difference' @> '{"status": "expired", "expired": true}',
    'the booker''s screen says the time ran out';
  perform tests.act_as_postgres();

  -- A payment that lands after it expired goes back.
  assert tests.mf3_paid(v_change.id, 'pi_mf3_f_app', 4180) @> '{"result": "refund"}', 'refunded, not moved';
  assert (select format from public.venue_bookings where id = v_booking.id) = '5-a-side', 'still a 5 v 5';

  -- The venue can try again (Panos, 13 December).
  assert tests.mf3_check(v.owner, v_booking.id, v_day, '18:00', array[v.p1, v.p2]) @> '{"ok": true}',
    'an expired attempt doesn''t count as the format switch';
end $$;

-- 5. Worked example G, and remove_players_first.
do $$
declare
  v record := tests.mf3_venue('mf3-g');
  v_day date := tests.cyprus_today() + 3;
  v_booker uuid := tests.create_user('mf3-g-booker@futty.test');
  v_booking public.venue_bookings;
  v_full public.venue_bookings;
  v_share public.booking_payment_shares;
  v_check jsonb;
  v_result jsonb;
  v_change public.booking_format_moves;
  v_due jsonb;
  v_plan jsonb;
begin
  v_booking := tests.mf3_book(v.venue, v_booker, v_day, '18:00', '19:00', array[v.p1, v.p2], p_format => '7-a-side',
                              p_players => 5, p_intent => 'pi_mf3_g');
  v_share := tests.player(v_booking.id, 0);
  assert v_share.status = 'paid' and v_share.amount_cents = 10630, format('the booker paid €106.30, got %s', v_share.amount_cents);

  v_check := tests.mf3_check(v.owner, v_booking.id, v_day, '18:00', array[v.p1]);
  assert v_check @> '{"ok": true}' and v_check -> 'format_change' @> jsonb_build_object(
    'direction', 'smaller', 'from_format', '7-a-side', 'to_format', '5-a-side', 'to_capacity', 10,
    'new_price_cents', 6000, 'price_difference_cents', 4000, 'charge_cents', 0, 'refund_cents', 4000,
    'total_paid_cents', 6630, 'venue_gets_cents', 5950),
    format('G: €40.00 back, the venue gets €59.50, got %s', v_check);

  v_result := tests.mf3_move(v.owner, v_booking.id, v_day, '18:00', array[v.p1]);
  assert v_result @> '{"status": "moved"}', format('moved at once, got %s', v_result);
  v_booking := (select b from public.venue_bookings b where b.id = v_booking.id);
  assert (v_booking.format, v_booking.capacity, v_booking.amount_cents, v_booking.pitches) = ('5-a-side'::text, 10, 6000, 1),
    format('a 5 v 5 now, got %s', row_to_json(v_booking));
  assert v_booking.switched_at = now(), 'its one format switch';
  assert (select array_agg(pitch_id) from public.booking_pitches where booking_id = v_booking.id) = array[v.p1],
    'on Pitch 1; Pitch 2 is free';
  assert tests.notified(v_booker, 'booking_moved') = 1, 'told it moved';
  v_change := tests.mf3_change(v_booking.id);
  assert (v_change.status, v_change.direction, v_change.amount_cents) = ('refund_due'::text, 'smaller'::text, 4000),
    format('€40.00 to give back, got %s', row_to_json(v_change));
  assert (select id from public.booking_moves where booking_id = v_booking.id) = v_change.id, 'the move keeps its id';

  -- run-payment-jobs: back to the card he paid with.
  perform tests.act_as_service_role();
  select to_jsonb(d) into v_due from public.move_format_refunds_due() d where d.move_id = v_change.id;
  assert v_due @> jsonb_build_object('booking_id', v_booking.id, 'stripe_intent_id', 'pi_mf3_g', 'amount_cents', 4000),
    format('the refund to make, got %s', v_due);
  perform public.move_format_refund_done(v_change.id, 're_mf3_g', 4000);
  perform public.move_format_refund_done(v_change.id, 're_mf3_g', 4000);
  perform tests.act_as_postgres();
  assert (tests.mf3_change(v_booking.id)).status = 'refunded', 'given back';
  assert (select (count(*), sum(amount_cents)) from public.money_ledger
          where kind = 'refund' and stripe_intent_id = 'pi_mf3_g' and reason = 'move_format_refund') = (1::bigint, 4000::bigint),
    'G: €40.00 back to the booker''s card, once';
  assert (select sum(futty_cents) + sum(stripe_fee_cents) from public.money_ledger where booking_id = v_booking.id) = 630,
    'the fee stays';
  assert (select sum(venue_cents) from public.money_ledger where booking_id = v_booking.id)
         - public.venue_app_fee_players(v_booking) * v_booking.venue_fee_per_player_cents = 5950,
    'G: the venue gets €59.50 (€60.00 − 10 × €0.05)';
  assert (select balanced from public.money_balance(v_booking.id)), 'the books balance';
  assert tests.mf3_check(v.owner, v_booking.id, v_day, '18:00', array[v.p1, v.p2]) ->> 'reason' = 'already_switched',
    'once per booking';

  -- A later cancel counts what was paid in total, less what came back.
  v_plan := tests.plan(v_booking.id, 'venue', v.owner);
  assert tests.quote_line(v_plan, v_share.id) @> '{"window": "venue", "refund_cents": 6630}',
    format('€66.30 left to give back, got %s', v_plan);

  -- The players who joined must fit: 11 is too many for a 5 v 5.
  v_full := tests.mf3_book(v.venue, tests.create_user('mf3-g-full@futty.test'), v_day, '20:00', '21:00', array[v.p1, v.p2],
                           p_format => '7-a-side', p_players => 10, p_intent => 'pi_mf3_g_full');
  assert tests.mf3_check(v.owner, v_full.id, v_day, '20:00', array[v.p1]) @> '{"ok": false, "reason": "remove_players_first"}',
    '«Πρώτα ο διοργανωτής πρέπει να αφαιρέσει παίκτες»';
end $$;

-- 6. The refusals.
do $$
declare
  v record := tests.mf3_venue('mf3-r');
  v_day date := tests.cyprus_today() + 3;
  v_booking public.venue_bookings;
  v_check jsonb;
begin
  -- H: each player pays.
  v_booking := tests.mf3_book(v.venue, tests.create_user('mf3-r-each@futty.test'), v_day, '09:00', '10:00', array[v.p1],
                              p_mode => 'each_pays_own_spot', p_intent => 'pi_mf3_r_each');
  assert tests.mf3_check(v.owner, v_booking.id, v_day, '09:00', array[v.p1, v.p2]) ->> 'reason' = 'same_format_only',
    'H: only within its format';

  -- Paid for everyone but only held (still in its free hour).
  v_booking := tests.mf3_book(v.venue, tests.create_user('mf3-r-held@futty.test'), v_day, '10:00', '11:00', array[v.p1]);
  perform tests.pay_ago((tests.player(v_booking.id, 0)).id, 'pi_mf3_r_held', interval '10 minutes');
  assert (tests.player(v_booking.id, 0)).status = 'authorized', 'held';
  -- Retest 14 December: a temporary refusal, with the time it's taken
  -- (pay-move-payment-not-taken-yet.test.sql).
  assert tests.mf3_check(v.owner, v_booking.id, v_day, '10:00', array[v.p1, v.p2]) ->> 'reason' = 'payment_not_taken_yet',
    'only once his payment is taken';

  -- Paid partly with venue credit.
  v_booking := tests.mf3_book(v.venue, tests.create_user('mf3-r-credit@futty.test'), v_day, '11:00', '12:00', array[v.p1]);
  perform tests.give_credit(v_booking.created_by, v.venue, 1000);
  perform tests.pay_ago((tests.player(v_booking.id, 0)).id, 'pi_mf3_r_credit', interval '2 hours', 'card', true);
  assert (tests.player(v_booking.id, 0)).credit_cents > 0, 'credit paid part';
  assert tests.mf3_check(v.owner, v_booking.id, v_day, '11:00', array[v.p1, v.p2]) ->> 'reason' = 'not_paid_by_card',
    'only by card';

  -- Switched 5 v 5 -> 6 v 6 already.
  v_booking := tests.mf3_book(v.venue, tests.create_user('mf3-r-switch@futty.test'), v_day, '12:00', '13:00', array[v.p1],
                              p_intent => 'pi_mf3_r_switch');
  update public.venue_bookings set switched_at = now() - interval '1 hour', switched_by = created_by,
                                   booked_capacity = capacity, capacity = 12
  where id = v_booking.id;
  assert tests.mf3_check(v.owner, v_booking.id, v_day, '12:00', array[v.p1, v.p2]) ->> 'reason' = 'already_switched',
    'its one format switch is used';

  -- No 7-a-side price.
  v_booking := tests.mf3_book(v.venue, tests.create_user('mf3-r-price@futty.test'), v_day, '13:00', '14:00', array[v.p1],
                              p_intent => 'pi_mf3_r_price');
  delete from public.price_rules where venue_id = v.venue and format = '7-a-side';
  assert tests.mf3_check(v.owner, v_booking.id, v_day, '13:00', array[v.p1, v.p2]) ->> 'reason' = 'no_price', 'no price';
  perform tests.set_price(v.venue, '7-a-side', 10000);

  -- A booking under the cancellation rules from before 7 December.
  v_booking := tests.mf3_book(v.venue, tests.create_user('mf3-r-old@futty.test'), v_day, '14:00', '15:00', array[v.p1],
                              p_intent => 'pi_mf3_r_old');
  perform tests.old_cancel_policy(v_booking.id);
  assert tests.mf3_check(v.owner, v_booking.id, v_day, '14:00', array[v.p1, v.p2]) ->> 'reason' = 'old_cancellation_policy',
    'old rules';

  -- The move refuses what the check refuses.
  assert tests.error_as(v.owner, format('select public.booking_move(%L, %L, %L, %L)', v_booking.id, v_day, '14:00',
                                        array[v.p1, v.p2])) = 'old_cancellation_policy', 'and the move refuses it';
end $$;

-- 7. Security.
do $$
declare
  v record := tests.mf3_venue('mf3-s');
  v_day date := tests.cyprus_today() + 3;
  v_booker uuid := tests.create_user('mf3-s-booker@futty.test');
  v_stranger uuid := tests.create_user('mf3-s-stranger@futty.test');
  v_booking public.venue_bookings;
  v_change public.booking_format_moves;
  v_fn text;
begin
  v_booking := tests.mf3_book(v.venue, v_booker, v_day, '18:00', '19:00', array[v.p1], p_intent => 'pi_mf3_s');
  assert tests.error_as(v_stranger, format('select public.booking_move(%L, %L, %L, %L)', v_booking.id, v_day, '18:00',
                                           array[v.p1, v.p2])) = 'not_venue_staff', 'staff only';
  perform tests.mf3_move(v.owner, v_booking.id, v_day, '18:00', array[v.p1, v.p2]);
  v_change := tests.mf3_change(v_booking.id);

  -- The staff and the booker read it; nobody else; never the Stripe ids.
  perform tests.act_as(v.owner);
  assert (select count(*) from public.booking_format_moves where booking_id = v_booking.id) = 1, 'the staff see it';
  perform tests.act_as(v_booker);
  assert (select (status, amount_cents) from public.booking_format_moves where booking_id = v_booking.id)
         = ('charging'::text, 4180), 'the booker sees it';
  assert tests.error_of('select stripe_payment_intent_id from public.booking_format_moves') like 'permission denied%',
    'not the Stripe ids';
  perform tests.act_as(v_stranger);
  assert (select count(*) from public.booking_format_moves where booking_id = v_booking.id) = 0, 'nobody else';
  assert tests.error_of(format('insert into public.booking_format_moves (booking_id) values (%L)', v_booking.id))
         like 'permission denied%', 'written only by the server';
  perform tests.act_as_postgres();

  foreach v_fn in array array[
    'booking_move_format_paid(uuid, text, integer, integer)', 'move_format_charges_due()',
    'move_format_charge_sent(uuid, text)', 'move_format_charge_needs_booker(uuid, text, text)',
    'move_format_charge_errored(uuid, text, text)', 'move_format_expired_due()', 'move_format_expired(uuid)',
    'move_format_refunds_due()', 'move_format_refund_done(uuid, text, integer)', 'move_format_refund_failed(uuid, text)',
    'move_format_app_payment(uuid, uuid)', 'move_format_app_intent(uuid, text)',
    'booking_move_apply(uuid, date, time, uuid[], uuid, uuid)'
  ] loop
    assert not has_function_privilege('authenticated', 'public.' || v_fn, 'execute'), format('%s is internal', v_fn);
    assert not has_function_privilege('anon', 'public.' || v_fn, 'execute'), format('%s is internal (anon)', v_fn);
    assert has_function_privilege('service_role', 'public.' || v_fn, 'execute'), format('%s is the server''s', v_fn);
    assert (select p.proconfig @> array['search_path=""'] from pg_proc p
            where p.oid = ('public.' || v_fn)::regprocedure), format('%s sets search_path', v_fn);
  end loop;
  assert has_function_privilege('authenticated', 'public.booking_move(uuid, date, time, uuid[], text)', 'execute'),
    'the dashboard moves';
  assert has_function_privilege('authenticated', 'public.booking_move_check(uuid, date, time, uuid[], text)', 'execute'),
    'and asks first';
end $$;

rollback;
