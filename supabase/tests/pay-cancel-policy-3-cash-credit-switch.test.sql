-- P1a: the venue cancellation policy for cash, frozen credit and a switch
-- to more players (docs/specs/13-payments-bookings.md, "Venue cancellation
-- policy (decided by Panos, 7 December)" and Panos's answers of 7 December),
-- €60 5 v 5:
--   1. a ticked cash player (€6.00 cash + €0.45 card fee), window 2: the
--      card fee (€0.45) is kept, €0.05 kept from the cash (the venue owes
--      Futty €0.05), €5.95 handed back in cash, listed for staff until they
--      tick it;
--   2. a cash player not ticked (only the €0.45 card fee), window 2: the
--      €0.45 kept, nothing back, nothing owed by the venue; in the free
--      hour the €0.45 goes back to the card;
--   3. a share paid with credit whose purchase is then disputed (C1): the
--      €5.95 comes back to that credit still frozen;
--   4. 5 v 5 -> 6 v 6: €1.00 back to each card as a partial refund (no
--      credit); a credit-paid share gets it back on its credit, a ticked
--      cash player in cash; a held share once it is taken; cancelling
--      afterwards works from what is left (€4.95 back).
begin;
-- N4c-1e2: each money notice written here rebuilds word for word from the app's words (helpers.sql).
select tests.words_guard();

-- Credit purchases are off by default (as in pay-c1-credit-refunds).
update public.app_rules set credit_purchase_enabled = true;

-- 1. Ticked cash, window 2: €0.45 + €0.05 kept, €5.95 handed back in cash.
do $$
declare
  v_owner uuid := tests.create_user('cp3-cash-owner@futty.test');
  v_stranger uuid := tests.create_user('cp3-cash-stranger@futty.test');
  v_venue uuid := tests.create_venue(p_owner => v_owner, p_pitches => 1);
  v_booking public.venue_bookings;
  v_cash public.booking_payment_shares;
  v_quote jsonb;
  v_done jsonb;
  v_list jsonb;
  v_books record;
  v_hand_back uuid;
begin
  update public.profiles set role = 'venue_owner' where id = v_owner;
  perform tests.set_price(v_venue, '5-a-side', 6000);
  v_booking := tests.booking_with_players(tests.create_user('cp3-cash-booker@futty.test'), v_venue,
                                          'each_pays_own_spot', 1, tests.cyprus_today() + 3,
                                          p_label => 'cp3-cash', p_policy => 'new');
  perform tests.pay_ago((tests.player(v_booking.id, 0)).id, 'pi_cp3_cash_0', interval '2 hours');
  v_cash := tests.pay_ago((tests.player(v_booking.id, 1)).id, 'pi_cp3_cash_1', interval '2 hours', 'cash');
  assert (v_cash.amount_cents, v_cash.cash_cents) = (45, 600), 'the 45 fee by card, 600 in cash';
  perform tests.act_as(v_owner);
  perform public.mark_cash_received(v_cash.id);
  perform tests.act_as_postgres();

  v_quote := tests.plan(v_booking.id, 'my_spot', v_cash.profile_id);
  assert (v_quote -> 'lines' -> 0) @> jsonb_build_object(
    'window', 'middle', 'action', 'keep_and_refund', 'value_cents', 45, 'kept_cents', 45, 'refund_cents', 0,
    'credit_cents', 0, 'cash_cents', 600, 'cash_kept_cents', 5, 'cash_back_cents', 595, 'cash_credit_cents', 0),
    format('45 + 5 kept, 595 handed back; got %s', v_quote);
  v_done := tests.cancel(v_booking.id, 'my_spot', v_cash.profile_id);
  assert not exists (select 1 from public.venue_credits where profile_id = v_cash.profile_id), 'no credit';
  assert (select amount_cents from public.venue_payables where share_id = v_cash.id and reason = 'cancel_fee_from_cash') = 5,
    'the venue owes Futty the 5 it kept from the cash';
  select * into v_books from tests.share_books(v_cash.id);
  assert (v_books.venue, v_books.futty + v_books.stripe, v_books.refunded) = (0, 50, 0),
    format('the venue nothing, Futty 50 (Stripe''s fee out of it); got %s', row_to_json(v_books));
  assert (select balanced from public.money_balance(v_booking.id)), 'the books balance';

  -- Staff see it until they tick it as handed back.
  perform tests.act_as(v_owner);
  v_list := public.venue_cash_to_hand_back(v_venue);
  perform tests.act_as_postgres();
  assert jsonb_array_length(v_list) = 1 and (v_list -> 0) @> jsonb_build_object(
    'booking_id', v_booking.id, 'profile_id', v_cash.profile_id, 'amount_cents', 595, 'reason', 'cancelled'),
    format('one hand-back of 595, got %s', v_list);
  assert (v_list -> 0 ->> 'player_name') is not null, 'with the player''s name';
  v_hand_back := (v_list -> 0 ->> 'id')::uuid;
  assert tests.error_as(v_stranger, format('select public.venue_cash_to_hand_back(%L)', v_venue)) = 'not_venue_staff',
    'only staff see it';
  assert tests.error_as(v_stranger, format('select public.mark_cash_handed_back(%L)', v_hand_back)) = 'not_venue_staff',
    'only staff tick it';
  perform tests.act_as(v_owner);
  perform public.mark_cash_handed_back(v_hand_back);
  assert jsonb_array_length(public.venue_cash_to_hand_back(v_venue)) = 0, 'gone once ticked';
  assert tests.error_of(format('select public.mark_cash_handed_back(%L)', v_hand_back)) = 'already_handed_back', 'once';
  perform tests.act_as_postgres();
end $$;

-- 2. Cash not ticked: window 2 keeps the 45, nothing back, nothing owed; the free hour gives the 45 back.
do $$
declare
  v_booking public.venue_bookings;
  v_free public.booking_payment_shares;
  v_kept public.booking_payment_shares;
  v_quote jsonb;
  v_venue uuid := tests.create_venue(p_pitches => 1);
begin
  perform tests.set_price(v_venue, '5-a-side', 6000);
  v_booking := tests.booking_with_players(tests.create_user('cp3-unticked-booker@futty.test'), v_venue,
                                          'each_pays_own_spot', 2, tests.cyprus_today() + 3,
                                          p_label => 'cp3-unticked', p_policy => 'new');
  perform tests.pay_ago((tests.player(v_booking.id, 0)).id, 'pi_cp3_unt_0', interval '2 hours');
  v_free := tests.pay_ago((tests.player(v_booking.id, 1)).id, 'pi_cp3_unt_1', interval '5 minutes', 'cash');
  v_kept := tests.pay_ago((tests.player(v_booking.id, 2)).id, 'pi_cp3_unt_2', interval '2 hours', 'cash');

  v_quote := tests.plan(v_booking.id, 'my_spot', v_kept.profile_id);
  assert (v_quote -> 'lines' -> 0) @> jsonb_build_object(
    'window', 'middle', 'action', 'keep', 'value_cents', 45, 'kept_cents', 45, 'refund_cents', 0, 'credit_cents', 0,
    'cash_cents', 0, 'cash_back_cents', 0), format('the 45 kept, nothing back; got %s', v_quote);
  perform tests.cancel(v_booking.id, 'my_spot', v_kept.profile_id);
  assert not exists (select 1 from public.venue_payables where share_id = v_kept.id), 'nothing owed by the venue';
  assert not exists (select 1 from public.venue_cash_hand_backs where share_id = v_kept.id), 'nothing to hand back';

  v_quote := tests.plan(v_booking.id, 'my_spot', v_free.profile_id);
  assert (v_quote -> 'lines' -> 0) @> jsonb_build_object(
    'window', 'free', 'action', 'release', 'value_cents', 45, 'refund_cents', 45),
    format('the free hour: the 45 back to the card; got %s', v_quote);
end $$;

-- 3. Credit from a purchase disputed after it paid for a share: it comes back frozen.
do $$
declare
  v_owner uuid := tests.create_user('cp3-frozen-owner@futty.test');
  v_player uuid := tests.create_user('cp3-frozen-player@futty.test');
  v_venue uuid := tests.create_venue(p_owner => v_owner, p_pitches => 1);
  v_purchase uuid;
  v_credit public.venue_credits;
  v_booking public.venue_bookings;
  v_share public.booking_payment_shares;
  v_quote jsonb;
begin
  perform tests.connect_venue(v_venue);
  perform tests.set_price(v_venue, '5-a-side', 6000);
  v_purchase := (public.start_credit_purchase(v_player, v_venue, 1000, false) ->> 'purchase_id')::uuid;
  perform public.attach_credit_purchase_intent(v_purchase, v_player, 'pi_cp3_frozen_buy');
  perform public.credit_purchase_paid('pi_cp3_frozen_buy', 1000, 50, v_purchase);
  v_booking := tests.booking_with_players(tests.create_user('cp3-frozen-booker@futty.test'), v_venue,
                                          'each_pays_own_spot', 0, tests.cyprus_today() + 3,
                                          p_label => 'cp3-frozen', p_policy => 'new');
  perform tests.pay_ago((tests.player(v_booking.id, 0)).id, 'pi_cp3_frozen_0', interval '2 hours');
  v_share := tests.join_booking(v_booking.id, v_player);
  perform tests.act_as_service_role();
  perform public.plan_share_payment(v_share.id, v_player, 'card', false, true);
  perform public.attach_share_setup(v_share.id, v_player, 'card', 'seti_cp3_frozen', null, true);
  perform public.share_card_saved(v_share.id, 'seti_cp3_frozen', 'pm_cp3_frozen', now() - interval '2 hours');
  perform public.credit_purchase_dispute_opened('pi_cp3_frozen_buy', 'dp_cp3_frozen', 1000);
  perform tests.act_as_postgres();

  v_quote := tests.plan(v_booking.id, 'my_spot', v_player);
  assert (v_quote -> 'lines' -> 0) @> '{"action": "keep_and_refund", "kept_cents": 50, "credit_cents": 595}',
    format('595 back to the credit; got %s', v_quote);
  perform tests.cancel(v_booking.id, 'my_spot', v_player);
  select c.* into v_credit from public.venue_credits c join public.credit_purchases p on p.credit_id = c.id
  where p.id = v_purchase;
  -- €10.00 bought, €6.45 spent on the share: €3.55 + €5.95 back = €9.50.
  assert v_credit.remaining_cents = 950 and v_credit.frozen_at is not null,
    format('595 back, still frozen; got %s', row_to_json(v_credit));
  assert public.venue_credit_available_cents(v_player, v_venue) = 0, 'not spendable while frozen';
end $$;

-- 4. 5 v 5 -> 6 v 6: €1.00 back to each card.
do $$
declare
  v_owner uuid := tests.create_user('cp3-switch-owner@futty.test');
  v_booker uuid := tests.create_user('cp3-switch-booker@futty.test');
  v_credit_player uuid := tests.create_user('cp3-switch-credit@futty.test');
  v_venue uuid := tests.create_venue(p_owner => v_owner, p_pitches => 1);
  v_booking public.venue_bookings;
  v_share public.booking_payment_shares;
  v_credit_share public.booking_payment_shares;
  v_cash public.booking_payment_shares;
  v_held public.booking_payment_shares;
  v_credit uuid;
  v_due integer;
  v_result jsonb;
  v_quote jsonb;
  i integer;
  v_ids uuid[];
begin
  update public.profiles set role = 'venue_owner' where id = v_owner;
  perform tests.set_price(v_venue, '5-a-side', 6000);
  update public.venues set allows_6v6_on_5s = true where id = v_venue;
  v_credit := tests.give_credit(v_credit_player, v_venue, 645, interval '30 days');
  v_booking := tests.booking_with_players(v_booker, v_venue, 'each_pays_own_spot', 7, tests.cyprus_today() + 3,
                                          p_label => 'cp3-switch', p_policy => 'new');
  -- The booker first, then the players (before anyone else joins: shares made
  -- in one transaction share created_at).
  v_ids := array(select (tests.player(v_booking.id, n)).id from generate_series(0, 7) n);
  for i in 0 .. 6 loop
    perform tests.pay_ago(v_ids[i + 1], 'pi_cp3_sw_' || i, interval '2 hours');
  end loop;
  -- A ticked cash player, a held share, a share paid with credit.
  v_cash := tests.pay_ago(v_ids[8], 'pi_cp3_sw_cash', interval '2 hours', 'cash');
  perform tests.act_as(v_owner);
  perform public.mark_cash_received(v_cash.id);
  perform tests.act_as_postgres();
  v_held := tests.join_booking(v_booking.id, tests.create_user('cp3-switch-held@futty.test'));
  v_held := tests.pay_ago(v_held.id, 'pi_cp3_sw_held', interval '10 minutes');
  v_credit_share := tests.join_booking(v_booking.id, v_credit_player);
  perform tests.act_as_service_role();
  perform public.plan_share_payment(v_credit_share.id, v_credit_player, 'card', false, true);
  perform public.attach_share_setup(v_credit_share.id, v_credit_player, 'card', 'seti_cp3_sw', null, true);
  perform public.share_card_saved(v_credit_share.id, 'seti_cp3_sw', 'pm_cp3_sw', now() - interval '2 hours');
  perform tests.act_as_postgres();

  assert public.booking_switch_info(v_booking.id, v_booker) ->> 'money' = 'refund',
    'the switch screen is told: money back, not credit';
  v_result := tests.switch(v_booking.id, 6);
  assert (v_result ->> 'capacity')::integer = 12, format('now 12 spots, got %s', v_result);
  assert not exists (select 1 from public.venue_credits where source = 'format_switch' and source_booking_id = v_booking.id),
    'no switch credit';
  for i in 1 .. 6 loop
    select * into v_share from public.booking_payment_shares where id = v_ids[i + 1];
    assert (v_share.switch_refund_cents, v_share.switch_refunded_at) is not distinct from (100, null::timestamptz),
      format('player %s: 100 to refund to the card, got credit %s issued %s refund %s pitch %s', i, v_share.switch_credit_cents,
             v_share.switch_credit_issued_at, v_share.switch_refund_cents, v_share.pitch_cents);
  end loop;
  select count(*) into v_due from public.switch_refunds_due() where booking_id = v_booking.id and amount_cents = 100;
  assert v_due = 7, format('seven card refunds of 100 due (the booker and six players), got %s', v_due);
  assert (select remaining_cents from public.venue_credits where id = v_credit) = 100,
    'the credit-paid share gets its 100 back on its credit';
  assert (tests.share_of(v_booking.id, v_credit_player)).switch_refund_cents = 0, 'nothing to the card for it';
  assert (select amount_cents from public.venue_cash_hand_backs where share_id = v_cash.id and reason = 'format_switch') = 100,
    'the ticked cash player gets 100 back in cash';
  assert (tests.share_of(v_booking.id, v_held.profile_id)).switch_refund_cents = 0, 'a held share waits until taken';
  assert (select count(*) from public.notifications where type = 'booking_switched'
          and data ->> 'bookingId' = v_booking.id::text and body like '%€1.00 back to your card%') = 8,
    'the card players (the held one too, when taken) are told it goes back to their card';
  assert (select body from public.notifications where type = 'booking_switched' and profile_id = v_cash.profile_id)
         like '%hands back €1.00 in cash.', 'the cash player: handed back in cash';
  assert (select body from public.notifications where type = 'booking_switched' and profile_id = v_credit_player)
         like '%You get €1.00 back to your credit at %', 'the credit player: back to the credit';

  select * into v_share from public.booking_payment_shares where id = v_ids[2];
  perform tests.act_as_service_role();
  assert public.switch_refund_done(v_share.id, 're_cp3_sw_1', 100), 'recorded';
  assert not public.switch_refund_done(v_share.id, 're_cp3_sw_1', 100), 'once';
  perform tests.act_as_postgres();
  assert (select (amount_cents, reason) from public.money_ledger where share_id = v_share.id and kind = 'refund')
         = (100, 'format_switch_refund'::text), 'the refund in the ledger with its reason';
  assert (tests.share_of(v_booking.id, v_share.profile_id)).switch_refunded_at is not null, 'done';

  -- The held share, once taken.
  perform public.share_captured(v_held.id, 645, tests.stripe_fee(645));
  assert (tests.share_of(v_booking.id, v_held.profile_id)).switch_refund_cents = 100, 'its 100 is due once taken';

  -- Cancelling in window 2 afterwards: 645 - 100 = 545, 50 kept, 495 to the card.
  v_quote := tests.plan(v_booking.id, 'my_spot', v_share.profile_id);
  assert (v_quote -> 'lines' -> 0) @> jsonb_build_object(
    'window', 'middle', 'action', 'keep_and_refund', 'value_cents', 545, 'kept_cents', 50, 'refund_cents', 495),
    format('works from what is left; got %s', v_quote);
  assert (select balanced from public.money_balance(v_booking.id)), 'the books balance';
end $$;

rollback;
