-- R6: my_booking_payments, what a player paid for one booking (docs/specs/
-- 13-payments-bookings.md, "Seeing your money (Payments)", "Short games,
-- top-ups and 6 v 6", "Credit pays the service fee; adding credit",
-- "Cancellations and refunds"), with spec 13's exact amounts. For every
-- booking, minus the sum of the caller's activity amounts that count
-- (my_payment_activity) is the booking's total_paid_cents.
begin;

-- Minus the sum of the activity's counted amounts on one booking, read the
-- way the app reads it (every page, as the caller).
create function tests.r6_activity_paid(p_booking uuid)
returns integer
language plpgsql
as $$
declare
  v_page jsonb;
  v_sum integer := 0;
  v_at timestamptz;
  v_id text;
begin
  loop
    v_page := public.my_payment_activity('all', v_at, v_id, 50);
    exit when jsonb_array_length(v_page) = 0;
    select v_sum - coalesce(sum((x ->> 'amount_cents')::integer), 0) into v_sum
    from jsonb_array_elements(v_page) x
    where (x ->> 'booking_id')::uuid = p_booking and (x ->> 'counts')::boolean;
    v_at := (v_page -> -1 ->> 'at')::timestamptz;
    v_id := v_page -> -1 ->> 'id';
  end loop;
  return v_sum;
end;
$$;

-- One line of a booking's payments.
create function tests.r6_line(p jsonb, p_kind text, p_method text default null)
returns jsonb
language sql
immutable
as $$
  select l from jsonb_array_elements(p -> 'lines') l
  where l ->> 'kind' = p_kind and (p_method is null or l ->> 'method' = p_method)
$$;

-- €6.45 share + €54.00 top-up = €60.45 (spec 13's own example: a 5 v 5
-- where only the booker played, 1 of 10).
do $$
declare
  v_booker uuid := tests.create_user('r6-short-booker@futty.test');
  v_venue uuid := tests.create_venue(p_pitches => 1);
  v_booking public.venue_bookings;
  v_start jsonb;
  p jsonb;
begin
  perform tests.set_price(v_venue, '5-a-side', 6000);
  v_booking := tests.booking_with_players(v_booker, v_venue, 'each_pays_own_spot', 0, tests.cyprus_today() + 3,
                                          p_label => 'r6-short');
  perform tests.pay_ago((tests.player(v_booking.id, 0)).id, 'pi_r6_short_0', interval '2 hours');
  perform tests.end_match(v_booking.id, interval '2 hours');
  v_start := public.start_collection(v_booking.id);

  -- The top-up is due but not yet taken: listed, not counted.
  perform tests.act_as(v_booker);
  p := public.my_booking_payments(v_booking.id);
  assert (p ->> 'total_paid_cents')::integer = 645, format('only the share counts yet, got %s', p);
  assert tests.r6_line(p, 'top_up') @> jsonb_build_object('amount_cents', 5400, 'status', 'pending',
           'counts_in_total', false, 'joined_players', 1, 'capacity', 10), format('the pending top-up, got %s', p);
  assert (p ->> 'short_game')::boolean, 'a short game';
  assert tests.r6_activity_paid(v_booking.id) = 645, 'the activity agrees';
  perform tests.act_as_postgres();

  perform tests.charge_top_ups((v_start ->> 'collection_id')::uuid);
  perform tests.act_as(v_booker);
  p := public.my_booking_payments(v_booking.id);
  assert p @> jsonb_build_object('booking_id', v_booking.id, 'venue_id', v_venue, 'format', '5-a-side',
                                 'booking_day', (select booking_day from public.venue_bookings where id = v_booking.id)),
    format('the booking, got %s', p);
  assert p ->> 'venue_name' like 'Test venue%', 'with the venue name';
  assert jsonb_array_length(p -> 'lines') = 2, format('two lines, got %s', p -> 'lines');
  assert p -> 'lines' -> 0 @> jsonb_build_object('kind', 'share', 'method', 'card', 'amount_cents', 645, 'status', 'paid',
                                                 'counts_in_total', true, 'sign', 1),
    format('first the share, by card, got %s', p -> 'lines' -> 0);
  assert p -> 'lines' -> 1 @> jsonb_build_object('kind', 'top_up', 'amount_cents', 5400, 'status', 'paid',
                                                 'counts_in_total', true, 'sign', 1, 'joined_players', 1, 'capacity', 10),
    format('then the top-up, 1 of 10 played, got %s', p -> 'lines' -> 1);
  assert (p ->> 'total_paid_cents')::integer = 6045, format('€6.45 + €54.00 = €60.45, got %s', p ->> 'total_paid_cents');
  assert tests.r6_activity_paid(v_booking.id) = 6045, 'minus the activity''s counted amounts is the total';
  perform tests.act_as_postgres();
end $$;

-- 4 v 4 on a 5 v 5: €7.95 each = €6.45 share + €1.50 top-up.
do $$
declare
  v_booker uuid := tests.create_user('r6-four-booker@futty.test');
  v_venue uuid := tests.create_venue(p_pitches => 1);
  v_booking public.venue_bookings;
  v_start jsonb;
  v_player uuid;
  p jsonb;
  i integer;
begin
  perform tests.set_price(v_venue, '5-a-side', 6000);
  v_booking := tests.booking_with_players(v_booker, v_venue, 'each_pays_own_spot', 7, tests.cyprus_today() + 3,
                                          p_label => 'r6-four');
  for i in 0 .. 7 loop
    perform tests.pay_ago((tests.player(v_booking.id, i)).id, 'pi_r6_four_' || i, interval '2 hours');
  end loop;
  perform tests.end_match(v_booking.id, interval '2 hours');
  v_start := public.start_collection(v_booking.id);
  perform tests.charge_top_ups((v_start ->> 'collection_id')::uuid);

  v_player := (tests.player(v_booking.id, 3)).profile_id;
  perform tests.act_as(v_player);
  p := public.my_booking_payments(v_booking.id);
  assert tests.r6_line(p, 'share', 'card') ->> 'amount_cents' = '645', 'the €6.45 share';
  assert tests.r6_line(p, 'top_up') @> jsonb_build_object('amount_cents', 150, 'joined_players', 8, 'capacity', 10),
    format('the €1.50 top-up, 8 of 10 played, got %s', p);
  assert (p ->> 'total_paid_cents')::integer = 795, format('€7.95 each, got %s', p ->> 'total_paid_cents');
  assert (p ->> 'short_game')::boolean, 'a short game';
  assert tests.r6_activity_paid(v_booking.id) = 795, 'the activity agrees';
  perform tests.act_as_postgres();
end $$;

-- Paid fully with credit by a non-Premium player: €6.45, the fee included
-- (fee_cents + credit_fee_cents); the activity shows credit_spent, never
-- share_card.
do $$
declare
  v_booker uuid := tests.create_user('r6-credit-booker@futty.test');
  v_player uuid := tests.create_user('r6-credit-player@futty.test');
  v_venue uuid := tests.create_venue(p_pitches => 1);
  v_booking public.venue_bookings;
  v_share public.booking_payment_shares;
  p jsonb;
  a jsonb;
begin
  perform tests.set_price(v_venue, '5-a-side', 6000);
  perform tests.give_credit(v_player, v_venue, 2000);
  v_booking := tests.booking_with_players(v_booker, v_venue, 'each_pays_own_spot', 0, tests.cyprus_today() + 3,
                                          p_label => 'r6-credit');
  perform tests.pay_ago((tests.player(v_booking.id, 0)).id, 'pi_r6_credit_0');
  v_share := tests.join_booking(v_booking.id, v_player);
  perform tests.act_as_service_role();
  perform public.plan_share_payment(v_share.id, v_player, 'card', false, true);
  perform tests.act_as_postgres();
  perform public.attach_share_setup(v_share.id, v_player, 'card', 'seti_r6_credit', null, true);
  perform public.share_card_saved(v_share.id, 'seti_r6_credit', 'pm_seti_r6_credit', now());
  v_share := tests.share_of(v_booking.id, v_player);
  assert v_share.status = 'paid' and v_share.credit_cents = 645 and v_share.fee_cents + v_share.credit_fee_cents = 45,
    format('paid with credit, the fee too: %s', row_to_json(v_share));

  perform tests.act_as(v_player);
  p := public.my_booking_payments(v_booking.id);
  assert jsonb_array_length(p -> 'lines') = 1
         and p -> 'lines' -> 0 @> jsonb_build_object('kind', 'share', 'method', 'credit', 'amount_cents', 645,
                                                     'counts_in_total', true),
    format('one line: €6.45 by credit, the €0.45 fee included, got %s', p -> 'lines');
  assert (p ->> 'total_paid_cents')::integer = 645, 'total €6.45';
  a := public.my_payment_activity();
  assert exists (select 1 from jsonb_array_elements(a) x
                 where x ->> 'kind' = 'credit_spent' and (x ->> 'amount_cents')::integer = -645
                   and (x ->> 'booking_id')::uuid = v_booking.id),
    format('the activity shows it as credit spent, got %s', a);
  assert not exists (select 1 from jsonb_array_elements(a) x
                     where x ->> 'kind' = 'share_card' and (x ->> 'booking_id')::uuid = v_booking.id),
    'and never as a card payment';
  assert tests.r6_activity_paid(v_booking.id) = 645, 'the activity agrees';
  perform tests.act_as_postgres();
end $$;

-- A split share: €5.00 credit + €1.45 card: two lines, two activity rows,
-- adding up to the share.
do $$
declare
  v_booker uuid := tests.create_user('r6-split-booker@futty.test');
  v_player uuid := tests.create_user('r6-split-player@futty.test');
  v_venue uuid := tests.create_venue(p_pitches => 1);
  v_booking public.venue_bookings;
  v_share public.booking_payment_shares;
  p jsonb;
  a jsonb;
begin
  perform tests.set_price(v_venue, '5-a-side', 6000);
  perform tests.give_credit(v_player, v_venue, 500);
  v_booking := tests.booking_with_players(v_booker, v_venue, 'each_pays_own_spot', 0, tests.cyprus_today() + 3,
                                          p_label => 'r6-split');
  perform tests.pay_ago((tests.player(v_booking.id, 0)).id, 'pi_r6_split_0');
  v_share := tests.join_booking(v_booking.id, v_player);
  v_share := tests.pay_ago(v_share.id, 'pi_r6_split_1', interval '2 hours', 'card', true);
  assert v_share.status = 'paid' and v_share.amount_cents = 145 and v_share.credit_cents = 500, 'taken: 145 + 500 credit';

  perform tests.act_as(v_player);
  p := public.my_booking_payments(v_booking.id);
  assert jsonb_array_length(p -> 'lines') = 2, format('two lines, got %s', p -> 'lines');
  assert (tests.r6_line(p, 'share', 'card') ->> 'amount_cents')::integer = 145, 'card €1.45';
  assert (tests.r6_line(p, 'share', 'credit') ->> 'amount_cents')::integer = 500, 'credit €5.00';
  assert (p ->> 'total_paid_cents')::integer = 645, 'the share, €6.45';
  a := public.my_payment_activity();
  assert (select count(*) from jsonb_array_elements(a) x where (x ->> 'booking_id')::uuid = v_booking.id) = 2,
    format('two activity rows, got %s', a);
  assert (select sum((x ->> 'amount_cents')::integer) from jsonb_array_elements(a) x
          where (x ->> 'booking_id')::uuid = v_booking.id and x ->> 'kind' in ('share_card', 'credit_spent')) = -645,
    'adding up to the share';
  assert tests.r6_activity_paid(v_booking.id) = 645, 'the activity agrees';
  perform tests.act_as_postgres();
end $$;

-- A middle-window cancellation: €4.45 paid, €3.45 back as credit, total
-- €1.00 (a €40 pitch: €4.00 + €0.45 fee; the €1 is kept).
do $$
declare
  v_booker uuid := tests.create_user('r6-middle-booker@futty.test');
  v_venue uuid := tests.create_venue(p_pitches => 1);
  v_booking public.venue_bookings;
  v_player public.booking_payment_shares;
  p jsonb;
begin
  perform tests.set_price(v_venue, '5-a-side', 4000);
  v_booking := tests.booking_with_players(v_booker, v_venue, 'each_pays_own_spot', 1, tests.cyprus_today() + 3,
                                          p_label => 'r6-middle');
  perform tests.pay_ago((tests.player(v_booking.id, 0)).id, 'pi_r6_middle_0', interval '2 hours');
  v_player := tests.pay_ago((tests.player(v_booking.id, 1)).id, 'pi_r6_middle_1', interval '2 hours');
  assert v_player.status = 'paid' and v_player.amount_cents = 445, '€4.45 taken';
  perform tests.cancel(v_booking.id, 'my_spot', v_player.profile_id);

  perform tests.act_as(v_player.profile_id);
  p := public.my_booking_payments(v_booking.id);
  assert p -> 'lines' -> 0 @> jsonb_build_object('kind', 'share', 'method', 'card', 'amount_cents', 445, 'sign', 1),
    format('€4.45 paid, got %s', p -> 'lines');
  assert tests.r6_line(p, 'credit_issued') @> jsonb_build_object('amount_cents', 345, 'sign', -1, 'counts_in_total', true),
    format('€3.45 back as credit, got %s', p -> 'lines');
  assert (p ->> 'total_paid_cents')::integer = 100, format('total €1.00, got %s', p ->> 'total_paid_cents');
  assert tests.r6_activity_paid(v_booking.id) = 100, 'the activity agrees';
  perform tests.act_as_postgres();
end $$;

-- Spec 13, "A debt settled at the venue": a €6.45 unpaid share became a
-- debt, and staff mark it settled (settle_debt): the player paid the venue in
-- person, so it counts, +€6.45 on the total, under Owed and not Card.
do $$
declare
  v_owner uuid := tests.create_user('r6-settle-owner@futty.test');
  v_booker uuid := tests.create_user('r6-settle-booker@futty.test');
  v_venue uuid := tests.create_venue(p_owner => v_owner, p_pitches => 1);
  v_booking public.venue_bookings;
  v_debt uuid;
  p jsonb;
  l jsonb;
  v_before integer;
begin
  perform tests.set_price(v_venue, '5-a-side', 6000);
  v_booking := tests.booking_with_players(v_booker, v_venue, 'each_pays_own_spot', 0, tests.cyprus_today() + 3,
                                          p_label => 'r6-settle');
  perform tests.pay_ago((tests.player(v_booking.id, 0)).id, 'pi_r6_settle_0', interval '2 hours');
  insert into public.venue_debts (profile_id, owed_to, venue_id, booking_id, amount_cents, venue_cents, futty_cents, reason)
  values (v_booker, 'venue', v_venue, v_booking.id, 645, 600, 45, 'unpaid_share') returning id into v_debt;

  perform tests.act_as(v_booker);
  p := public.my_booking_payments(v_booking.id);
  v_before := (p ->> 'total_paid_cents')::integer;
  assert v_before = 645, format('the share only while the debt is owed, got %s', v_before);
  l := tests.r6_line(p, 'debt');
  assert l @> '{"status": "owed", "counts_in_total": false, "amount_cents": 645}', format('owed, got %s', l);

  perform tests.act_as(v_owner);
  perform public.settle_debt(v_debt);

  perform tests.act_as(v_booker);
  p := public.my_booking_payments(v_booking.id);
  assert (p ->> 'total_paid_cents')::integer = v_before + 645,
    format('+€6.45 once paid at the venue: %s', p ->> 'total_paid_cents');
  assert (p ->> 'total_paid_cents')::integer = 1290, 'share €6.45 + debt €6.45 = €12.90';
  l := tests.r6_line(p, 'debt');
  assert l @> '{"status": "paid_at_venue", "method": "cash", "counts_in_total": true, "amount_cents": 645, "sign": 1}',
    format('paid at the venue, got %s', l);
  assert tests.r6_activity_paid(v_booking.id) = 1290, 'the activity agrees';
  assert exists (select 1 from jsonb_array_elements(public.my_payment_activity('owed', null, null, 50)) e
                 where e ->> 'id' = 'debt:' || v_debt and e ->> 'status' = 'paid_at_venue'), 'under Owed';
  assert not exists (select 1 from jsonb_array_elements(public.my_payment_activity('card', null, null, 50)) e
                     where e ->> 'id' = 'debt:' || v_debt), 'not under Card';
  perform tests.act_as_postgres();
end $$;

-- Someone else's booking is not_found; so is a booking that doesn't exist.
-- Signed out: not_authenticated; anon can't execute any of the three.
do $$
declare
  v_booker uuid := tests.create_user('r6-own-booker@futty.test');
  v_stranger uuid := tests.create_user('r6-own-stranger@futty.test');
  v_venue uuid := tests.create_venue(p_pitches => 1);
  v_booking public.venue_bookings;
begin
  perform tests.set_price(v_venue, '5-a-side', 6000);
  v_booking := tests.booking_with_players(v_booker, v_venue, 'each_pays_own_spot', 0, tests.cyprus_today() + 3,
                                          p_label => 'r6-own');
  perform tests.pay_ago((tests.player(v_booking.id, 0)).id, 'pi_r6_own_0', interval '2 hours');

  perform tests.act_as(v_stranger);
  assert tests.error_of(format('select public.my_booking_payments(%L)', v_booking.id)) = 'not_found',
    'another player''s booking is not_found';
  assert tests.error_of(format('select public.my_booking_payments(%L)', gen_random_uuid())) = 'not_found',
    'a booking that doesn''t exist is not_found';
  perform tests.act_as(v_booker);
  assert (public.my_booking_payments(v_booking.id) ->> 'total_paid_cents')::integer = 645, 'the booker sees theirs';

  perform tests.set_claims('authenticated', null);
  assert tests.error_of('select public.my_booking_payments(gen_random_uuid())') = 'not_authenticated', 'signed out';
  assert tests.error_of('select public.my_payment_activity()') = 'not_authenticated', 'signed out';
  assert tests.error_of('select public.my_payments_overview()') = 'not_authenticated', 'signed out';

  perform tests.act_as_anon();
  assert tests.error_of('select public.my_booking_payments(gen_random_uuid())') like 'permission denied%', 'anon';
  assert tests.error_of('select public.my_payment_activity()') like 'permission denied%', 'anon';
  assert tests.error_of('select public.my_payments_overview()') like 'permission denied%', 'anon';
  perform tests.act_as_postgres();

  assert not has_function_privilege('authenticated', 'public.payment_movements(uuid)', 'execute'),
    'the internal list is not callable from the app';
  assert not has_function_privilege('anon', 'public.payment_movements(uuid)', 'execute'), 'nor by anon';
end $$;

rollback;
