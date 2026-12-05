-- R7b: a credit purchase paid, failed or expired (docs/specs/13-payments-
-- bookings.md, "Adding credit"), the ledger, the venue's payout and what the
-- player and the venue see.
--   * credit_purchase_paid (from the verified webhook) issues the credit
--     once, expiring 12 months after it's bought, and records the money in:
--     a capture whose split charges Stripe's real fee to the venue (€50 with
--     a €1.00 fee: the venue gets €49.00), and the credit issued.
--   * A failed or cancelled intent, and a purchase not paid within 30
--     minutes, issue nothing.
--   * The purchase is its own payout (Panos, 5 December: a payout belongs to
--     a booking or a purchase), once, in the next run.
--   * Bought credit pays a share and its fee as in R7a.
--   * A refund or a dispute only alerts the founders.
begin;

update public.app_rules set credit_purchase_enabled = true;

create function tests.r7b_venue(p_name text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v uuid := tests.create_venue(p_pitches => 1);
begin
  if p_name is not null then
    update public.venues set name = p_name where id = v;
  end if;
  perform tests.connect_venue(v);
  return v;
end;
$$;

-- Starts a purchase and attaches its intent, as create-credit-purchase does.
create function tests.r7b_bought(p_profile uuid, p_venue uuid, p_amount integer, p_intent text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  v_id := (public.start_credit_purchase(p_profile, p_venue, p_amount, false) ->> 'purchase_id')::uuid;
  perform public.attach_credit_purchase_intent(v_id, p_profile, p_intent);
  return v_id;
end;
$$;

-- 1. €50 paid with Stripe's €1.00 fee: €50.00 credit at that venue for 12
-- months, the ledger balances, and the venue's payout is €49.00, once.
do $$
declare
  v_player uuid := tests.create_user('r7b-paid@futty.test');
  v_venue uuid := tests.r7b_venue('Paid Arena');
  v_id uuid := tests.r7b_bought(v_player, v_venue, 5000, 'pi_r7b_paid');
  v_result jsonb;
  v_purchase public.credit_purchases;
  v_credit public.venue_credits;
  v_balance record;
  v_report jsonb;
  v_payout public.venue_payouts;
begin
  v_result := public.credit_purchase_paid('pi_r7b_paid', 5000, 100, v_id);
  assert v_result ->> 'result' = 'paid', format('paid, got %s', v_result);
  select * into v_purchase from public.credit_purchases where id = v_id;
  select * into v_credit from public.venue_credits where id = v_purchase.credit_id;
  assert v_purchase.status = 'paid' and v_purchase.stripe_fee_cents = 100 and v_purchase.paid_at is not null,
    format('the purchase, got %s', row_to_json(v_purchase));
  assert (v_credit.profile_id, v_credit.venue_id, v_credit.amount_cents, v_credit.remaining_cents, v_credit.source,
          v_credit.source_booking_id, v_credit.credit_purchase_id)
         is not distinct from (v_player, v_venue, 5000, 5000, 'purchased'::text, null::uuid, v_id),
    format('€50.00 credit at that venue, got %s', row_to_json(v_credit));
  assert v_credit.expires_at = v_credit.issued_at + interval '12 months', '12 months after it''s bought';

  -- The money in: €50.00 taken, €49.00 the venue's, €1.00 Stripe's; €50.00 of credit.
  assert (select (amount_cents, venue_cents, futty_cents, stripe_fee_cents, reason, booking_id)
          from public.money_ledger where credit_purchase_id = v_id and kind = 'capture')
         is not distinct from (5000, 4900, 0, 100, 'credit_purchase'::text, null::uuid), 'the capture: Stripe''s fee is the venue''s';
  assert (select (amount_cents, credit_cents, reason) from public.money_ledger
          where credit_purchase_id = v_id and kind = 'credit_issued') = (5000, 5000, 'purchased'::text), 'the credit issued';
  select * into v_balance from public.credit_purchase_balance(v_id);
  assert v_balance.balanced and v_balance.taken_cents = 5000 and v_balance.venue_cents = 4900
         and v_balance.stripe_fee_cents = 100 and v_balance.credit_cents = 5000,
    format('the purchase''s books, got %s', row_to_json(v_balance));

  -- The same event again changes nothing.
  assert public.credit_purchase_paid('pi_r7b_paid', 5000, 100, v_id) ->> 'result' = 'duplicate', 'twice: duplicate';
  assert (select count(*) from public.venue_credits where credit_purchase_id = v_id) = 1, 'one credit';
  assert (select count(*) from public.money_ledger where credit_purchase_id = v_id) = 2, 'two ledger rows';

  v_report := public.reconcile_money();
  assert (v_report ->> 'credit_purchases_checked')::integer >= 1 and (v_report ->> 'unbalanced')::integer = 0,
    format('reconcile_money: balanced, got %s', v_report);
  assert not exists (select 1 from public.admin_alerts a where a.details ->> 'credit_purchase_id' = v_id::text),
    'no alert';

  -- Its own payout, once, in the next run: €49.00.
  assert tests.run_payouts() = 1, 'one transfer';
  assert tests.payout_amounts(v_venue) = array[4900], format('€49.00, got %s', tests.payout_amounts(v_venue));
  select * into v_payout from public.venue_payouts where venue_id = v_venue;
  assert v_payout.credit_purchase_id = v_id and v_payout.booking_id is null, 'the purchase''s payout';
  assert (select (credit_purchase_id, booking_id, venue_cents) from public.venue_payout_items where payout_id = v_payout.id)
         is not distinct from (v_id, null::uuid, 4900), 'its item';
  assert (select (amount_cents, credit_purchase_id, booking_id) from public.money_ledger where kind = 'payout'
          and ref = 'payout-' || v_payout.id) is not distinct from (4900, v_id, null::uuid), 'the payout in the ledger';
  assert tests.run_payouts() = 0, 'never twice';
  perform public.reconcile_money();
  assert not exists (select 1 from public.admin_alerts a where a.kind in ('payout_missing', 'books_unbalanced')
                     and a.details ->> 'credit_purchase_id' = v_id::text), 'nothing missing';
end $$;

-- 2. Payouts: the purchase and a booking at the same venue are separate
-- payouts in the same run; a purchase paid before the run is never missed.
do $$
declare
  v_player uuid := tests.create_user('r7b-two@futty.test');
  v_venue uuid := tests.r7b_venue();
  v_booking public.venue_bookings;
  i integer;
begin
  perform tests.set_price(v_venue, '5-a-side', 4000);
  perform public.credit_purchase_paid('pi_r7b_two', 2000, 55, tests.r7b_bought(v_player, v_venue, 2000, 'pi_r7b_two'));
  v_booking := tests.booking_with_players(tests.create_user('r7b-two-booker@futty.test'), v_venue,
                                          'pay_all', 0, tests.cyprus_today() + 3, p_label => 'r7b-two');
  perform tests.pay_ago((tests.player(v_booking.id, 0)).id, 'pi_r7b_two_b', interval '2 hours');
  perform tests.end_match(v_booking.id);
  assert tests.run_payouts() = 2, 'two transfers';
  assert (select amount_cents from public.venue_payouts where credit_purchase_id is not null and venue_id = v_venue) = 1945,
    'the purchase: €20.00 less its €0.55 fee';
  assert (select amount_cents from public.venue_payouts where booking_id = v_booking.id) = tests.venue_earned(v_booking.id)
         and tests.transferred(v_booking.id) = tests.venue_earned(v_booking.id), 'the booking: its own payout, all of it';
  assert cardinality(tests.payout_amounts(v_venue)) = 2, format('two payouts, got %s', tests.payout_amounts(v_venue));
end $$;

-- 3. A purchase paid after a payout was reversed in full goes out again.
do $$
declare
  v_player uuid := tests.create_user('r7b-reversed@futty.test');
  v_venue uuid := tests.r7b_venue();
  v_id uuid := tests.r7b_bought(v_player, v_venue, 1000, 'pi_r7b_rev');
  v_payout public.venue_payouts;
  v_result jsonb;
begin
  perform public.credit_purchase_paid('pi_r7b_rev', 1000, 40, v_id);
  assert tests.run_payouts() = 1, 'sent';
  select * into v_payout from public.venue_payouts where venue_id = v_venue;
  v_result := public.payout_reversed(v_payout.stripe_transfer_id, 'trr_r7b', 960, 960);
  assert v_result ->> 'result' = 'reversed', format('reversed, got %s', v_result);
  assert (select (credit_purchase_id, booking_id) from public.money_ledger where kind = 'payout_reversed'
          and stripe_id = 'trr_r7b') is not distinct from (v_id, null::uuid), 'the reversal belongs to the purchase';
  assert (select details ->> 'credit_purchase_id' from public.admin_alerts where kind = 'payout_reversed'
          and details ->> 'payout_id' = v_payout.id::text) = v_id::text, 'the founders are told which purchase';
  assert tests.run_payouts() = 1, 'sent again';
  assert tests.payout_amounts(v_venue) = array[960], 'once sent, €9.60';
end $$;

-- 4. A failed or cancelled payment, and a purchase not paid within 30
-- minutes, issue nothing.
do $$
declare
  v_player uuid := tests.create_user('r7b-failed@futty.test');
  v_venue uuid := tests.r7b_venue();
  v_failed uuid := tests.r7b_bought(v_player, v_venue, 2000, 'pi_r7b_failed');
  v_young uuid := tests.r7b_bought(v_player, v_venue, 2000, 'pi_r7b_young');
  v_old uuid := tests.r7b_bought(v_player, v_venue, 2000, 'pi_r7b_old');
  v_no_intent uuid := (public.start_credit_purchase(v_player, v_venue, 1000, false) ->> 'purchase_id')::uuid;
  v_due record;
begin
  assert public.credit_purchase_failed('pi_r7b_failed') ->> 'result' = 'failed', 'failed';
  assert public.credit_purchase_failed('pi_r7b_failed') ->> 'result' = 'ignored', 'twice: nothing more';
  assert public.credit_purchase_failed('pi_unknown') ->> 'result' = 'unknown', 'not a purchase';
  assert (select (status, failed_at is not null, credit_id) from public.credit_purchases where id = v_failed)
         is not distinct from ('failed'::text, true, null::uuid), 'failed, no credit';

  update public.credit_purchases set created_at = now() - interval '31 minutes' where id in (v_old, v_no_intent);
  update public.credit_purchases set created_at = now() - interval '29 minutes' where id = v_young;
  assert (select array_agg(d.purchase_id order by d.intent_id nulls first) from public.credit_purchases_to_expire() d
          where d.purchase_id in (v_old, v_young, v_no_intent, v_failed)) = array[v_no_intent, v_old],
    'only the started ones older than 30 minutes';
  for v_due in select * from public.credit_purchases_to_expire() d where d.purchase_id in (v_old, v_no_intent) loop
    assert public.credit_purchase_expired(v_due.purchase_id), 'expired';
  end loop;
  assert not public.credit_purchase_expired(v_old), 'once';
  assert (select status from public.credit_purchases where id = v_old) = 'expired', 'expired';
  assert not exists (select 1 from public.venue_credits where profile_id = v_player), 'no credit at all';
  assert not exists (select 1 from public.money_ledger l join public.credit_purchases p on p.id = l.credit_purchase_id
                     where p.profile_id = v_player), 'nothing in the ledger';

  -- Money taken after all (the payment went through as it expired): the
  -- player gets the credit, never a payment without it.
  assert public.credit_purchase_paid('pi_r7b_old', 2000, 55, v_old) ->> 'result' = 'paid', 'paid late: credit issued';
  assert (select remaining_cents from public.venue_credits where credit_purchase_id = v_old) = 2000, '€20.00';
  -- A payment for the wrong amount, or no purchase: alerted, nothing issued.
  assert public.credit_purchase_paid('pi_r7b_young', 1900, 55, v_young) ->> 'result' = 'mismatch', 'wrong amount';
  assert exists (select 1 from public.admin_alerts where kind = 'credit_purchase_mismatch'
                 and details ->> 'credit_purchase_id' = v_young::text), 'the founders are told';
  assert public.credit_purchase_paid('pi_nobody', 2000, 55, null) ->> 'result' = 'unknown', 'no purchase';
  assert exists (select 1 from public.admin_alerts where kind = 'credit_purchase_mismatch'
                 and details ->> 'intent_id' = 'pi_nobody'), 'alerted';
end $$;

-- 5. Bought credit pays a share and its fee, as in R7a: €20.00 credit, a
-- €6.45 share, €13.55 left; the venue owes Futty the €0.45 fee.
do $$
declare
  v_player uuid := tests.create_user('r7b-spend@futty.test');
  v_venue uuid := tests.r7b_venue();
  v_booking public.venue_bookings;
  v_share public.booking_payment_shares;
  v_plan jsonb;
begin
  perform tests.set_price(v_venue, '5-a-side', 6000);
  perform public.credit_purchase_paid('pi_r7b_spend', 2000, 55, tests.r7b_bought(v_player, v_venue, 2000, 'pi_r7b_spend'));
  v_booking := tests.booking_with_players(tests.create_user('r7b-spend-booker@futty.test'), v_venue, 'each_pays_own_spot', 0,
                                          tests.cyprus_today() + 3, p_label => 'r7b-spend');
  perform tests.pay_ago((tests.player(v_booking.id, 0)).id, 'pi_r7b_spend_0');
  v_share := tests.join_booking(v_booking.id, v_player);
  perform tests.act_as_service_role();
  v_plan := public.plan_share_payment(v_share.id, v_player, 'card', false, true);
  perform tests.act_as_postgres();
  assert v_plan @> jsonb_build_object('credit_cents', 645, 'credit_fee_cents', 45, 'amount_cents', 0),
    format('€6.45 from credit, got %s', v_plan);
  perform public.attach_share_setup(v_share.id, v_player, 'card', 'seti_r7b_spend', null, true);
  perform public.share_card_saved(v_share.id, 'seti_r7b_spend', 'pm_r7b_spend', now());
  assert (select status from public.booking_payment_shares where id = v_share.id) = 'paid', 'paid with credit';
  assert (select remaining_cents from public.venue_credits where profile_id = v_player) = 1355, '€13.55 left';
  assert (select amount_cents from public.money_ledger where share_id = v_share.id and kind = 'venue_payable'
          and reason = 'credit_service_fee') = 45, 'the venue owes Futty the €0.45';
  assert (select balanced from public.money_balance(v_booking.id)), 'the booking balances';
  assert (public.reconcile_money() ->> 'unbalanced')::integer = 0, 'everything balances';
end $$;

-- 6. Bought credit expires like all credit, in the purchase's books.
do $$
declare
  v_player uuid := tests.create_user('r7b-expiry@futty.test');
  v_venue uuid := tests.r7b_venue();
  v_id uuid := tests.r7b_bought(v_player, v_venue, 1000, 'pi_r7b_exp');
begin
  perform public.credit_purchase_paid('pi_r7b_exp', 1000, 40, v_id);
  update public.venue_credits set issued_at = now() - interval '13 months', expires_at = now() - interval '1 month'
  where credit_purchase_id = v_id;
  perform public.expire_venue_credits();
  assert (select (amount_cents, credit_cents, booking_id, credit_purchase_id) from public.money_ledger
          where kind = 'credit_expired' and credit_purchase_id = v_id) is not distinct from (1000, -1000, null::uuid, v_id),
    'the expiry is the purchase''s';
  assert (select balanced from public.credit_purchase_balance(v_id)), 'still balanced';
  assert (select remaining_cents from public.venue_credits where credit_purchase_id = v_id) = 0, 'gone';
end $$;

-- 7. A refund or a dispute: one alert for the founders, nothing else changes.
do $$
declare
  v_player uuid := tests.create_user('r7b-refund@futty.test');
  v_venue uuid := tests.r7b_venue();
  v_id uuid := tests.r7b_bought(v_player, v_venue, 5000, 'pi_r7b_refund');
begin
  perform public.credit_purchase_paid('pi_r7b_refund', 5000, 100, v_id);
  assert public.credit_purchase_money_alert('pi_r7b_refund', 'refund', '{"charge": "ch_1"}'), 'a purchase: alerted';
  assert public.credit_purchase_money_alert('pi_r7b_refund', 'refund', '{"charge": "ch_1"}'), 'again';
  assert public.credit_purchase_money_alert('pi_r7b_refund', 'dispute', '{"dispute": "dp_1"}'), 'a dispute';
  assert (select count(*) from public.admin_alerts where details ->> 'credit_purchase_id' = v_id::text
          and kind = 'credit_purchase_refunded' and resolved_at is null) = 1, 'one open refund alert';
  assert (select count(*) from public.admin_alerts where details ->> 'credit_purchase_id' = v_id::text
          and kind = 'credit_purchase_disputed') = 1, 'one dispute alert';
  assert not public.credit_purchase_money_alert('pi_some_share', 'refund', '{}'), 'not a purchase: nothing';
  assert (select (status, remaining_cents) from public.credit_purchases p join public.venue_credits c on c.id = p.credit_id
          where p.id = v_id) = ('paid'::text, 5000), 'the purchase and its credit are unchanged';
  assert not exists (select 1 from public.money_ledger where credit_purchase_id = v_id and kind = 'refund'), 'no ledger change';
end $$;

-- 8. What the player sees: "Credit added" under Credit, and the credit by
-- venue with its expiry; and their purchase's status.
do $$
declare
  v_player uuid := tests.create_user('r7b-activity@futty.test');
  v_venue uuid := tests.r7b_venue('Activity Arena');
  v_id uuid := tests.r7b_bought(v_player, v_venue, 5000, 'pi_r7b_act');
  v_items jsonb;
  v_overview jsonb;
begin
  perform public.credit_purchase_paid('pi_r7b_act', 5000, 100, v_id);
  perform tests.act_as(v_player);
  v_items := public.my_payment_activity('credit');
  assert jsonb_array_length(v_items) = 1, format('one item, got %s', v_items);
  assert v_items -> 0 @> jsonb_build_object('kind', 'credit_added', 'venue_id', v_venue, 'venue_name', 'Activity Arena',
                                            'amount_cents', 5000, 'method', 'credit', 'status', 'added', 'counts', true,
                                            'booking_id', null),
    format('Credit added, got %s', v_items -> 0);
  assert jsonb_array_length(public.my_payment_activity('card')) = 0, 'not a card row of its own';
  v_overview := public.my_payments_overview();
  assert v_overview -> 'venues' -> 0 @> jsonb_build_object('venue_id', v_venue, 'available_cents', 5000),
    'credit by venue includes it';
  assert v_overview -> 'venues' -> 0 ->> 'soonest_expires_at' is not null, 'with its expiry';
  assert public.my_credit_purchase(v_id) @> jsonb_build_object('status', 'paid', 'amount_cents', 5000,
                                                               'available_cents', 5000),
    'paid: the app stops waiting';
  assert public.my_credit_purchase(v_id) ->> 'credit_expires_at' is not null, 'its expiry';
  perform tests.act_as_postgres();
end $$;

-- 9. What the venue sees: the purchase in its credits, its Payouts screen
-- (the purchase, Stripe's fee) and its payouts CSV.
do $$
declare
  v_owner uuid := tests.create_user('r7b-venue-owner@futty.test');
  v_player uuid := tests.create_user('r7b-venue-player@futty.test');
  v_venue uuid := tests.create_venue(p_owner => v_owner, p_pitches => 1);
  v_id uuid;
  v_payout public.venue_payouts;
  v_list jsonb;
  v_overview jsonb;
  v_detail jsonb;
  v_export jsonb;
begin
  perform tests.connect_venue(v_venue);
  v_id := tests.r7b_bought(v_player, v_venue, 5000, 'pi_r7b_venue');
  perform public.credit_purchase_paid('pi_r7b_venue', 5000, 100, v_id);
  perform tests.run_payouts();
  select * into v_payout from public.venue_payouts where venue_id = v_venue;

  perform tests.act_as(v_owner);
  v_list := public.venue_credit_list(v_venue);
  assert v_list -> 0 -> 'credits' -> 0 @> jsonb_build_object('source', 'purchased', 'amount_cents', 5000,
                                                             'remaining_cents', 5000),
    format('the credit, bought, got %s', v_list);
  assert v_list -> 0 -> 'credits' -> 0 ->> 'issued_at' is not null, 'when';

  v_overview := public.venue_payouts_overview(v_venue);
  assert v_overview -> 'payouts' -> 0 @> jsonb_build_object('id', v_payout.id, 'credit_purchase_id', v_id,
                                                           'booking_id', null, 'amount_cents', 4900, 'bookings', 0,
                                                           'purchases', 1),
    format('the payout, got %s', v_overview -> 'payouts');
  assert v_overview -> 'payouts' -> 0 ->> 'label' like 'Credit bought%', 'labelled as credit bought';

  v_detail := public.venue_payout_bookings(v_venue, v_payout.id);
  assert v_detail -> 'bookings' = '[]'::jsonb, 'no booking';
  assert v_detail -> 'purchases' -> 0 @> jsonb_build_object('credit_purchase_id', v_id, 'amount_cents', 5000,
                                                           'stripe_fee_cents', 100, 'venue_cents', 4900,
                                                           'this_payout_cents', 4900),
    format('the purchase and Stripe''s fee, got %s', v_detail -> 'purchases');

  v_export := public.venue_payouts_export(v_venue, 'day', tests.cyprus_today());
  assert v_export -> 'rows' -> 0 @> jsonb_build_object('payout_id', v_payout.id, 'credit_purchase_id', v_id,
                                                       'booking_id', null, 'venue_cents', 4900,
                                                       'purchase_cents', 5000, 'stripe_fee_cents', 100,
                                                       'app_fee_cents', 0),
    format('the CSV row, got %s', v_export -> 'rows');
  assert v_export -> 'totals' @> '{"sent_cents": 4900, "rows": 1}', 'the totals';
  perform tests.act_as_postgres();
end $$;

rollback;
