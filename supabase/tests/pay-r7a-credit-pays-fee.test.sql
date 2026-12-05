-- R7a: credit pays the service fee (docs/specs/13-payments-bookings.md,
-- "Credit pays the service fee; adding credit", decided by Panos on
-- 2 December). Paying with credit costs the same as paying by card: credit
-- pays the share and its service fee, a shortfall is paid by card with no
-- second fee, and the card always pays at least €0.50 (Stripe's minimum).
-- Credit pays the pitch part first; the card pays the fee first. The fee
-- part paid from credit is owed by the venue to Futty (a venue_payable row,
-- reason credit_service_fee) and comes off its next payout; when that
-- credit goes back, the owed fee is cancelled (venue_payable_cancelled).
begin;

-- Pays a share whose credit covers it all, as create-share-payment does:
-- the plan, a SetupIntent for the card, then Stripe saving the card p_ago ago.
create function tests.r7a_pay_with_credit(p_share uuid, p_seti text, p_ago interval default '0')
returns public.booking_payment_shares
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_share public.booking_payment_shares;
begin
  select * into v_share from public.booking_payment_shares where id = p_share;
  perform public.attach_share_setup(p_share, v_share.profile_id, 'card', p_seti, v_share.stripe_payment_intent_id, true);
  perform public.share_card_saved(p_share, p_seti, 'pm_' || p_seti, now() - p_ago);
  select * into v_share from public.booking_payment_shares where id = p_share;
  return v_share;
end;
$$;

-- What the venue owes Futty for one share's fee paid from credit, now.
create function tests.r7a_owed(p_share uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select (coalesce(sum(amount_cents) filter (where kind = 'venue_payable' and reason = 'credit_service_fee'), 0)
          - coalesce(sum(amount_cents) filter (where kind = 'venue_payable_cancelled'), 0))::integer
  from public.money_ledger where share_id = p_share;
$$;

-- 1. The split, with spec 13's exact amounts.
do $$
declare
  r record;
begin
  perform tests.act_as_service_role();

  -- €20.00 credit, a €6.45 share: €6.45 from credit, nothing by card.
  select * into r from public.money_credit_payment(600, 45, 2000);
  assert (r.credit_cents, r.fee_cents, r.card_cents, r.credit_fee_cents) = (645, 45, 0, 45),
    format('€20 credit on €6.45: all from credit, got %s', r);
  -- Exactly enough.
  select * into r from public.money_credit_payment(600, 45, 645);
  assert (r.credit_cents, r.card_cents, r.credit_fee_cents) = (645, 0, 45), format('€6.45 credit: %s', r);

  -- A shortfall: €5.00 credit + €1.45 by card, no second fee.
  select * into r from public.money_credit_payment(600, 45, 500);
  assert (r.credit_cents, r.fee_cents, r.card_cents, r.credit_fee_cents) = (500, 45, 145, 0),
    format('€5.00 credit + €1.45 by card, got %s', r);

  -- The card pays at least €0.50: €6.40 credit on a €6.45 share → €5.95
  -- credit + €0.50 card (with a €0.45 fee the €0.50 is all pitch money, so
  -- no credit goes to the fee).
  select * into r from public.money_credit_payment(600, 45, 640);
  assert (r.credit_cents, r.fee_cents, r.card_cents, r.credit_fee_cents) = (595, 45, 50, 0),
    format('€5.95 credit + €0.50 card, got %s', r);
  select * into r from public.money_credit_payment(600, 45, 644);
  assert (r.credit_cents, r.card_cents) = (595, 50), format('one cent short: €0.50 by card, got %s', r);
  -- €0.50 by card exactly is allowed.
  select * into r from public.money_credit_payment(600, 45, 595);
  assert (r.credit_cents, r.card_cents, r.credit_fee_cents) = (595, 50, 0), format('€5.95 credit: %s', r);
  -- €6.50 credit covers the €6.45 share.
  select * into r from public.money_credit_payment(600, 45, 650);
  assert (r.credit_cents, r.card_cents, r.credit_fee_cents) = (645, 0, 45), format('€6.50 credit: %s', r);

  -- The booker paying for everyone: €50 credit on a €60 pitch (€64.50):
  -- €50.00 credit + €14.50 by card.
  select * into r from public.money_credit_payment(6000, 450, 5000);
  assert (r.credit_cents, r.fee_cents, r.card_cents, r.credit_fee_cents) = (5000, 450, 1450, 0),
    format('€50 credit on €64.50: €14.50 by card, got %s', r);
  -- Credit of €64.50 or more pays it all.
  select * into r from public.money_credit_payment(6000, 450, 6450);
  assert (r.credit_cents, r.card_cents, r.credit_fee_cents) = (6450, 0, 450), format('€64.50 credit: %s', r);
  select * into r from public.money_credit_payment(6000, 450, 10000);
  assert (r.credit_cents, r.card_cents, r.credit_fee_cents) = (6450, 0, 450), format('€100 credit: %s', r);
  -- A Premium booker's own spot stays fee-free: €60 + 9 × €0.45 = €64.05.
  select * into r from public.money_credit_payment(6000, 405, 10000);
  assert (r.credit_cents, r.card_cents, r.credit_fee_cents) = (6405, 0, 405), format('Premium booker: %s', r);

  -- A Premium player: €6.00 from credit, no fee.
  select * into r from public.money_credit_payment(600, 0, 2000);
  assert (r.credit_cents, r.fee_cents, r.card_cents, r.credit_fee_cents) = (600, 0, 0, 0),
    format('Premium: €6.00 from credit, got %s', r);
  select * into r from public.money_credit_payment(600, 0, 500);
  assert (r.credit_cents, r.card_cents) = (500, 100), format('Premium shortfall: €1.00 by card, got %s', r);
  -- The €0.50 rule applies to a Premium shortfall too.
  select * into r from public.money_credit_payment(600, 0, 590);
  assert (r.credit_cents, r.card_cents, r.credit_fee_cents) = (550, 50, 0),
    format('Premium €5.90 credit → €5.50 + €0.50 card, got %s', r);

  assert tests.error_of('select public.money_credit_payment(-1, 45, 100)') = 'invalid_money_input', 'negative pitch';
  assert tests.error_of('select public.money_credit_payment(600, null, 100)') = 'invalid_money_input', 'no fee';
  assert tests.error_of('select public.money_credit_payment(600, 45, -5)') = 'invalid_money_input', 'negative credit';
  perform tests.act_as_postgres();

  -- The €0.50 lives in app_rules, like every other amount.
  assert (select credit_min_card_cents from public.app_rules) = 50, 'the rule is 50 cents';
  update public.app_rules set credit_min_card_cents = 30;
  perform tests.act_as_service_role();
  select * into r from public.money_credit_payment(600, 45, 640);
  perform tests.act_as_postgres();
  assert (r.credit_cents, r.card_cents) = (615, 30), format('read from app_rules, got %s', r);
  update public.app_rules set credit_min_card_cents = 50;
end $$;

-- 2. €20.00 credit pays a €6.45 share in full: €13.20 is left, nothing by
-- card (the card is saved), and the venue owes Futty the €0.45 fee.
do $$
declare
  v_booker uuid := tests.create_user('r7a-full-booker@futty.test');
  v_player uuid := tests.create_user('r7a-full-player@futty.test');
  v_venue uuid := tests.create_venue(p_pitches => 1);
  v_booking public.venue_bookings;
  v_share public.booking_payment_shares;
  v_plan jsonb;
  v_books record;
begin
  perform tests.set_price(v_venue, '5-a-side', 6000);
  perform tests.give_credit(v_player, v_venue, 2000);
  v_booking := tests.booking_with_players(v_booker, v_venue, 'each_pays_own_spot', 0, tests.cyprus_today() + 3,
                                          p_label => 'r7a-full');
  perform tests.pay_ago((tests.player(v_booking.id, 0)).id, 'pi_r7a_full_0');
  v_share := tests.join_booking(v_booking.id, v_player);

  perform tests.act_as_service_role();
  v_plan := public.plan_share_payment(v_share.id, v_player, 'card', false, true);
  perform tests.act_as_postgres();
  assert v_plan @> jsonb_build_object('pitch_cents', 600, 'credit_cents', 645, 'credit_fee_cents', 45, 'fee_cents', 0,
                                      'amount_cents', 0, 'needs_saved_card', true),
    format('€6.45 from credit, nothing by card, got %s', v_plan);

  v_share := tests.r7a_pay_with_credit(v_share.id, 'seti_r7a_full');
  assert v_share.status = 'paid' and v_share.credit_cents = 645 and v_share.credit_fee_cents = 45
         and v_share.fee_cents = 0 and v_share.amount_cents = 0, format('paid with credit: %s', v_share);
  assert (select sum(remaining_cents) from public.venue_credits where profile_id = v_player) = 1355, '€13.55 left';

  assert (select (amount_cents, venue_cents, futty_cents, credit_cents) from public.money_ledger
          where share_id = v_share.id and kind = 'venue_payable') = (45, -45, 45, 0),
    'the fee part is owed by the venue to Futty';
  assert (select reason from public.money_ledger where share_id = v_share.id and kind = 'venue_payable')
         = 'credit_service_fee', 'with its reason';
  v_books := tests.share_books(v_share.id);
  assert (v_books.venue, v_books.futty, v_books.stripe, v_books.credit) = (-45, 45, 0, -645),
    format('the share''s books, got %s', v_books);
  assert (select balanced from public.money_balance(v_booking.id)), 'the booking balances';
  assert (public.booking_money_breakdown(v_booking.id) ->> 'owed_to_futty_cents')::integer = 45,
    'the Payouts screen shows it as owed to Futty';
end $$;

-- 3. €5.00 credit on a €6.45 share: €5.00 credit + €1.45 by card. The card
-- pays the fee, so the venue owes nothing.
do $$
declare
  v_booker uuid := tests.create_user('r7a-short-booker@futty.test');
  v_player uuid := tests.create_user('r7a-short-player@futty.test');
  v_venue uuid := tests.create_venue(p_pitches => 1);
  v_booking public.venue_bookings;
  v_share public.booking_payment_shares;
  v_plan jsonb;
  v_books record;
begin
  perform tests.set_price(v_venue, '5-a-side', 6000);
  perform tests.give_credit(v_player, v_venue, 500);
  v_booking := tests.booking_with_players(v_booker, v_venue, 'each_pays_own_spot', 0, tests.cyprus_today() + 3,
                                          p_label => 'r7a-short');
  perform tests.pay_ago((tests.player(v_booking.id, 0)).id, 'pi_r7a_short_0');
  v_share := tests.join_booking(v_booking.id, v_player);
  perform tests.act_as_service_role();
  v_plan := public.plan_share_payment(v_share.id, v_player, 'card', false, true);
  perform tests.act_as_postgres();
  assert v_plan @> jsonb_build_object('credit_cents', 500, 'credit_fee_cents', 0, 'fee_cents', 45, 'amount_cents', 145),
    format('€5.00 + €1.45, got %s', v_plan);

  -- Held two hours ago, so taken: Stripe's fee comes out of Futty's €0.45.
  v_share := tests.pay_ago(v_share.id, 'pi_r7a_short', interval '2 hours', 'card', true);
  assert v_share.status = 'paid', 'taken';
  v_books := tests.share_books(v_share.id);
  assert (v_books.venue, v_books.futty, v_books.stripe, v_books.credit)
         = (100, 45 - tests.stripe_fee(145), tests.stripe_fee(145), -500), format('books: %s', v_books);
  assert tests.r7a_owed(v_share.id) = 0 and not exists (select 1 from public.money_ledger
                                                       where share_id = v_share.id and kind = 'venue_payable'),
    'nothing owed: the card paid the fee';
  assert (select balanced from public.money_balance(v_booking.id)), 'balances';
end $$;

-- 4. €6.40 credit on a €6.45 share: €5.95 credit + €0.50 by card (the
-- €0.50 card minimum), €0.45 credit stays. With a €0.45 fee the card's €0.50
-- always covers the whole fee (€0.05 pitch + €0.45 fee), so the venue owes
-- nothing. (Before F1, with a €0.80 fee, the card paid part of the fee and
-- the venue owed the rest.)
do $$
declare
  v_booker uuid := tests.create_user('r7a-min-booker@futty.test');
  v_player uuid := tests.create_user('r7a-min-player@futty.test');
  v_venue uuid := tests.create_venue(p_pitches => 1);
  v_booking public.venue_bookings;
  v_share public.booking_payment_shares;
  v_plan jsonb;
  v_books record;
begin
  perform tests.set_price(v_venue, '5-a-side', 6000);
  perform tests.give_credit(v_player, v_venue, 640);
  v_booking := tests.booking_with_players(v_booker, v_venue, 'each_pays_own_spot', 0, tests.cyprus_today() + 3,
                                          p_label => 'r7a-min');
  perform tests.pay_ago((tests.player(v_booking.id, 0)).id, 'pi_r7a_min_0');
  v_share := tests.join_booking(v_booking.id, v_player);
  perform tests.act_as_service_role();
  v_plan := public.plan_share_payment(v_share.id, v_player, 'card', false, true);
  perform tests.act_as_postgres();
  assert v_plan @> jsonb_build_object('credit_cents', 595, 'credit_fee_cents', 0, 'fee_cents', 45, 'amount_cents', 50,
                                      'needs_saved_card', false),
    format('€5.95 + €0.50, got %s', v_plan);

  v_share := tests.pay_ago(v_share.id, 'pi_r7a_min', interval '2 hours', 'card', true);
  assert v_share.status = 'paid' and v_share.amount_cents = 50, format('€0.50 taken: %s', v_share);
  assert (select sum(remaining_cents) from public.venue_credits where profile_id = v_player) = 45, '€0.45 stays';
  assert (select (amount_cents, venue_cents, futty_cents, stripe_fee_cents) from public.money_ledger
          where share_id = v_share.id and kind = 'capture') = (50, 5, 45 - tests.stripe_fee(50), tests.stripe_fee(50)),
    'the card paid €0.05 of the pitch and the whole fee';
  assert tests.r7a_owed(v_share.id) = 0 and not exists (select 1 from public.money_ledger
                                                       where share_id = v_share.id and kind = 'venue_payable'),
    'the venue owes nothing';
  v_books := tests.share_books(v_share.id);
  assert (v_books.venue, v_books.futty + v_books.stripe, v_books.credit) = (5, 45, -595),
    format('Futty gets its €0.45 from the card, got %s', v_books);
  assert (select balanced from public.money_balance(v_booking.id)), 'balances';
end $$;

-- 5. The booker paying for everyone: €50 credit on a €60 pitch → €50.00 +
-- €14.50 by card; €70 credit pays the €64.50 in full (card saved) and the
-- venue owes the €4.50 fee.
do $$
declare
  v_booker uuid := tests.create_user('r7a-all-booker@futty.test');
  v_rich uuid := tests.create_user('r7a-all-rich@futty.test');
  v_venue uuid := tests.create_venue(p_pitches => 2);
  v_booking public.venue_bookings;
  v_share public.booking_payment_shares;
  v_plan jsonb;
begin
  perform tests.set_price(v_venue, '5-a-side', 6000);
  perform tests.give_credit(v_booker, v_venue, 5000);
  v_booking := tests.booking_with_players(v_booker, v_venue, 'pay_all', 0, tests.cyprus_today() + 3, p_label => 'r7a-all');
  v_share := tests.player(v_booking.id, 0);
  perform tests.act_as_service_role();
  v_plan := public.plan_share_payment(v_share.id, v_booker, 'card', false, true);
  perform tests.act_as_postgres();
  assert v_plan @> jsonb_build_object('pitch_cents', 6000, 'credit_cents', 5000, 'credit_fee_cents', 0, 'fee_cents', 450,
                                      'amount_cents', 1450),
    format('€50.00 credit + €14.50 by card, got %s', v_plan);

  perform tests.give_credit(v_rich, v_venue, 7000);
  v_booking := tests.booking_with_players(v_rich, v_venue, 'pay_all', 0, tests.cyprus_today() + 3, '14:00', '15:00',
                                          p_label => 'r7a-all-rich');
  v_share := tests.player(v_booking.id, 0);
  perform tests.act_as_service_role();
  v_plan := public.plan_share_payment(v_share.id, v_rich, 'card', false, true);
  perform tests.act_as_postgres();
  assert v_plan @> jsonb_build_object('credit_cents', 6450, 'credit_fee_cents', 450, 'fee_cents', 0, 'amount_cents', 0,
                                      'needs_saved_card', true),
    format('€64.50 all from credit, got %s', v_plan);
  v_share := tests.r7a_pay_with_credit(v_share.id, 'seti_r7a_all');
  assert v_share.status = 'paid', 'paid';
  assert (select status from public.venue_bookings where id = v_booking.id) = 'confirmed', 'the booking is confirmed';
  assert (select sum(remaining_cents) from public.venue_credits where profile_id = v_rich) = 550, '€5.50 left';
  assert tests.r7a_owed(v_share.id) = 450, 'the venue owes the €4.50 fee';
  assert (select balanced from public.money_balance(v_booking.id)), 'balances';
end $$;

-- 6. A Premium player: €6.00 from credit, no fee, nothing owed.
do $$
declare
  v_booker uuid := tests.create_user('r7a-prem-booker@futty.test');
  v_player uuid := tests.create_user('r7a-prem-player@futty.test');
  v_venue uuid := tests.create_venue(p_pitches => 1);
  v_booking public.venue_bookings;
  v_share public.booking_payment_shares;
  v_plan jsonb;
begin
  perform tests.set_price(v_venue, '5-a-side', 6000);
  perform tests.make_premium(v_player);
  perform tests.give_credit(v_player, v_venue, 2000);
  v_booking := tests.booking_with_players(v_booker, v_venue, 'each_pays_own_spot', 0, tests.cyprus_today() + 3,
                                          p_label => 'r7a-prem');
  perform tests.pay_ago((tests.player(v_booking.id, 0)).id, 'pi_r7a_prem_0');
  v_share := tests.join_booking(v_booking.id, v_player);
  perform tests.act_as_service_role();
  v_plan := public.plan_share_payment(v_share.id, v_player, 'card', false, true);
  perform tests.act_as_postgres();
  assert v_plan @> jsonb_build_object('credit_cents', 600, 'credit_fee_cents', 0, 'fee_cents', 0, 'amount_cents', 0),
    format('€6.00 from credit, got %s', v_plan);
  v_share := tests.r7a_pay_with_credit(v_share.id, 'seti_r7a_prem');
  assert v_share.status = 'paid', 'paid';
  assert (select sum(remaining_cents) from public.venue_credits where profile_id = v_player) = 1400, '€14.00 left';
  assert tests.r7a_owed(v_share.id) = 0, 'no fee, nothing owed';
end $$;

-- 7. Undoing a credit payment: the fee part goes back with the pitch part
-- and the owed fee is cancelled, except when the money is kept.
do $$
declare
  v_owner uuid := tests.create_user('r7a-undo-owner@futty.test');
  v_booker uuid := tests.create_user('r7a-undo-booker@futty.test');
  v_free uuid := tests.create_user('r7a-undo-free@futty.test');
  v_middle uuid := tests.create_user('r7a-undo-middle@futty.test');
  v_late uuid := tests.create_user('r7a-undo-late@futty.test');
  v_venue_p uuid := tests.create_user('r7a-undo-venue@futty.test');
  v_venue uuid := tests.create_venue(p_owner => v_owner, p_pitches => 2);
  v_booking public.venue_bookings;
  v_late_booking public.venue_bookings;
  v_venue_booking public.venue_bookings;
  v_share public.booking_payment_shares;
  v_cancel jsonb;
  v_line public.booking_cancellation_lines;
  v_books record;
begin
  perform tests.set_price(v_venue, '5-a-side', 6000);
  perform tests.give_credit(v_free, v_venue, 2000);
  perform tests.give_credit(v_middle, v_venue, 2000);
  perform tests.give_credit(v_late, v_venue, 2000);
  perform tests.give_credit(v_venue_p, v_venue, 2000);
  v_booking := tests.booking_with_players(v_booker, v_venue, 'each_pays_own_spot', 0, tests.cyprus_today() + 3,
                                          p_label => 'r7a-undo');
  perform tests.pay_ago((tests.player(v_booking.id, 0)).id, 'pi_r7a_undo_0', interval '2 hours');

  -- Within the free hour: everything back, €20.00 again, nothing owed.
  v_share := tests.r7a_pay_with_credit((tests.join_booking(v_booking.id, v_free)).id, 'seti_r7a_free');
  assert tests.r7a_owed(v_share.id) = 45, 'owed while paid';
  perform tests.cancel(v_booking.id, 'my_spot', v_free);
  assert (select sum(remaining_cents) from public.venue_credits where profile_id = v_free) = 2000, 'all €6.45 back';
  assert tests.r7a_owed(v_share.id) = 0, 'the owed fee is cancelled';
  assert (select (amount_cents, venue_cents, futty_cents) from public.money_ledger
          where share_id = v_share.id and kind = 'venue_payable_cancelled') = (45, 45, -45), 'in the ledger';
  v_books := tests.share_books(v_share.id);
  assert (v_books.venue, v_books.futty, v_books.credit) = (0, 0, 0), format('nothing moved in the end: %s', v_books);

  -- Middle window: €1 kept from the credit, €5.45 back; the owed €0.45 is
  -- cancelled, so the venue owes Futty exactly €1 for the share.
  v_share := tests.r7a_pay_with_credit((tests.join_booking(v_booking.id, v_middle)).id, 'seti_r7a_middle',
                                       interval '2 hours');
  v_cancel := tests.cancel(v_booking.id, 'my_spot', v_middle);
  v_line := tests.line(v_cancel, v_share.id);
  assert v_line."window" = 'middle', format('middle window, got %s', v_line."window");
  assert (select sum(remaining_cents) from public.venue_credits where profile_id = v_middle) = 1900,
    '€5.45 back: €20.00 - €1.00';
  assert tests.r7a_owed(v_share.id) = 0, 'the owed fee is cancelled';
  v_books := tests.share_books(v_share.id);
  assert (v_books.venue, v_books.futty) = (-100, 100), format('the venue owes Futty exactly €1: %s', v_books);

  -- Less than 6 hours before kickoff: nothing comes back, the fee stays owed.
  v_late_booking := tests.booking_with_players(v_booker, v_venue, 'each_pays_own_spot', 0, tests.cyprus_today() + 3,
                                               '15:00', '16:00', p_label => 'r7a-undo-late');
  perform tests.pay_ago((tests.player(v_late_booking.id, 0)).id, 'pi_r7a_late_0', interval '2 hours');
  v_share := tests.r7a_pay_with_credit((tests.join_booking(v_late_booking.id, v_late)).id, 'seti_r7a_late',
                                       interval '2 hours');
  perform tests.set_kickoff(v_late_booking.id, now() + interval '3 hours');
  perform tests.cancel(v_late_booking.id, 'my_spot', v_late);
  assert (select sum(remaining_cents) from public.venue_credits where profile_id = v_late) = 1355, 'nothing back';
  assert tests.r7a_owed(v_share.id) = 45, 'the fee stays owed';
  assert (select balanced from public.money_balance(v_late_booking.id)), 'balances';

  -- The venue cancels and the player chooses credit: all €6.45 back, nothing owed.
  v_venue_booking := tests.booking_with_players(v_booker, v_venue, 'each_pays_own_spot', 0, tests.cyprus_today() + 4,
                                                p_label => 'r7a-undo-venue');
  perform tests.pay_ago((tests.player(v_venue_booking.id, 0)).id, 'pi_r7a_venue_0', interval '2 hours');
  v_share := tests.r7a_pay_with_credit((tests.join_booking(v_venue_booking.id, v_venue_p)).id, 'seti_r7a_venue',
                                       interval '2 hours');
  v_cancel := tests.cancel(v_venue_booking.id, 'venue', v_owner);
  v_line := tests.line(v_cancel, v_share.id);
  perform tests.act_as_service_role();
  perform public.choose_cancellation_refund(v_line.id, v_venue_p, 'credit');
  perform tests.act_as_postgres();
  assert (select sum(remaining_cents) from public.venue_credits where profile_id = v_venue_p) = 2000, 'all back';
  assert tests.r7a_owed(v_share.id) = 0, 'the owed fee is cancelled';
  assert (select balanced from public.money_balance(v_venue_booking.id)), 'balances';

  assert (select balanced from public.money_balance(v_booking.id)), 'the first booking balances';
end $$;

-- 8. The 15-minute release undoes a held €64.00 credit + €0.50 card payment for
-- everyone: the credit, fee part included, goes back and the owed €4.00 is cancelled.
-- Paying again owes it again.
do $$
declare
  v_booker uuid := tests.create_user('r7a-release-booker@futty.test');
  v_venue uuid := tests.create_venue(p_pitches => 1);
  v_booking public.venue_bookings;
  v_share public.booking_payment_shares;
begin
  perform tests.set_price(v_venue, '5-a-side', 6000);
  perform tests.give_credit(v_booker, v_venue, 6400);
  v_booking := tests.booking_with_players(v_booker, v_venue, 'pay_all', 0, tests.cyprus_today() + 3,
                                          p_label => 'r7a-release');
  v_share := tests.pay_ago((tests.player(v_booking.id, 0)).id, 'pi_r7a_release', interval '0', 'card', true);
  assert v_share.status = 'authorized' and v_share.credit_cents = 6400 and v_share.amount_cents = 50
         and v_share.credit_fee_cents = 400 and v_share.fee_cents = 50, format('held: %s', v_share);
  assert tests.r7a_owed(v_share.id) = 400, 'the venue owes €4.00 of the fee';

  update public.venue_bookings set created_at = now() - interval '10 minutes' where id = v_booking.id;
  perform tests.act_as_service_role();
  perform public.credit_release_started(v_share.id, 'pi_r7a_release');
  assert public.release_share_credit_reservation(v_share.id, 'pi_r7a_release', true), 'undone';
  perform tests.act_as_postgres();
  v_share := tests.player(v_booking.id, 0);
  assert v_share.status = 'pending' and v_share.credit_cents = 0 and v_share.credit_fee_cents = 0,
    format('unpaid again, priced without credit: %s', v_share);
  assert (select sum(remaining_cents) from public.venue_credits where profile_id = v_booker) = 6400, 'all back';
  assert tests.r7a_owed(v_share.id) = 0, 'the owed fee is cancelled';
  assert (select balanced from public.money_balance(v_booking.id)), 'balances';

  -- Paying again with credit owes the fee again, recorded once more.
  v_share := tests.pay_ago(v_share.id, 'pi_r7a_release_2', interval '0', 'card', true);
  assert v_share.status = 'authorized', 'held again';
  assert tests.r7a_owed(v_share.id) = 400, 'owed again';
  assert (select count(*) from public.money_ledger where share_id = v_share.id and kind = 'venue_payable') = 2,
    'two payables, one cancelled';
end $$;

-- 8b. Middle window, €5.95 credit + €0.50 card whose hold is never taken:
-- the €1 is kept from the credit, the rest goes back (nothing was owed for
-- the fee: the card covered it), and the venue owes Futty exactly €1 for
-- the share.
do $$
declare
  v_booker uuid := tests.create_user('r7a-nottaken-booker@futty.test');
  v_player uuid := tests.create_user('r7a-nottaken-player@futty.test');
  v_venue uuid := tests.create_venue(p_pitches => 1);
  v_booking public.venue_bookings;
  v_share public.booking_payment_shares;
  v_plan jsonb;
  v_cancel jsonb;
  v_line public.booking_cancellation_lines;
  v_books record;
begin
  perform tests.set_price(v_venue, '5-a-side', 6000);
  perform tests.give_credit(v_player, v_venue, 640);
  v_booking := tests.booking_with_players(v_booker, v_venue, 'each_pays_own_spot', 0, tests.cyprus_today() + 3,
                                          p_label => 'r7a-nottaken');
  perform tests.pay_ago((tests.player(v_booking.id, 0)).id, 'pi_r7a_nt_0', interval '2 hours');
  v_share := tests.join_booking(v_booking.id, v_player);
  v_plan := public.plan_share_payment(v_share.id, v_player, 'card', false, true);
  perform public.attach_share_intent(v_share.id, v_player, 'card', false, 'pi_r7a_nt',
    (v_plan ->> 'amount_cents')::integer, v_plan ->> 'capture_method', null, true);
  perform public.share_payment_held(v_share.id, 'pi_r7a_nt', 50, 'pm_r7a_nt', now() - interval '2 hours');
  assert tests.r7a_owed(v_share.id) = 0, 'nothing owed while held: the card covers the fee';

  v_cancel := tests.cancel(v_booking.id, 'my_spot', v_player);
  v_line := tests.line(v_cancel, v_share.id);
  assert v_line."window" = 'middle' and v_line.needs_capture, format('middle, the card part to take: %s', row_to_json(v_line));
  perform tests.act_as_service_role();
  assert public.cancellation_line_not_taken(v_line.id), 'the hold went before it was taken';
  perform tests.act_as_postgres();
  assert (select sum(remaining_cents) from public.venue_credits where profile_id = v_player) = 540,
    '€5.40 back: €5.95 less the €1 kept, plus the €0.45 never used';
  assert tests.r7a_owed(v_share.id) = 0, 'still nothing owed for the fee';
  v_books := tests.share_books(v_share.id);
  assert (v_books.venue, v_books.futty) = (-100, 100), format('the venue owes Futty exactly €1: %s', v_books);
  assert (select balanced from public.money_balance(v_booking.id)), 'balances';
end $$;

-- 9. A booking that expires unpaid: credit set aside but never spent goes
-- back, and nothing was ever owed.
do $$
declare
  v_booker uuid := tests.create_user('r7a-expire-booker@futty.test');
  v_venue uuid := tests.create_venue(p_pitches => 1);
  v_booking public.venue_bookings;
  v_share public.booking_payment_shares;
  v_plan jsonb;
begin
  perform tests.set_price(v_venue, '5-a-side', 6000);
  perform tests.give_credit(v_booker, v_venue, 5000);
  v_booking := tests.booking_with_players(v_booker, v_venue, 'pay_all', 0, tests.cyprus_today() + 3,
                                          p_label => 'r7a-expire');
  v_share := tests.player(v_booking.id, 0);
  v_plan := public.plan_share_payment(v_share.id, v_booker, 'card', false, true);
  perform public.attach_share_intent(v_share.id, v_booker, 'card', false, 'pi_r7a_expire',
    (v_plan ->> 'amount_cents')::integer, v_plan ->> 'capture_method', null, true);
  assert (select sum(remaining_cents) from public.venue_credits where profile_id = v_booker) = 0, 'set aside';
  update public.venue_bookings set created_at = now() - interval '1 hour' where id = v_booking.id;
  perform tests.act_as_service_role();
  assert public.expire_unpaid_booking(v_booking.id), 'expired';
  perform tests.act_as_postgres();
  assert (select sum(remaining_cents) from public.venue_credits where profile_id = v_booker) = 5000, 'back';
  assert not exists (select 1 from public.money_ledger where booking_id = v_booking.id
                     and kind in ('venue_payable', 'venue_payable_cancelled')), 'nothing owed, nothing cancelled';
end $$;

-- 10. A 5 v 5 → 6 v 6 switch gives €1.00 back to the credit that paid, but
-- the share still paid its fee: the owed €0.45 stays.
do $$
declare
  v_booker uuid := tests.create_user('r7a-switch-booker@futty.test');
  v_player uuid := tests.create_user('r7a-switch-player@futty.test');
  v_venue uuid := tests.create_venue(p_pitches => 1);
  v_booking public.venue_bookings;
  v_share public.booking_payment_shares;
begin
  perform tests.set_price(v_venue, '5-a-side', 6000);
  update public.venues set allows_6v6_on_5s = true where id = v_venue;
  perform tests.give_credit(v_player, v_venue, 2000);
  v_booking := tests.booking_with_players(v_booker, v_venue, 'each_pays_own_spot', 0, tests.cyprus_today() + 3,
                                          p_label => 'r7a-switch');
  perform tests.pay_ago((tests.player(v_booking.id, 0)).id, 'pi_r7a_switch_0', interval '2 hours');
  v_share := tests.r7a_pay_with_credit((tests.join_booking(v_booking.id, v_player)).id, 'seti_r7a_switch');
  perform tests.switch(v_booking.id, 6);
  assert (select sum(remaining_cents) from public.venue_credits where profile_id = v_player) = 1455,
    '€1.00 back to the credit';
  assert tests.r7a_owed(v_share.id) = 45, 'the fee stays owed';
  assert (select balanced from public.money_balance(v_booking.id)), 'balances';
end $$;

-- 11. The share's fee-from-credit can't be more than the credit, and goes
-- with it when a share is priced again without credit.
do $$
declare
  v_share uuid := tests.any_share();
begin
  assert tests.error_of(format('update public.booking_payment_shares set credit_cents = 10, credit_fee_cents = 20 where id = %L',
                               v_share)) like '%booking_payment_shares_credit_fee_check%',
    'never more than the credit';
  update public.booking_payment_shares set credit_cents = 100, credit_fee_cents = 20 where id = v_share;
  update public.booking_payment_shares set credit_cents = 0 where id = v_share;
  assert (select credit_fee_cents from public.booking_payment_shares where id = v_share) = 0, 'cleared with the credit';
end $$;

-- 12. The new functions are the server's own.
do $$
declare
  v_fn text;
begin
  foreach v_fn in array array[
    'public.rule_credit_min_card_cents()',
    'public.money_credit_payment(integer, integer, integer)',
    'public.credit_fee_owed_cents(uuid)',
    'public.credit_fee_payable(uuid)',
    'public.cancel_credit_fee_payable(uuid, text)',
    'public.share_credit_fee_follows_credit()'
  ] loop
    assert not has_function_privilege('anon', v_fn, 'execute'), v_fn || ': not anon';
    assert not has_function_privilege('authenticated', v_fn, 'execute'), v_fn || ': not authenticated';
  end loop;
  assert has_function_privilege('service_role', 'public.money_credit_payment(integer, integer, integer)', 'execute'),
    'service_role computes the split';
end $$;

select 'pay-r7a-credit-pays-fee: passed';

rollback;
