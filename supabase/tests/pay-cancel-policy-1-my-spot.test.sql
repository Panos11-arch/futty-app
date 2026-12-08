-- P1a: the venue cancellation policy, a player cancelling their own spot
-- (docs/specs/13-payments-bookings.md, "Venue cancellation policy (decided
-- by Panos, 7 December)"). On a €60 5 v 5 at a venue on the default
-- 12-hour cutoff, each share €6.45 (€6.00 + €0.45):
--   1. window 2, card: €5.95 back to the card, Futty keeps €0.50 (€0.15
--      after Stripe's €0.35), the venue nothing, no credit;
--   2. window 2, paid fully with credit: €5.95 back to the same credit, its
--      expiry kept;
--   3. window 2, €5.00 credit + €1.45 card: €0.95 to the card, €5.00 back to
--      the credit;
--   4. window 2, Premium €6.00: €5.50 back to the card;
--   5. window 2, a share still only held: taken first, then €5.95 back;
--   6. the free hour: everything back; booked inside the cutoff: no free
--      hour (non-refundable);
--   7. the cutoff, 12 hours: exactly 12 hours before kickoff is window 2,
--      one minute later nothing back.
-- Every example's books balance (money_balance).
begin;

-- 1. €6.45 by card, window 2.
do $$
declare
  v_booker uuid := tests.create_user('cp1-card-booker@futty.test');
  v_venue uuid := tests.create_venue(p_pitches => 1);
  v_booking public.venue_bookings;
  v_share public.booking_payment_shares;
  v_quote jsonb;
  v_done jsonb;
  v_line public.booking_cancellation_lines;
  v_work record;
  v_books record;
begin
  perform tests.set_price(v_venue, '5-a-side', 6000);
  v_booking := tests.booking_with_players(v_booker, v_venue, 'each_pays_own_spot', 1, tests.cyprus_today() + 3,
                                          p_label => 'cp1-card', p_policy => 'new');
  assert (v_booking.refund_cutoff_hours, v_booking.cancel_fee_cents, v_booking.no_credit_refunds) = (12, 50, true),
    format('a new booking takes the venue''s 12 hours, €0.50 and the new policy, got %s', row_to_json(v_booking));
  perform tests.pay_ago((tests.player(v_booking.id, 0)).id, 'pi_cp1_card_0');
  v_share := tests.pay_ago((tests.player(v_booking.id, 1)).id, 'pi_cp1_card_1', interval '2 hours');
  assert v_share.status = 'paid', 'taken after its free hour';

  v_quote := tests.plan(v_booking.id, 'my_spot', v_share.profile_id);
  assert (v_quote -> 'lines' -> 0) @> jsonb_build_object(
    'window', 'middle', 'action', 'keep_and_refund', 'value_cents', 645, 'kept_cents', 50, 'refund_cents', 595,
    'credit_cents', 0, 'needs_capture', false), format('window 2: 50 kept, 595 to the card; got %s', v_quote);
  assert v_quote ->> 'refunds_stop_at' = to_jsonb(tests.kickoff_of(v_booking.id) - interval '12 hours') #>> '{}',
    format('refunds stop at the booking''s cutoff, got %s', v_quote ->> 'refunds_stop_at');

  v_done := tests.cancel(v_booking.id, 'my_spot', v_share.profile_id);
  v_line := tests.line(v_done, v_share.id);
  assert v_line.work = 'pending' and v_line.next_attempt_at <= now(), 'the card refund is due at once';
  assert not exists (select 1 from public.venue_credits where profile_id = v_share.profile_id), 'no credit';
  select * into v_work from public.cancellation_work((v_done ->> 'cancellation_id')::uuid);
  assert (v_work.kind, v_work.amount_cents, v_work.stripe_intent_id) = ('refund_part'::text, 595, 'pi_cp1_card_1'::text),
    format('a 595 refund of the card payment, got %s', row_to_json(v_work));

  perform tests.act_as_service_role();
  assert public.cancellation_line_card_refunded(v_line.id, 're_cp1_card', 595), 'recorded';
  assert not public.cancellation_line_card_refunded(v_line.id, 're_cp1_card', 595), 'once';
  perform tests.act_as_postgres();
  select * into v_line from public.booking_cancellation_lines where id = v_line.id;
  assert v_line.work = 'done', 'done';
  assert (tests.share_of(v_booking.id, v_share.profile_id)).status = 'credited',
    'the spot is released (credited: partly kept, as a middle-window cancel always was)';

  select * into v_books from tests.share_books(v_share.id);
  assert (v_books.venue, v_books.futty, v_books.stripe, v_books.refunded, v_books.credit) = (0, 15, 35, 595, 0),
    format('venue 0, Futty 15 (50 less Stripe''s 35), refunded 595, no credit; got %s', row_to_json(v_books));
  assert (select reason from public.money_ledger where share_id = v_share.id and kind = 'refund') = 'my_spot_keep_and_refund',
    'the refund carries its reason';
  assert (select balanced from public.money_balance(v_booking.id)), 'the books balance';
end $$;

-- 2. €6.45 paid fully with credit, window 2: €5.95 back to the same credit.
do $$
declare
  v_booker uuid := tests.create_user('cp1-credit-booker@futty.test');
  v_player uuid := tests.create_user('cp1-credit-player@futty.test');
  v_venue uuid := tests.create_venue(p_pitches => 1);
  v_booking public.venue_bookings;
  v_share public.booking_payment_shares;
  v_credit uuid;
  v_expires timestamptz;
  v_quote jsonb;
  v_done jsonb;
begin
  perform tests.set_price(v_venue, '5-a-side', 6000);
  v_credit := tests.give_credit(v_player, v_venue, 645, interval '30 days');
  select expires_at into v_expires from public.venue_credits where id = v_credit;
  v_booking := tests.booking_with_players(v_booker, v_venue, 'each_pays_own_spot', 0, tests.cyprus_today() + 3,
                                          p_label => 'cp1-credit', p_policy => 'new');
  perform tests.pay_ago((tests.player(v_booking.id, 0)).id, 'pi_cp1_credit_0');
  v_share := tests.join_booking(v_booking.id, v_player);
  perform tests.act_as_service_role();
  perform public.plan_share_payment(v_share.id, v_player, 'card', false, true);
  perform public.attach_share_setup(v_share.id, v_player, 'card', 'seti_cp1_credit', null, true);
  perform public.share_card_saved(v_share.id, 'seti_cp1_credit', 'pm_cp1_credit', now() - interval '2 hours');
  perform tests.act_as_postgres();
  assert (select remaining_cents from public.venue_credits where id = v_credit) = 0, 'all of it spent';

  v_quote := tests.plan(v_booking.id, 'my_spot', v_player);
  assert (v_quote -> 'lines' -> 0) @> jsonb_build_object(
    'window', 'middle', 'action', 'keep_and_refund', 'paid_cents', 0, 'credit_used_cents', 645, 'value_cents', 645,
    'kept_cents', 50, 'credit_cents', 595, 'refund_cents', 0), format('595 back to the credit; got %s', v_quote);
  v_done := tests.cancel(v_booking.id, 'my_spot', v_player);
  assert (tests.line(v_done, v_share.id)).work = 'none', 'nothing to do at Stripe';
  assert (select (remaining_cents, expires_at) from public.venue_credits where id = v_credit) = (595, v_expires),
    'the 595 is back on the same credit, its expiry kept';
  assert (select count(*) from public.venue_credits where profile_id = v_player) = 1, 'no new credit';
  assert (select balanced from public.money_balance(v_booking.id)), 'the books balance';
end $$;

-- 3. €5.00 credit + €1.45 card, window 2: €0.95 to the card, €5.00 to the credit.
do $$
declare
  v_booker uuid := tests.create_user('cp1-mixed-booker@futty.test');
  v_player uuid := tests.create_user('cp1-mixed-player@futty.test');
  v_venue uuid := tests.create_venue(p_pitches => 1);
  v_booking public.venue_bookings;
  v_share public.booking_payment_shares;
  v_credit uuid;
  v_quote jsonb;
  v_done jsonb;
  v_line public.booking_cancellation_lines;
begin
  perform tests.set_price(v_venue, '5-a-side', 6000);
  v_credit := tests.give_credit(v_player, v_venue, 500, interval '30 days');
  v_booking := tests.booking_with_players(v_booker, v_venue, 'each_pays_own_spot', 0, tests.cyprus_today() + 3,
                                          p_label => 'cp1-mixed', p_policy => 'new');
  perform tests.pay_ago((tests.player(v_booking.id, 0)).id, 'pi_cp1_mixed_0');
  v_share := tests.join_booking(v_booking.id, v_player);
  v_share := tests.pay_ago(v_share.id, 'pi_cp1_mixed_1', interval '2 hours', 'card', true);
  assert (v_share.status, v_share.amount_cents, v_share.credit_cents) = ('paid', 145, 500), '145 by card, 500 credit';

  v_quote := tests.plan(v_booking.id, 'my_spot', v_player);
  assert (v_quote -> 'lines' -> 0) @> jsonb_build_object(
    'window', 'middle', 'action', 'keep_and_refund', 'paid_cents', 145, 'credit_used_cents', 500, 'value_cents', 645,
    'kept_cents', 50, 'refund_cents', 95, 'credit_cents', 500), format('95 to the card, 500 to the credit; got %s', v_quote);
  v_done := tests.cancel(v_booking.id, 'my_spot', v_player);
  assert (select remaining_cents from public.venue_credits where id = v_credit) = 500, 'the 500 is back on its credit';
  v_line := tests.line(v_done, v_share.id);
  perform tests.act_as_service_role();
  perform public.cancellation_line_card_refunded(v_line.id, 're_cp1_mixed', 95);
  perform tests.act_as_postgres();
  assert (select amount_cents from public.money_ledger where share_id = v_share.id and kind = 'refund') = 95, '95 refunded';
  assert (select count(*) from public.venue_credits where profile_id = v_player) = 1, 'no new credit';
  assert (select balanced from public.money_balance(v_booking.id)), 'the books balance';
end $$;

-- 4. Premium, €6.00 (no fee on his own spot), window 2: €5.50 to the card.
do $$
declare
  v_booker uuid := tests.create_user('cp1-premium-booker@futty.test');
  v_player uuid := tests.create_user('cp1-premium-player@futty.test');
  v_venue uuid := tests.create_venue(p_pitches => 1);
  v_booking public.venue_bookings;
  v_share public.booking_payment_shares;
  v_quote jsonb;
  v_done jsonb;
begin
  perform tests.set_price(v_venue, '5-a-side', 6000);
  perform tests.make_premium(v_player);
  v_booking := tests.booking_with_players(v_booker, v_venue, 'each_pays_own_spot', 0, tests.cyprus_today() + 3,
                                          p_label => 'cp1-premium', p_policy => 'new');
  perform tests.pay_ago((tests.player(v_booking.id, 0)).id, 'pi_cp1_premium_0');
  v_share := tests.join_booking(v_booking.id, v_player);
  v_share := tests.pay_ago(v_share.id, 'pi_cp1_premium_1', interval '2 hours');
  assert v_share.amount_cents = 600, 'a Premium player pays 600';
  v_quote := tests.plan(v_booking.id, 'my_spot', v_player);
  assert (v_quote -> 'lines' -> 0) @> jsonb_build_object(
    'window', 'middle', 'action', 'keep_and_refund', 'value_cents', 600, 'kept_cents', 50, 'refund_cents', 550),
    format('550 to the card; got %s', v_quote);
  v_done := tests.cancel(v_booking.id, 'my_spot', v_player);
  perform tests.act_as_service_role();
  perform public.cancellation_line_card_refunded((tests.line(v_done, v_share.id)).id, 're_cp1_premium', 550);
  perform tests.act_as_postgres();
  assert (select balanced from public.money_balance(v_booking.id)), 'the books balance';
  assert (select futty + stripe from tests.share_books(v_share.id)) = 50, 'Futty''s 50, Stripe''s fee out of it';
end $$;

-- 5. Window 2, the share only held (its capture is late): taken first, then 595 back.
do $$
declare
  v_booker uuid := tests.create_user('cp1-held-booker@futty.test');
  v_venue uuid := tests.create_venue(p_pitches => 1);
  v_booking public.venue_bookings;
  v_share public.booking_payment_shares;
  v_quote jsonb;
  v_done jsonb;
  v_line public.booking_cancellation_lines;
  v_work record;
begin
  perform tests.set_price(v_venue, '5-a-side', 6000);
  v_booking := tests.booking_with_players(v_booker, v_venue, 'each_pays_own_spot', 1, tests.cyprus_today() + 3,
                                          p_label => 'cp1-held', p_policy => 'new');
  perform tests.pay_ago((tests.player(v_booking.id, 0)).id, 'pi_cp1_held_0');
  v_share := tests.pay_ago((tests.player(v_booking.id, 1)).id, 'pi_cp1_held_1', interval '10 minutes');
  update public.booking_payment_shares set held_at = now() - interval '2 hours', capture_due_at = now() - interval '1 hour'
  where id = v_share.id;
  v_quote := tests.plan(v_booking.id, 'my_spot', v_share.profile_id);
  assert (v_quote -> 'lines' -> 0) @> jsonb_build_object(
    'window', 'middle', 'action', 'keep_and_refund', 'kept_cents', 50, 'refund_cents', 595, 'needs_capture', true),
    format('taken first; got %s', v_quote);
  v_done := tests.cancel(v_booking.id, 'my_spot', v_share.profile_id);
  v_line := tests.line(v_done, v_share.id);
  select * into v_work from public.cancellation_work((v_done ->> 'cancellation_id')::uuid);
  assert (v_work.kind, v_work.amount_cents) = ('capture'::text, 645), format('capture 645 first, got %s', row_to_json(v_work));
  perform tests.act_as_service_role();
  assert public.cancellation_line_captured(v_line.id, 645, 35), 'taken';
  perform tests.act_as_postgres();
  select * into v_line from public.booking_cancellation_lines where id = v_line.id;
  assert v_line.work = 'pending', 'still to refund';
  select * into v_work from public.cancellation_line_work(v_line.id);
  assert (v_work.kind, v_work.amount_cents) = ('refund_part'::text, 595), format('then 595 back, got %s', row_to_json(v_work));
  perform tests.act_as_service_role();
  perform public.cancellation_line_card_refunded(v_line.id, 're_cp1_held', 595);
  perform tests.act_as_postgres();
  assert (select (venue, futty, stripe, refunded) from tests.share_books(v_share.id)) = (0, 15, 35, 595),
    'as when it was already taken';
  assert (select balanced from public.money_balance(v_booking.id)), 'the books balance';
end $$;

-- 6. The free hour: everything back. Booked inside the cutoff: no free hour.
do $$
declare
  v_booker uuid := tests.create_user('cp1-free-booker@futty.test');
  v_venue uuid := tests.create_venue(p_pitches => 1);
  v_booking public.venue_bookings;
  v_share public.booking_payment_shares;
  v_late public.booking_payment_shares;
  v_quote jsonb;
  v_plan jsonb;
begin
  perform tests.set_price(v_venue, '5-a-side', 6000);
  v_booking := tests.booking_with_players(v_booker, v_venue, 'each_pays_own_spot', 2, tests.cyprus_today() + 3,
                                          p_label => 'cp1-free', p_policy => 'new');
  perform tests.pay_ago((tests.player(v_booking.id, 0)).id, 'pi_cp1_free_0');
  v_share := tests.pay_ago((tests.player(v_booking.id, 1)).id, 'pi_cp1_free_1', interval '10 minutes');
  v_quote := tests.plan(v_booking.id, 'my_spot', v_share.profile_id);
  assert (v_quote -> 'lines' -> 0) @> jsonb_build_object(
    'window', 'free', 'action', 'release', 'value_cents', 645, 'refund_cents', 645, 'kept_cents', 0),
    format('free hour: everything back; got %s', v_quote);

  -- 11 hours before kickoff, inside the 12-hour cutoff: non-refundable.
  perform tests.set_kickoff(v_booking.id, now() + interval '11 hours');
  v_late := tests.player(v_booking.id, 2);
  perform tests.act_as_service_role();
  assert tests.error_of(format($q$ select public.plan_share_payment(%L, %L, 'card', false) $q$,
                               v_late.id, v_late.profile_id)) = 'non_refundable_not_accepted',
    'inside the booking''s cutoff the notice must be accepted';
  v_plan := public.plan_share_payment(v_late.id, v_late.profile_id, 'card', true);
  perform tests.act_as_postgres();
  assert v_plan @> '{"non_refundable": true, "capture_method": "immediate"}', format('taken at once, got %s', v_plan);
  perform tests.hold_share(v_late.id, 'pi_cp1_free_2', p_accept => true);
  v_quote := tests.plan(v_booking.id, 'my_spot', v_late.profile_id);
  assert (v_quote -> 'lines' -> 0) @> jsonb_build_object('window', 'late', 'action', 'keep'),
    format('no free hour when booked inside the cutoff; got %s', v_quote);
end $$;

-- 7. Cutoff 12 hours: exactly 12 hours before kickoff is window 2; a minute later nothing back.
do $$
declare
  v_booker uuid := tests.create_user('cp1-edge-booker@futty.test');
  v_venue uuid := tests.create_venue(p_pitches => 1);
  v_booking public.venue_bookings;
  v_share public.booking_payment_shares;
begin
  perform tests.set_price(v_venue, '5-a-side', 6000);
  v_booking := tests.booking_with_players(v_booker, v_venue, 'each_pays_own_spot', 1, tests.cyprus_today() + 3,
                                          p_label => 'cp1-edge', p_policy => 'new');
  perform tests.pay_ago((tests.player(v_booking.id, 0)).id, 'pi_cp1_edge_0');
  v_share := tests.pay_ago((tests.player(v_booking.id, 1)).id, 'pi_cp1_edge_1', interval '2 hours');
  perform tests.set_kickoff(v_booking.id, now() + interval '12 hours');
  assert (tests.quote_line(tests.plan(v_booking.id, 'my_spot', v_share.profile_id), v_share.id)) ->> 'window' = 'middle',
    'exactly 12 hours before kickoff is still window 2';
  perform tests.set_kickoff(v_booking.id, now() + interval '11 hours 59 minutes');
  assert (tests.quote_line(tests.plan(v_booking.id, 'my_spot', v_share.profile_id), v_share.id))
         @> '{"window": "late", "action": "keep", "kept_cents": 645}',
    'a minute later nothing comes back';
end $$;

rollback;
