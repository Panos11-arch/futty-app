-- P1a: the venue cancellation policy when the booker cancels the whole team
-- or the venue cancels (docs/specs/13-payments-bookings.md, "Venue
-- cancellation policy (decided by Panos, 7 December)"), €60 5 v 5, €6.45 a
-- share:
--   1. the booker cancels the whole team, 9 other payments taken: €4.50
--      (9 × €0.50); every other player gets their whole share back to the
--      card at once, with no card-or-credit choice;
--   2. a booker who paid for everyone (€64.50), window 2: €5.00 kept, €59.50
--      back to the card;
--   3. the venue cancels: every share back to the card at once,
--      choose_cancellation_refund refuses (no_refund_choice), the venue owes
--      Stripe's fee as before;
--   4. a booking made before the policy keeps €1 kept and credit, the
--      48-hour choice, and cancellation_issue_credit is never used on a new one.
begin;
-- N4c-1e: each money notice written here rebuilds word for word from the app's words (helpers.sql).
select tests.words_guard();

-- 1. The whole team, 9 other payments taken: €4.50.
do $$
declare
  v_booker uuid := tests.create_user('cp2-team-booker@futty.test');
  v_venue uuid := tests.create_venue(p_pitches => 1);
  v_booking public.venue_bookings;
  v_quote jsonb;
  v_done jsonb;
  v_line public.booking_cancellation_lines;
  v_refunds integer;
  i integer;
begin
  perform tests.set_price(v_venue, '5-a-side', 6000);
  v_booking := tests.booking_with_players(v_booker, v_venue, 'each_pays_own_spot', 9, tests.cyprus_today() + 3,
                                          p_label => 'cp2-team', p_policy => 'new');
  for i in 0 .. 9 loop
    perform tests.pay_ago((tests.player(v_booking.id, i)).id, 'pi_cp2_team_' || i, interval '2 hours');
  end loop;

  v_quote := tests.plan(v_booking.id, 'whole_team', v_booker);
  assert v_quote -> 'booker_fee' @> '{"players": 9, "amount_cents": 450}', format('9 × 50 = 450, got %s', v_quote -> 'booker_fee');
  assert tests.quote_line(v_quote, (tests.player(v_booking.id, 0)).id) @> jsonb_build_object(
    'window', 'middle', 'action', 'keep_and_refund', 'kept_cents', 50, 'refund_cents', 595),
    'the booker''s own share follows window 2';
  for i in 1 .. 9 loop
    assert tests.quote_line(v_quote, (tests.player(v_booking.id, i)).id) @> jsonb_build_object(
      'window', 'other', 'action', 'refund', 'value_cents', 645, 'refund_cents', 645, 'kept_cents', 0, 'credit_cents', 0),
      format('player %s: everything back to the card', i);
  end loop;

  v_done := tests.cancel(v_booking.id, 'whole_team', v_booker);
  select count(*) into v_refunds from public.cancellation_work((v_done ->> 'cancellation_id')::uuid)
  where kind = 'refund_part' and amount_cents = 645;
  assert v_refunds = 9, format('nine refunds of 645 at once, got %s', v_refunds);
  assert (select amount_cents from public.booking_cancellation_fees where cancellation_id = (v_done ->> 'cancellation_id')::uuid) = 450,
    'the booker is charged 450';
  v_line := tests.line(v_done, (tests.player(v_booking.id, 1)).id);
  assert v_line.choose_by is null and v_line.next_attempt_at <= now(), 'nothing waits for a choice';
  assert (select body from public.notifications where profile_id = v_line.profile_id and type = 'booking_cancelled')
         like '%You get €6.45 back to your card.%', 'they are told it goes back to their card';
  assert not exists (select 1 from public.notifications where profile_id = v_line.profile_id and type = 'booking_cancelled'
                     and body like '%credit%'), 'no word of credit';

  perform tests.act_as_service_role();
  assert tests.error_of(format($q$ select public.choose_cancellation_refund(%L, %L, 'credit') $q$, v_line.id, v_line.profile_id))
         = 'no_refund_choice', 'no card-or-credit choice';
  perform public.cancellation_line_card_refunded(v_line.id, 're_cp2_team_1', 645);
  perform tests.act_as_postgres();
  assert (tests.share_of(v_booking.id, v_line.profile_id)).status = 'refunded', 'refunded';
  assert not exists (select 1 from public.venue_credits where source_booking_id = v_booking.id), 'no credit for anyone';
end $$;

-- 2. A booker who paid for everyone (€64.50), window 2: €5.00 kept, €59.50 to the card.
do $$
declare
  v_booker uuid := tests.create_user('cp2-payall-booker@futty.test');
  v_venue uuid := tests.create_venue(p_pitches => 1);
  v_booking public.venue_bookings;
  v_share public.booking_payment_shares;
  v_quote jsonb;
  v_done jsonb;
begin
  perform tests.set_price(v_venue, '5-a-side', 6000);
  v_booking := tests.booking_with_players(v_booker, v_venue, 'pay_all', 0, tests.cyprus_today() + 3,
                                          p_label => 'cp2-payall', p_policy => 'new');
  v_share := tests.pay_ago((tests.player(v_booking.id, 0)).id, 'pi_cp2_payall', interval '2 hours');
  assert v_share.amount_cents = 6450, format('6450 paid, got %s', v_share.amount_cents);
  v_quote := tests.plan(v_booking.id, 'whole_team', v_booker);
  assert tests.quote_line(v_quote, v_share.id) @> jsonb_build_object(
    'window', 'middle', 'action', 'keep_and_refund', 'value_cents', 6450, 'kept_cents', 500, 'refund_cents', 5950,
    'credit_cents', 0), format('500 kept, 5950 to the card; got %s', v_quote);
  assert v_quote -> 'booker_fee' = 'null'::jsonb, 'no extra charge';
  v_done := tests.cancel(v_booking.id, 'whole_team', v_booker);
  perform tests.act_as_service_role();
  perform public.cancellation_line_card_refunded((tests.line(v_done, v_share.id)).id, 're_cp2_payall', 5950);
  perform tests.act_as_postgres();
  assert (select (venue, refunded, futty + stripe) from tests.share_books(v_share.id)) = (0, 5950, 500),
    'the venue gets nothing, Futty keeps 500 with Stripe''s fee out of it';
  assert (select balanced from public.money_balance(v_booking.id)), 'the books balance';
end $$;

-- 3. The venue cancels: everything back to the card at once.
do $$
declare
  v_owner uuid := tests.create_user('cp2-venue-owner@futty.test');
  v_booker uuid := tests.create_user('cp2-venue-booker@futty.test');
  v_venue uuid := tests.create_venue(p_owner => v_owner, p_pitches => 1);
  v_booking public.venue_bookings;
  v_paid public.booking_payment_shares;
  v_held public.booking_payment_shares;
  v_quote jsonb;
  v_done jsonb;
  v_line public.booking_cancellation_lines;
begin
  perform tests.set_price(v_venue, '5-a-side', 6000);
  v_booking := tests.booking_with_players(v_booker, v_venue, 'each_pays_own_spot', 2, tests.cyprus_today() + 3,
                                          p_label => 'cp2-venue', p_policy => 'new');
  perform tests.pay_ago((tests.player(v_booking.id, 0)).id, 'pi_cp2_venue_0', interval '2 hours');
  v_paid := tests.pay_ago((tests.player(v_booking.id, 1)).id, 'pi_cp2_venue_1', interval '2 hours');
  v_held := tests.pay_ago((tests.player(v_booking.id, 2)).id, 'pi_cp2_venue_2', interval '10 minutes');
  -- Inside the cutoff the venue still gives everything back.
  perform tests.set_kickoff(v_booking.id, now() + interval '3 hours');

  perform tests.act_as(v_owner);
  v_quote := public.cancellation_quote(v_booking.id, 'venue');
  perform tests.act_as_postgres();
  assert tests.quote_line(v_quote, v_paid.id) @> jsonb_build_object(
    'window', 'venue', 'action', 'refund', 'value_cents', 645, 'refund_cents', 645), format('taken: refunded, got %s', v_quote);
  assert tests.quote_line(v_quote, v_held.id) @> '{"window": "venue", "action": "release"}', 'held: released';
  assert (v_quote ->> 'venue_stripe_fee_cents')::integer = 70, 'Stripe''s fees on the two taken: 70';

  perform tests.act_as_service_role();
  v_done := public.cancel_booking_internal(v_booking.id, 'venue', v_owner, v_quote ->> 'quote');
  perform tests.act_as_postgres();
  v_line := tests.line(v_done, v_paid.id);
  assert (v_line.work, v_line.choose_by) is not distinct from ('pending'::text, null::timestamptz) and v_line.next_attempt_at <= now(),
    'refunded at once, nothing waits 48 hours';
  perform tests.act_as_service_role();
  assert tests.error_of(format($q$ select public.choose_cancellation_refund(%L, %L, 'card') $q$, v_line.id, v_line.profile_id))
         = 'no_refund_choice', 'no choice, card or credit';
  perform public.cancellation_line_card_refunded(v_line.id, 're_cp2_venue_1', 645);
  perform tests.act_as_postgres();
  assert (tests.share_of(v_booking.id, v_paid.profile_id)).status = 'refunded', 'refunded';
  assert (select amount_cents from public.venue_payables where share_id = v_paid.id and reason = 'venue_cancelled_stripe_fee') = 35,
    'the venue owes Stripe''s 35';
  assert (select balanced from public.money_balance(v_booking.id)), 'the books balance';
end $$;

-- 4. A booking from before the policy keeps €1, credit and the 48-hour choice.
do $$
declare
  v_owner uuid := tests.create_user('cp2-old-owner@futty.test');
  v_booker uuid := tests.create_user('cp2-old-booker@futty.test');
  v_venue uuid := tests.create_venue(p_owner => v_owner, p_pitches => 1);
  v_booking public.venue_bookings;
  v_share public.booking_payment_shares;
  v_other public.booking_payment_shares;
  v_new public.venue_bookings;
  v_quote jsonb;
  v_done jsonb;
  v_line public.booking_cancellation_lines;
begin
  perform tests.set_price(v_venue, '5-a-side', 6000);
  v_booking := tests.booking_with_players(v_booker, v_venue, 'each_pays_own_spot', 2, tests.cyprus_today() + 3,
                                          p_label => 'cp2-old');
  assert (v_booking.refund_cutoff_hours, v_booking.cancel_fee_cents, v_booking.no_credit_refunds) = (6, 100, false),
    'the old rules';
  perform tests.pay_ago((tests.player(v_booking.id, 0)).id, 'pi_cp2_old_0', interval '2 hours');
  v_share := tests.pay_ago((tests.player(v_booking.id, 1)).id, 'pi_cp2_old_1', interval '2 hours');
  v_other := tests.pay_ago((tests.player(v_booking.id, 2)).id, 'pi_cp2_old_2', interval '2 hours');
  v_quote := tests.plan(v_booking.id, 'my_spot', v_share.profile_id);
  assert (v_quote -> 'lines' -> 0) @> jsonb_build_object(
    'window', 'middle', 'action', 'keep_and_credit', 'kept_cents', 100, 'credit_cents', 545),
    format('100 kept, 545 credit, as before; got %s', v_quote);
  perform tests.cancel(v_booking.id, 'my_spot', v_share.profile_id);
  assert (select amount_cents from public.venue_credits where profile_id = v_share.profile_id) = 545, '545 credit';
  -- 7 hours before kickoff is still before its 6-hour cutoff.
  perform tests.set_kickoff(v_booking.id, now() + interval '7 hours');
  perform tests.act_as(v_owner);
  v_quote := public.cancellation_quote(v_booking.id, 'venue');
  perform tests.act_as_postgres();
  assert tests.quote_line(v_quote, v_other.id) @> '{"action": "refund_choice"}', 'the 48-hour choice, as before';
  perform tests.act_as_service_role();
  v_done := public.cancel_booking_internal(v_booking.id, 'venue', v_owner, v_quote ->> 'quote');
  v_line := tests.line(v_done, v_other.id);
  assert v_line.choose_by = now() + interval '48 hours', 'choose within 48 hours';
  assert public.choose_cancellation_refund(v_line.id, v_other.profile_id, 'credit') ->> 'result' = 'credited', 'credit chosen';
  perform tests.act_as_postgres();

  -- A new booking's line is never turned into credit.
  v_new := tests.booking_with_players(v_booker, v_venue, 'each_pays_own_spot', 1, tests.cyprus_today() + 4,
                                      p_label => 'cp2-old-new', p_policy => 'new');
  perform tests.pay_ago((tests.player(v_new.id, 0)).id, 'pi_cp2_oldnew_0', interval '2 hours');
  v_share := tests.pay_ago((tests.player(v_new.id, 1)).id, 'pi_cp2_oldnew_1', interval '2 hours');
  v_done := tests.cancel(v_new.id, 'my_spot', v_share.profile_id);
  v_line := tests.line(v_done, v_share.id);
  assert tests.error_of(format($q$ select public.cancellation_issue_credit(l, 'my_spot')
                                   from public.booking_cancellation_lines l where l.id = %L $q$, v_line.id))
         = 'new_policy_no_credit', 'cancellation_issue_credit refuses a new-policy booking';
end $$;

rollback;
