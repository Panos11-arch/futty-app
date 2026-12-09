-- C1: refunds and disputes on bought credit (docs/specs/13-payments-
-- bookings.md, "Refunds and disputes on bought credit", decided by Panos,
-- 7 December). Each worked example (A-F) with its exact cents; Stripe's fee
-- on a €50.00 purchase is €1.00.
--   * credit_purchase_refunded: only what's new since the last refund
--     applied; unspent credit taken back; the rest alerted and unrecovered;
--     the venue pays back what was taken back (off its payout to come, else
--     a payable; a full refund before the payout leaves Stripe's fee owed).
--   * credit_purchase_dispute_opened / _closed: frozen, can't be spent, doesn't
--     expire; won: unfrozen, its expiry moved by the time frozen; lost: as a
--     refund, plus Stripe's dispute fee owed by the venue.
--   * The books balance; each notice is sent once with its exact amount.
begin;
-- N4c-1e: each money notice written here rebuilds word for word from the app's words (helpers.sql).
select tests.words_guard();

update public.app_rules set credit_purchase_enabled = true;

-- A venue selling credit, owned by p_owner (its staff), named p_name.
create function tests.c1_venue(p_name text, p_owner uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v uuid := tests.create_venue(p_owner => p_owner, p_pitches => 1);
begin
  update public.venues set name = p_name where id = v;
  perform tests.connect_venue(v);
  return v;
end;
$$;

-- A paid purchase (credit_purchase_paid, as the webhook does).
create function tests.c1_bought(p_profile uuid, p_venue uuid, p_amount integer, p_fee integer, p_intent text)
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
  perform public.credit_purchase_paid(p_intent, p_amount, p_fee, v_id);
  return v_id;
end;
$$;

-- p_player pays a share at p_venue entirely with credit: a 5-a-side pitch
-- at p_price is a share of p_price / 10 + €0.45, so 29550 spends €30.00.
create function tests.c1_spend(p_player uuid, p_venue uuid, p_price integer, p_label text)
returns uuid
language plpgsql
as $$
declare
  v_booking public.venue_bookings;
  v_share public.booking_payment_shares;
begin
  perform tests.set_price(p_venue, '5-a-side', p_price);
  v_booking := tests.booking_with_players(tests.create_user(p_label || '-booker@futty.test'), p_venue,
                                          'each_pays_own_spot', 0, tests.cyprus_today() + 3, p_label => p_label);
  perform tests.pay_ago((tests.player(v_booking.id, 0)).id, 'pi_' || p_label || '_0');
  v_share := tests.join_booking(v_booking.id, p_player);
  perform tests.act_as_service_role();
  perform public.plan_share_payment(v_share.id, p_player, 'card', false, true);
  perform tests.act_as_postgres();
  perform public.attach_share_setup(v_share.id, p_player, 'card', 'seti_' || p_label, null, true);
  perform public.share_card_saved(v_share.id, 'seti_' || p_label, 'pm_' || p_label, now());
  return v_share.id;
end;
$$;

create function tests.c1_left(p_purchase uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select c.remaining_cents from public.venue_credits c
  join public.credit_purchases p on p.credit_id = c.id where p.id = p_purchase;
$$;

-- The venue's side across the purchase: what it was paid less what it owes.
create function tests.c1_venue_side(p_purchase uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(sum(venue_cents), 0)::integer from public.money_ledger where credit_purchase_id = p_purchase;
$$;

-- What the venue owes for the purchase, by reason.
create function tests.c1_owed(p_purchase uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_object_agg(reason, cents), '{}'::jsonb)
  from (select reason, sum(amount_cents)::integer as cents from public.venue_payables
        where credit_purchase_id = p_purchase group by reason) x;
$$;

-- The notices of one type to one person: their bodies, oldest first.
create function tests.c1_notices(p_profile uuid, p_type text)
returns text[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array_agg(body order by created_at, id), '{}') from public.notifications
  where profile_id = p_profile and type = p_type;
$$;

-- A. €50.00 bought, nothing spent, fully refunded after the payout: credit
-- €0.00 left; the venue owes €50.00 from its next payout; across purchase
-- and refund the venue is -€1.00 (Stripe's fee). Both are told €50.00.
do $$
declare
  v_owner uuid := tests.create_user('c1-a-owner@futty.test');
  v_player uuid := tests.create_user('c1-a@futty.test');
  v_venue uuid := tests.c1_venue('Arena A', v_owner);
  v_id uuid := tests.c1_bought(v_player, v_venue, 5000, 100, 'pi_c1_a');
  v_result jsonb;
  v_balance record;
  v_overview jsonb;
begin
  assert tests.run_payouts() = 1, 'the payout run';
  assert tests.payout_amounts(v_venue) = array[4900], 'paid out €49.00';
  v_result := public.credit_purchase_refunded('pi_c1_a', 'ch_c1_a', 5000);
  assert v_result @> '{"result": "refunded", "refunded_cents": 5000, "taken_back_cents": 5000}',
    format('refunded, got %s', v_result);
  assert tests.c1_left(v_id) = 0, 'credit €0.00 left';
  assert tests.c1_owed(v_id) = '{"credit_purchase_refunded": 5000}', format('owes €50.00, got %s', tests.c1_owed(v_id));
  assert tests.c1_venue_side(v_id) = -100, format('the venue is -€1.00, got %s', tests.c1_venue_side(v_id));
  assert (select (amount_cents, venue_cents, futty_cents, stripe_id) from public.money_ledger
          where credit_purchase_id = v_id and kind = 'purchase_refund')
         = (5000, 0, -5000, 'ch_c1_a:refunded:5000'::text), 'the real refund, after the payout: Futty paid it';
  assert (select (amount_cents, credit_cents, reason) from public.money_ledger
          where credit_purchase_id = v_id and kind = 'credit_taken_back') = (5000, -5000, 'credit_purchase_refunded'::text),
    'the credit taken back';
  select * into v_balance from public.credit_purchase_balance(v_id);
  assert v_balance.balanced and v_balance.refunded_cents = 5000 and v_balance.futty_cents = 0
         and v_balance.unrecovered_cents = 0 and v_balance.credit_taken_back_cents = 5000
         and v_balance.credit_held_cents = 0, format('balanced, got %s', row_to_json(v_balance));
  assert (public.reconcile_money() ->> 'unbalanced')::integer = 0, 'reconcile: balanced';
  assert not exists (select 1 from public.admin_alerts where details ->> 'credit_purchase_id' = v_id::text),
    'all of it taken back: no alert';
  assert tests.c1_notices(v_player, 'credit_refunded')
         = array['€50.00 of your credit at Arena A was refunded to your card.'],
    format('the player''s notice, got %s', tests.c1_notices(v_player, 'credit_refunded'));
  assert tests.c1_notices(v_owner, 'venue_credit_refunded')
         = array['A €50.00 credit purchase was refunded. It comes off your next payout.'],
    format('the staff''s notice, got %s', tests.c1_notices(v_owner, 'venue_credit_refunded'));
  assert (select title from public.notifications where profile_id = v_player and type = 'credit_refunded') = 'Credit refunded',
    'its title';

  -- The Payouts screen: €50.00 owed, with its reason, and nothing to send.
  perform tests.act_as(v_owner);
  v_overview := public.venue_payouts_overview(v_venue);
  perform tests.act_as_postgres();
  assert v_overview -> 'owed' -> 0 @> jsonb_build_object('reason', 'credit_purchase_refunded', 'amount_cents', 5000,
                                                         'credit_purchase_id', v_id),
    format('owed, got %s', v_overview -> 'owed');
  assert (v_overview ->> 'owed_to_futty_cents')::integer = 5000 and (v_overview ->> 'ready_cents')::integer = 0,
    format('owed to Futty, got %s', v_overview);
  assert tests.run_payouts() = 0, 'nothing to send';

  -- It comes off the venue's next payout: a €60.00 purchase (fee €1.20).
  perform tests.c1_bought(tests.create_user('c1-a-next@futty.test'), v_venue, 6000, 120, 'pi_c1_a_next');
  assert tests.run_payouts() = 1, 'the next payout';
  assert tests.payout_amounts(v_venue) = array[880, 4900], format('€58.80 less €50.00, got %s', tests.payout_amounts(v_venue));
  assert (select settled_at is not null from public.venue_payables where credit_purchase_id = v_id), 'the payable is settled';
end $$;

-- B. €50.00 bought, nothing spent, €20.00 refunded: €30.00 left; the venue
-- owes €20.00.
do $$
declare
  v_owner uuid := tests.create_user('c1-b-owner@futty.test');
  v_player uuid := tests.create_user('c1-b@futty.test');
  v_venue uuid := tests.c1_venue('Arena B', v_owner);
  v_id uuid := tests.c1_bought(v_player, v_venue, 5000, 100, 'pi_c1_b');
  v_items jsonb;
begin
  perform tests.run_payouts();
  perform public.credit_purchase_refunded('pi_c1_b', 'ch_c1_b', 2000);
  assert tests.c1_left(v_id) = 3000, '€30.00 left';
  assert tests.c1_owed(v_id) = '{"credit_purchase_refunded": 2000}', 'owes €20.00';
  assert (select balanced from public.credit_purchase_balance(v_id)), 'balanced';
  assert tests.c1_notices(v_player, 'credit_refunded')
         = array['€20.00 of your credit at Arena B was refunded to your card.'], 'the player: €20.00';
  assert tests.c1_notices(v_owner, 'venue_credit_refunded')
         = array['A €20.00 credit purchase was refunded. It comes off your next payout.'], 'the staff: €20.00';

  -- A second refund of €10.00: Stripe's total is €30.00, €10.00 is new.
  perform public.credit_purchase_refunded('pi_c1_b', 'ch_c1_b', 3000);
  assert tests.c1_left(v_id) = 2000, '€20.00 left';
  assert tests.c1_owed(v_id) = '{"credit_purchase_refunded": 3000}', 'owes €30.00 in all';
  assert cardinality(tests.c1_notices(v_player, 'credit_refunded')) = 2, 'a second notice, for €10.00';

  -- The player's activity: each taken-back amount as its own credit line.
  perform tests.act_as(v_player);
  v_items := public.my_payment_activity('credit');
  perform tests.act_as_postgres();
  assert (select count(*) from jsonb_array_elements(v_items) x where x ->> 'kind' = 'credit_refunded') = 2, 'two lines';
  assert v_items @> jsonb_build_array(jsonb_build_object('kind', 'credit_refunded', 'amount_cents', -2000,
                                                         'status', 'refunded', 'method', 'credit', 'counts', true,
                                                         'venue_name', 'Arena B')),
    format('-€20.00 refunded, got %s', v_items);
end $$;

-- C. €50.00 bought, €30.00 spent, €50.00 refunded: €20.00 taken back, €0.00
-- left; the venue owes €20.00; an admin alert for €30.00; the ledger has the
-- real €50.00 refund, €30.00 of it Futty's, not recovered.
do $$
declare
  v_owner uuid := tests.create_user('c1-c-owner@futty.test');
  v_player uuid := tests.create_user('c1-c@futty.test');
  v_venue uuid := tests.c1_venue('Arena C', v_owner);
  v_id uuid := tests.c1_bought(v_player, v_venue, 5000, 100, 'pi_c1_c');
  v_balance record;
  v_alert public.admin_alerts;
begin
  perform tests.c1_spend(v_player, v_venue, 29550, 'c1-c-spend');
  assert tests.c1_left(v_id) = 2000, '€30.00 spent';
  perform tests.run_payouts();
  perform public.credit_purchase_refunded('pi_c1_c', 'ch_c1_c', 5000);
  assert tests.c1_left(v_id) = 0, 'credit €0.00';
  assert tests.c1_owed(v_id) = '{"credit_purchase_refunded": 2000}', 'owes €20.00';
  assert (select (taken_back_cents, unrecovered_cents, refunded_cents) from public.credit_purchases where id = v_id)
         = (2000, 3000, 5000), 'taken back €20.00, €30.00 unrecovered';
  assert (select (amount_cents, venue_cents, futty_cents) from public.money_ledger
          where credit_purchase_id = v_id and kind = 'purchase_refund') = (5000, 0, -5000), 'the real €50.00 refund';
  select * into v_balance from public.credit_purchase_balance(v_id);
  assert v_balance.balanced and v_balance.futty_cents = -3000 and v_balance.unrecovered_cents = 3000
         and v_balance.credit_spent_cents = 3000 and v_balance.credit_taken_back_cents = 2000
         and v_balance.credit_held_cents = 0,
    format('paid = spent + taken back + held, Futty -€30.00, got %s', row_to_json(v_balance));
  select * into v_alert from public.admin_alerts where kind = 'credit_purchase_refunded'
    and details ->> 'credit_purchase_id' = v_id::text;
  assert (v_alert.details ->> 'not_taken_back_cents')::integer = 3000
         and (v_alert.details ->> 'unrecovered_cents')::integer = 3000, format('the alert: €30.00, got %s', v_alert.details);
  assert tests.c1_notices(v_player, 'credit_refunded')
         = array['€20.00 of your credit at Arena C was refunded to your card.'], 'the player: €20.00';
  assert tests.c1_notices(v_owner, 'venue_credit_refunded')
         = array['A €20.00 credit purchase was refunded. It comes off your next payout.'],
    'the staff: €20.00, what comes off the payout (Panos, 7 December)';
  assert (public.reconcile_money() ->> 'unbalanced')::integer = 0, 'reconcile: balanced';
end $$;

-- C, all spent: nothing can be taken back, so nobody is told; only the alert.
do $$
declare
  v_owner uuid := tests.create_user('c1-c0-owner@futty.test');
  v_player uuid := tests.create_user('c1-c0@futty.test');
  v_venue uuid := tests.c1_venue('Arena C0', v_owner);
  v_id uuid := tests.c1_bought(v_player, v_venue, 5000, 100, 'pi_c1_c0');
begin
  perform tests.c1_spend(v_player, v_venue, 49550, 'c1-c0-spend');
  assert tests.c1_left(v_id) = 0, 'all spent';
  perform tests.run_payouts();
  assert public.credit_purchase_refunded('pi_c1_c0', 'ch_c1_c0', 5000) @> '{"taken_back_cents": 0}', 'nothing taken back';
  assert tests.c1_owed(v_id) = '{}', 'the venue owes nothing';
  assert not exists (select 1 from public.notifications where type in ('credit_refunded', 'venue_credit_refunded')
                     and profile_id in (v_player, v_owner)), 'no notice to anyone';
  assert exists (select 1 from public.admin_alerts where kind = 'credit_purchase_refunded'
                 and details ->> 'credit_purchase_id' = v_id::text and (details ->> 'unrecovered_cents')::integer = 5000),
    'the alert for €50.00';
  assert (select balanced from public.credit_purchase_balance(v_id)), 'balanced';
end $$;

-- D. The same refund event twice, then an older one: nothing changes and
-- nothing new is sent after the first.
do $$
declare
  v_owner uuid := tests.create_user('c1-d-owner@futty.test');
  v_player uuid := tests.create_user('c1-d@futty.test');
  v_venue uuid := tests.c1_venue('Arena D', v_owner);
  v_id uuid := tests.c1_bought(v_player, v_venue, 5000, 100, 'pi_c1_d');
  v_rows integer;
begin
  perform tests.run_payouts();
  perform public.credit_purchase_refunded('pi_c1_d', 'ch_c1_d', 1000);
  perform public.credit_purchase_refunded('pi_c1_d', 'ch_c1_d', 3000);
  v_rows := (select count(*) from public.money_ledger where credit_purchase_id = v_id);
  assert public.credit_purchase_refunded('pi_c1_d', 'ch_c1_d', 3000) ->> 'result' = 'duplicate', 'the same again';
  assert public.credit_purchase_refunded('pi_c1_d', 'ch_c1_d', 1000) ->> 'result' = 'duplicate', 'an older one';
  assert tests.c1_left(v_id) = 2000, '€30.00 taken back, once';
  assert tests.c1_owed(v_id) = '{"credit_purchase_refunded": 3000}', 'owed once';
  assert (select count(*) from public.money_ledger where credit_purchase_id = v_id) = v_rows, 'no new ledger row';
  assert cardinality(tests.c1_notices(v_player, 'credit_refunded')) = 2
         and cardinality(tests.c1_notices(v_owner, 'venue_credit_refunded')) = 2, 'nothing new sent';
end $$;

-- E. €50.00 bought, €10.00 spent, dispute opened: €40.00 frozen, can't pay a
-- share and doesn't expire; the on-hold notice for €40.00. Won after 10 days:
-- €40.00 spendable again, its expiry 10 days later, the released notice.
do $$
declare
  v_owner uuid := tests.create_user('c1-e-owner@futty.test');
  v_player uuid := tests.create_user('c1-e@futty.test');
  v_venue uuid := tests.c1_venue('Arena E', v_owner);
  v_id uuid := tests.c1_bought(v_player, v_venue, 5000, 100, 'pi_c1_e');
  v_credit public.venue_credits;
  v_expires timestamptz;
  v_result jsonb;
  v_overview jsonb;
  v_booking public.venue_bookings;
  v_share public.booking_payment_shares;
  v_failed boolean := false;
begin
  perform tests.c1_spend(v_player, v_venue, 9550, 'c1-e-spend');
  assert tests.c1_left(v_id) = 4000, '€10.00 spent';
  v_result := public.credit_purchase_dispute_opened('pi_c1_e', 'dp_c1_e', 5000);
  assert v_result @> '{"result": "frozen", "on_hold_cents": 4000}', format('frozen, got %s', v_result);
  select c.* into v_credit from public.venue_credits c join public.credit_purchases p on p.credit_id = c.id where p.id = v_id;
  assert v_credit.frozen_at is not null and v_credit.remaining_cents = 4000, '€40.00 frozen';
  assert tests.c1_notices(v_player, 'credit_on_hold')
         = array['€40.00 of your credit at Arena E is on hold while your bank reviews a payment.'],
    format('on hold, got %s', tests.c1_notices(v_player, 'credit_on_hold'));
  assert public.credit_purchase_dispute_opened('pi_c1_e', 'dp_c1_e', 5000) ->> 'result' = 'duplicate', 'twice: nothing';
  assert cardinality(tests.c1_notices(v_player, 'credit_on_hold')) = 1, 'told once';

  -- Can't pay a share.
  assert public.venue_credit_available_cents(v_player, v_venue) = 0, 'nothing spendable';
  perform tests.set_price(v_venue, '5-a-side', 6000);
  v_booking := tests.booking_with_players(tests.create_user('c1-e-frozen-booker@futty.test'), v_venue,
                                          'each_pays_own_spot', 0, tests.cyprus_today() + 4, p_label => 'c1-e-frozen');
  perform tests.pay_ago((tests.player(v_booking.id, 0)).id, 'pi_c1_e_frozen_0');
  v_share := tests.join_booking(v_booking.id, v_player);
  perform tests.act_as_service_role();
  begin
    perform public.plan_share_payment(v_share.id, v_player, 'card', false, true);
  exception when others then
    v_failed := sqlerrm = 'no_credit_at_venue';
  end;
  perform tests.act_as_postgres();
  assert v_failed, 'frozen credit can''t pay a share';
  begin
    perform public.reserve_share_credit(v_share.id, 100);
    assert false, 'reserving frozen credit is refused';
  exception when others then
    assert sqlerrm = 'credit_changed', format('credit_changed, got %s', sqlerrm);
  end;

  -- Doesn't expire while frozen.
  update public.venue_credits set issued_at = now() - interval '13 months', expires_at = now() - interval '1 day'
  where id = v_credit.id;
  perform public.expire_venue_credits();
  assert tests.c1_left(v_id) = 4000, 'not expired while frozen';
  update public.venue_credits set issued_at = v_credit.issued_at, expires_at = v_credit.expires_at where id = v_credit.id;

  -- What the player sees: on hold, not in the total.
  perform tests.act_as(v_player);
  v_overview := public.my_payments_overview();
  perform tests.act_as_postgres();
  assert (v_overview ->> 'total_credit_cents')::integer = 0, format('not spendable, got %s', v_overview);
  assert v_overview -> 'venues' -> 0 @> jsonb_build_object('venue_id', v_venue, 'available_cents', 0, 'on_hold_cents', 4000),
    format('€40.00 on hold, got %s', v_overview);
  assert v_overview -> 'venues' -> 0 -> 'credits' -> 0 @> '{"on_hold": true, "remaining_cents": 4000}', 'the credit on hold';

  -- Won, 10 days after it opened: unfrozen, its expiry 10 days later.
  update public.venue_credits set frozen_at = now() - interval '10 days' where id = v_credit.id;
  v_expires := v_credit.expires_at;
  v_result := public.credit_purchase_dispute_closed('pi_c1_e', 'dp_c1_e', 'won', 5000, null);
  assert v_result @> '{"result": "won", "released_cents": 4000}', format('won, got %s', v_result);
  select * into v_credit from public.venue_credits where id = v_credit.id;
  assert v_credit.frozen_at is null and v_credit.remaining_cents = 4000, '€40.00 spendable again';
  assert v_credit.expires_at = v_expires + interval '10 days',
    format('expiry 10 days later: %s, got %s', v_expires + interval '10 days', v_credit.expires_at);
  assert public.venue_credit_available_cents(v_player, v_venue) = 4000, 'spendable';
  assert tests.c1_notices(v_player, 'credit_released') = array['Your €40.00 credit at Arena E can be used again.'],
    format('released, got %s', tests.c1_notices(v_player, 'credit_released'));
  -- N4c-1a: the same notice as before (title, ids, amountCents), plus the values and the marker.
  assert (select (title, data) from public.notifications where profile_id = v_player and type = 'credit_released')
         = ('Credit released'::text, jsonb_build_object('venueId', v_venue, 'creditPurchaseId', v_id, 'amountCents', 4000,
                                                        'words', 'values', 'amount_cents', 4000, 'venue', 'Arena E')),
    'N4c-1a values, got ' || (select data::text from public.notifications where profile_id = v_player and type = 'credit_released');
  assert public.credit_purchase_dispute_closed('pi_c1_e', 'dp_c1_e', 'won', 5000, null) ->> 'result' = 'duplicate', 'twice';
  assert public.credit_purchase_dispute_opened('pi_c1_e', 'dp_c1_e', 5000) ->> 'result' = 'duplicate',
    'the opening event arriving late: nothing';
  assert (select frozen_at from public.venue_credits where id = v_credit.id) is null, 'still unfrozen';
  assert cardinality(tests.c1_notices(v_player, 'credit_released')) = 1, 'told once';
  assert tests.c1_owed(v_id) = '{}', 'won: the venue owes nothing';
  assert (select balanced from public.credit_purchase_balance(v_id)), 'balanced';
  assert (select array_agg(kind order by created_at, kind) from public.money_ledger where credit_purchase_id = v_id
          and kind in ('credit_frozen', 'credit_released')) = array['credit_frozen', 'credit_released'],
    'each step in the ledger';
end $$;

-- E, lost: €50.00 bought, €10.00 spent, paid out, dispute lost with a €20.00
-- fee: €40.00 taken back, the venue owes €40.00 + €20.00, the player is told
-- €40.00 was removed and the staff the dispute-lost notice; €10.00 alerted.
do $$
declare
  v_owner uuid := tests.create_user('c1-el-owner@futty.test');
  v_player uuid := tests.create_user('c1-el@futty.test');
  v_venue uuid := tests.c1_venue('Arena EL', v_owner);
  v_id uuid := tests.c1_bought(v_player, v_venue, 5000, 100, 'pi_c1_el');
  v_result jsonb;
  v_balance record;
begin
  perform tests.c1_spend(v_player, v_venue, 9550, 'c1-el-spend');
  perform tests.run_payouts();
  perform public.credit_purchase_dispute_opened('pi_c1_el', 'dp_c1_el', 5000);
  v_result := public.credit_purchase_dispute_closed('pi_c1_el', 'dp_c1_el', 'lost', 5000, 2000);
  assert v_result @> '{"result": "lost", "taken_back_cents": 4000, "dispute_fee_cents": 2000}', format('lost, got %s', v_result);
  assert tests.c1_left(v_id) = 0, '€40.00 taken back';
  assert tests.c1_owed(v_id) = '{"credit_dispute_lost": 4000, "credit_dispute_fee": 2000}',
    format('owes €40.00 + €20.00, got %s', tests.c1_owed(v_id));
  assert tests.c1_venue_side(v_id) = 4900 - 4000 - 2000, 'paid - owed back - the fee';
  assert (select (amount_cents, stripe_fee_cents, futty_cents, stripe_id) from public.money_ledger
          where credit_purchase_id = v_id and kind = 'dispute_fee') = (2000, 2000, -2000, 'dp_c1_el'::text), 'Stripe''s fee';
  select * into v_balance from public.credit_purchase_balance(v_id);
  assert v_balance.balanced and v_balance.unrecovered_cents = 1000 and v_balance.futty_cents = -1000,
    format('balanced, €10.00 unrecovered, got %s', row_to_json(v_balance));
  assert tests.c1_notices(v_player, 'credit_dispute_lost')
         = array['€40.00 of your credit at Arena EL was removed after your bank''s decision.'],
    format('removed, got %s', tests.c1_notices(v_player, 'credit_dispute_lost'));
  assert tests.c1_notices(v_owner, 'venue_credit_dispute_lost')
         = array['A €50.00 credit purchase was lost in a card dispute. €40.00 and Stripe''s €20.00 fee come off your next payout.'],
    format('the staff, got %s', tests.c1_notices(v_owner, 'venue_credit_dispute_lost'));
  assert exists (select 1 from public.admin_alerts where kind = 'credit_purchase_disputed'
                 and details ->> 'credit_purchase_id' = v_id::text and (details ->> 'not_taken_back_cents')::integer = 1000),
    'alerted for €10.00';
  assert public.credit_purchase_dispute_closed('pi_c1_el', 'dp_c1_el', 'lost', 5000, 2000) ->> 'result' = 'duplicate',
    'twice: nothing';
  assert tests.c1_owed(v_id) = '{"credit_dispute_lost": 4000, "credit_dispute_fee": 2000}', 'owed once';
  assert cardinality(tests.c1_notices(v_owner, 'venue_credit_dispute_lost')) = 1, 'told once';
  assert not exists (select 1 from public.notifications where profile_id = v_player and type = 'credit_released'),
    'lost: no released notice';
end $$;

-- A dispute closed before its opening event arrives: applied once, the late
-- opening changes nothing.
do $$
declare
  v_player uuid := tests.create_user('c1-order@futty.test');
  v_venue uuid := tests.c1_venue('Arena O', tests.create_user('c1-order-owner@futty.test'));
  v_id uuid := tests.c1_bought(v_player, v_venue, 5000, 100, 'pi_c1_o');
begin
  assert public.credit_purchase_dispute_closed('pi_c1_o', 'dp_c1_o', 'won', 5000, null) @> '{"result": "won", "released_cents": 0}',
    'won, nothing was frozen';
  assert public.credit_purchase_dispute_opened('pi_c1_o', 'dp_c1_o', 5000) ->> 'result' = 'duplicate', 'late: nothing';
  assert (select frozen_at from public.venue_credits c join public.credit_purchases p on p.credit_id = c.id where p.id = v_id)
         is null, 'never frozen';
  assert not exists (select 1 from public.notifications where profile_id = v_player
                     and type in ('credit_on_hold', 'credit_released')), 'nothing sent';
end $$;

-- F. Refunded before the purchase's payout: €20.00 reduces the payout to
-- €29.00, no payable; a full refund leaves €0.00 to send, no transfer, and
-- Stripe's €1.00 fee owed from the next payout (Panos, 7 December).
do $$
declare
  v_owner uuid := tests.create_user('c1-f-owner@futty.test');
  v_player uuid := tests.create_user('c1-f@futty.test');
  v_partial uuid;
  v_full uuid;
  v_venue uuid := tests.c1_venue('Arena F', v_owner);
  v_venue2 uuid := tests.c1_venue('Arena F2', v_owner);
begin
  v_partial := tests.c1_bought(v_player, v_venue, 5000, 100, 'pi_c1_f');
  perform public.credit_purchase_refunded('pi_c1_f', 'ch_c1_f', 2000);
  assert tests.c1_owed(v_partial) = '{}', 'no payable';
  assert (select (venue_cents, futty_cents) from public.money_ledger where credit_purchase_id = v_partial
          and kind = 'purchase_refund') = (-2000, 0), 'off the payout to come';
  perform tests.run_payouts();
  assert tests.payout_amounts(v_venue) = array[2900], '€29.00 sent';
  assert (select balanced from public.credit_purchase_balance(v_partial)), 'balanced';
  assert tests.c1_notices(v_owner, 'venue_credit_refunded')
         = array['A €20.00 credit purchase was refunded. It comes off your next payout.'], 'the staff are told';

  v_full := tests.c1_bought(v_player, v_venue2, 5000, 100, 'pi_c1_f2');
  perform public.credit_purchase_refunded('pi_c1_f2', 'ch_c1_f2', 5000);
  assert tests.c1_left(v_full) = 0, 'credit €0.00';
  assert tests.c1_owed(v_full) = '{"credit_purchase_stripe_fee": 100}', format('€1.00 owed, got %s', tests.c1_owed(v_full));
  assert tests.c1_venue_side(v_full) = -100, 'the venue ends at -€1.00, as in A';
  perform tests.run_payouts();
  assert tests.payout_amounts(v_venue2) = '{}', '€0.00: no transfer';
  assert (select balanced from public.credit_purchase_balance(v_full)), 'balanced';
  perform tests.c1_bought(tests.create_user('c1-f-next@futty.test'), v_venue2, 2000, 55, 'pi_c1_f_next');
  perform tests.run_payouts();
  assert tests.payout_amounts(v_venue2) = array[1845], '€19.45 less €1.00';
end $$;

-- What isn't a purchase, or isn't paid in our books yet.
do $$
declare
  v_player uuid := tests.create_user('c1-edge@futty.test');
  v_venue uuid := tests.c1_venue('Arena X', null);
  v_started uuid;
begin
  assert public.credit_purchase_refunded('pi_c1_none', 'ch_none', 100) ->> 'result' = 'unknown', 'not a purchase';
  assert public.credit_purchase_dispute_opened('pi_c1_none', 'dp_none', 100) ->> 'result' = 'unknown', 'not a purchase';
  assert public.credit_purchase_dispute_closed('pi_c1_none', 'dp_none', 'lost', 100, 1500) ->> 'result' = 'unknown',
    'not a purchase';
  v_started := (public.start_credit_purchase(v_player, v_venue, 1000, false) ->> 'purchase_id')::uuid;
  perform public.attach_credit_purchase_intent(v_started, v_player, 'pi_c1_started');
  begin
    perform public.credit_purchase_refunded('pi_c1_started', 'ch_started', 1000);
    assert false, 'refused';
  exception when others then
    assert sqlerrm = 'purchase_not_paid', format('retried until paid, got %s', sqlerrm);
  end;
  -- Its payment refused as a mismatch: only the alert, as before.
  perform public.credit_purchase_paid('pi_c1_started', 900, 40, v_started);
  assert public.credit_purchase_refunded('pi_c1_started', 'ch_started', 900) ->> 'result' = 'alerted', 'alerted';
end $$;

-- Only the service role calls them.
do $$
begin
  assert not has_function_privilege('authenticated', 'public.credit_purchase_refunded(text, text, integer)', 'execute'),
    'refunded: not the app';
  assert not has_function_privilege('authenticated', 'public.credit_purchase_dispute_opened(text, text, integer)', 'execute'),
    'opened: not the app';
  assert not has_function_privilege('authenticated',
    'public.credit_purchase_dispute_closed(text, text, text, integer, integer)', 'execute'), 'closed: not the app';
  assert not has_function_privilege('anon', 'public.credit_purchase_take_back(uuid, text, integer, text)', 'execute'),
    'take back: internal';
  assert has_function_privilege('service_role', 'public.credit_purchase_refunded(text, text, integer)', 'execute'),
    'the webhook can';
  assert (select bool_and(always_sent) from public.notification_types
          where type in ('credit_refunded', 'credit_on_hold', 'credit_released', 'credit_dispute_lost',
                         'venue_credit_refunded', 'venue_credit_dispute_lost')), 'all six always sent';
end $$;

rollback;
