-- F1 (docs/specs/13-payments-bookings.md "Answered on 4 December (Panos):
-- fees"): the players' service fee is €0.45 per player however they pay,
-- and the venue pays Futty €0.05 for each player booked in the app, taken
-- from that booking's payout, only when the game goes ahead.
--   * app_rules: 45 / 45 / 45, Premium 0, venue_fee_per_player_cents 5.
--   * money_share: €0.45 in every mode.
--   * The venue's fee: recorded once per booking when its money is final,
--     before its transfer is built (a venue_payables row, reason
--     venue_app_fee, and a venue_payable ledger entry), at the rate the
--     booking stored when it was made.
begin;

-- Settles a booking's collection the way run-payment-jobs does: the
-- guarantee is released, or taken for what the collection says.
create function pg_temp.finish_collection(p_booking uuid)
returns jsonb
language plpgsql
as $$
declare
  v_start jsonb := public.start_collection(p_booking);
  v_settle jsonb;
  v_cents integer;
begin
  perform tests.charge_top_ups((v_start ->> 'collection_id')::uuid);
  v_settle := public.settle_collection((v_start ->> 'collection_id')::uuid);
  if v_settle ->> 'result' = 'guarantee' then
    v_cents := (v_settle ->> 'capture_cents')::integer;
    if v_cents > 0 then
      perform public.collection_guarantee_done((v_start ->> 'collection_id')::uuid, 'captured', v_cents, tests.stripe_fee(v_cents));
    else
      perform public.collection_guarantee_done((v_start ->> 'collection_id')::uuid, 'released', 0, 0);
    end if;
  end if;
  return v_settle;
end;
$$;

-- The rules: 45 / 45 / 45 with the venue's 5, and the same column defaults.
do $$
declare
  v_rules public.app_rules;
begin
  select * into v_rules from public.app_rules;
  assert v_rules.fee_each_pays_cents = 45 and v_rules.fee_pay_all_cents = 45 and v_rules.gipedo_fee_cents = 45
         and v_rules.fee_premium_cents = 0 and v_rules.venue_fee_per_player_cents = 5,
    format('45 / 45 / 45, Premium 0, venue 5, got %s', row_to_json(v_rules));
  assert (select string_agg(column_name || '=' || column_default, ',' order by column_name)
          from information_schema.columns
          where table_schema = 'public' and table_name = 'app_rules'
            and column_name in ('fee_each_pays_cents', 'fee_pay_all_cents', 'gipedo_fee_cents', 'venue_fee_per_player_cents'))
         = 'fee_each_pays_cents=45,fee_pay_all_cents=45,gipedo_fee_cents=45,venue_fee_per_player_cents=5',
    'the column defaults too';
  assert tests.error_of('update public.app_rules set venue_fee_per_player_cents = 101') like '%violates check constraint%',
    'at most 100';
  assert tests.error_of('update public.app_rules set venue_fee_per_player_cents = -1') like '%violates check constraint%',
    'at least 0';
end $$;

-- A change to the venue's rate is kept in app_rules_history like any rule.
do $$
begin
  update public.app_rules set venue_fee_per_player_cents = 6;
  assert (select (old_rules ->> 'venue_fee_per_player_cents')::integer = 5
                 and (new_rules ->> 'venue_fee_per_player_cents')::integer = 6
          from public.app_rules_history order by id desc limit 1), 'kept with what it was before';
  update public.app_rules set venue_fee_per_player_cents = 5;
end $$;

-- money_share: €0.45 a player in every mode; a Premium player's own spot has none.
do $$
declare
  v record;
begin
  select * into v from public.money_share(4000, 10, 'each_pays_responsible', false, false, 'card');
  assert v.pitch_cents = 400 and v.fee_cents = 45 and v.card_cents = 445, format('pay for myself 445, got %s', row_to_json(v));
  select * into v from public.money_share(4000, 10, 'each_pays_own_spot', false, false, 'card');
  assert v.fee_cents = 45 and v.card_cents = 445, format('just my spot 445, got %s', row_to_json(v));
  select * into v from public.money_share(4000, 10, 'each_pays_responsible', false, false, 'cash');
  assert v.card_cents = 45 and v.cash_cents = 400, format('cash: 45 by card, 400 cash, got %s', row_to_json(v));
  select * into v from public.money_share(4000, 10, 'pay_all', true, false, 'card');
  assert v.fee_cents = 450 and v.card_cents = 4450, format('pay for everyone 4450, got %s', row_to_json(v));
  select * into v from public.money_share(4000, 10, 'pay_all', true, true, 'card');
  assert v.card_cents = 4405, format('a Premium booker 4405, got %s', row_to_json(v));
  select * into v from public.money_share(4000, 10, 'gipedo_pano', true, false, 'card');
  assert v.card_cents = 4450, format('Losers pay hold 4450, got %s', row_to_json(v));
  select * into v from public.money_share(4000, 10, 'each_pays_responsible', false, true, 'card');
  assert v.fee_cents = 0 and v.card_cents = 400, format('Premium, own spot: 400, got %s', row_to_json(v));
end $$;

-- A booking stores the venue's rate when it's made; the app can't set it.
do $$
declare
  v_venue uuid := tests.create_venue(p_pitches => 1);
  v_booking public.venue_bookings;
begin
  perform tests.set_price(v_venue, '5-a-side', 4000);
  v_booking := tests.booking_with_players(tests.create_user('f1-store-booker@futty.test'), v_venue,
                                          'each_pays_responsible', 0, tests.cyprus_today() + 3, p_label => 'f1-store');
  assert v_booking.venue_fee_per_player_cents = 5 and v_booking.service_fee_cents_per_player = 45,
    format('stored 5 and 45, got %s / %s', v_booking.venue_fee_per_player_cents, v_booking.service_fee_cents_per_player);
  update public.app_rules set venue_fee_per_player_cents = 7;
  assert (select venue_fee_per_player_cents from public.venue_bookings where id = v_booking.id) = 5,
    'a booking keeps the rate it was made with';
  update public.app_rules set venue_fee_per_player_cents = 5;
end $$;

-- A €40 whole pitch, each pays, 10 card players: the venue's payout is
-- €39.50, the €0.50 recorded once as a venue_app_fee and in the ledger.
do $$
declare
  v_venue uuid := tests.create_venue(p_pitches => 1);
  v_booking public.venue_bookings;
  v_start jsonb;
  v_payable public.venue_payables;
  v_entry public.money_ledger;
  i integer;
begin
  perform tests.set_price(v_venue, '5-a-side', 4000);
  perform tests.connect_venue(v_venue);
  v_booking := tests.booking_with_players(tests.create_user('f1-card-booker@futty.test'), v_venue,
                                          'each_pays_responsible', 9, tests.cyprus_today() + 3, p_label => 'f1-card');
  for i in 0 .. 9 loop
    perform tests.pay_ago((tests.player(v_booking.id, i)).id, 'pi_f1card_' || i, interval '2 hours');
  end loop;
  assert (tests.player(v_booking.id, 3)).amount_cents = 445, 'each pays €4.45';
  perform tests.hold_guarantee(v_booking.id, 'pi_f1card_guarantee');
  assert tests.run_payouts() = 0, 'nothing before the match';
  assert not exists (select 1 from public.venue_payables where booking_id = v_booking.id), 'no fee before the money is final';
  perform tests.end_match(v_booking.id);
  perform pg_temp.finish_collection(v_booking.id);

  assert tests.run_payouts() = 1, 'one transfer';
  assert tests.payout_amounts(v_venue) = array[3950], format('€39.50, got %s', tests.payout_amounts(v_venue));
  select * into v_payable from public.venue_payables where booking_id = v_booking.id and reason = 'venue_app_fee';
  assert v_payable.amount_cents = 50 and v_payable.players = 10 and v_payable.per_player_cents = 5
         and v_payable.venue_id = v_venue and v_payable.settled_at is not null,
    format('10 players × 5 = 50, settled by the payout, got %s', row_to_json(v_payable));
  select * into v_entry from public.money_ledger where booking_id = v_booking.id and kind = 'venue_payable';
  assert v_entry.amount_cents = 50 and v_entry.venue_cents = -50 and v_entry.futty_cents = 50 and v_entry.reason = 'venue_app_fee',
    format('the ledger: venue -50, Futty +50, got %s', row_to_json(v_entry));
  assert (select balanced from public.money_balance(v_booking.id)), 'the books balance';
  assert tests.transferred(v_booking.id) = tests.venue_earned(v_booking.id), 'the transfer is the ledger';

  -- Running again records nothing more.
  assert tests.run_payouts() = 0, 'never twice';
  assert (select count(*) from public.venue_payables where booking_id = v_booking.id) = 1, 'one row';
  assert (select count(*) from public.money_ledger where booking_id = v_booking.id and kind = 'venue_payable') = 1, 'one entry';
  assert public.record_venue_app_fee(v_booking.id) = 0, 'recording again records nothing';
  perform public.reconcile_money();
  assert not exists (select 1 from public.admin_alerts where booking_id = v_booking.id and resolved_at is null),
    'reconcile_money finds nothing';
end $$;

-- 7 by card and 3 in cash (ticked): €0.35. The cash never counts.
do $$
declare
  v_owner uuid := tests.create_user('f1-mixed-owner@futty.test');
  v_venue uuid := tests.create_venue(p_owner => v_owner, p_pitches => 1);
  v_booking public.venue_bookings;
  v_start jsonb;
  i integer;
begin
  perform tests.set_price(v_venue, '5-a-side', 4000);
  perform tests.connect_venue(v_venue);
  v_booking := tests.booking_with_players(tests.create_user('f1-mixed-booker@futty.test'), v_venue,
                                          'each_pays_responsible', 9, tests.cyprus_today() + 3, p_label => 'f1-mixed');
  for i in 0 .. 9 loop
    perform tests.pay_ago((tests.player(v_booking.id, i)).id, 'pi_f1mixed_' || i, interval '2 hours',
                          case when i >= 7 then 'cash' else 'card' end);
  end loop;
  assert (tests.player(v_booking.id, 8)).amount_cents = 45, 'a cash player pays €0.45 by card';
  perform tests.hold_guarantee(v_booking.id, 'pi_f1mixed_guarantee');
  perform tests.act_as(v_owner);
  for i in 7 .. 9 loop
    perform public.mark_cash_received((tests.player(v_booking.id, i)).id);
  end loop;
  perform tests.act_as_postgres();
  perform tests.end_match(v_booking.id);
  perform pg_temp.finish_collection(v_booking.id);
  assert tests.run_payouts() = 1, 'one transfer';
  assert (select amount_cents = 35 and players = 7 from public.venue_payables
          where booking_id = v_booking.id and reason = 'venue_app_fee'), '7 card players: €0.35';
  assert tests.payout_amounts(v_venue) = array[2765], format('7 × 400 - 35 = 2765, got %s', tests.payout_amounts(v_venue));
end $$;

-- All cash, unticked, taken from the booker's guarantee: no fee ("for
-- cash, don't take money from the venue").
do $$
declare
  v_venue uuid := tests.create_venue(p_pitches => 1);
  v_booking public.venue_bookings;
  v_start jsonb;
  v_settle jsonb;
  i integer;
begin
  perform tests.set_price(v_venue, '5-a-side', 4000);
  perform tests.connect_venue(v_venue);
  v_booking := tests.booking_with_players(tests.create_user('f1-cash-booker@futty.test'), v_venue,
                                          'each_pays_responsible', 9, tests.cyprus_today() + 3, p_label => 'f1-cash');
  for i in 0 .. 9 loop
    perform tests.pay_ago((tests.player(v_booking.id, i)).id, 'pi_f1cash_' || i, interval '2 hours', 'cash');
  end loop;
  perform tests.hold_guarantee(v_booking.id, 'pi_f1cash_guarantee');
  perform tests.end_match(v_booking.id);
  perform pg_temp.finish_collection(v_booking.id);
  perform tests.run_payouts();
  assert public.venue_app_fee_players(v_booking) = 0, 'no player counts';
  assert not exists (select 1 from public.venue_payables where booking_id = v_booking.id and reason = 'venue_app_fee'),
    'no fee, not even on the unpaid cash taken from the guarantee';
end $$;

-- An unpaid card spot covered by the guarantee counts; a player who
-- dropped out with credit doesn't; a Premium player does.
do $$
declare
  v_venue uuid := tests.create_venue(p_pitches => 1);
  v_booking public.venue_bookings;
  v_leaver public.booking_payment_shares;
  v_start jsonb;
  v_settle jsonb;
  i integer;
begin
  perform tests.set_price(v_venue, '5-a-side', 4000);
  perform tests.connect_venue(v_venue);
  v_booking := tests.booking_with_players(tests.create_user('f1-guar-booker@futty.test'), v_venue,
                                          'each_pays_responsible', 9, tests.cyprus_today() + 3, p_label => 'f1-guar');
  perform tests.make_premium((tests.player(v_booking.id, 1)).profile_id);
  -- Players 0-7 pay (player 1 is Premium, no fee); player 8 never pays; player 9 pays, then leaves with credit.
  for i in 0 .. 7 loop
    perform tests.pay_ago((tests.player(v_booking.id, i)).id, 'pi_f1guar_' || i, interval '2 hours');
  end loop;
  v_leaver := tests.pay_ago((tests.player(v_booking.id, 9)).id, 'pi_f1guar_9', interval '2 hours');
  perform tests.cancel(v_booking.id, 'my_spot', v_leaver.profile_id);
  assert (select status from public.booking_payment_shares where id = v_leaver.id) = 'credited', 'left with credit';
  perform tests.hold_guarantee(v_booking.id, 'pi_f1guar_guarantee');
  perform tests.end_match(v_booking.id);
  v_settle := pg_temp.finish_collection(v_booking.id);
  assert (v_settle ->> 'capture_cents')::integer > 0, format('the guarantee covers the unpaid spot, got %s', v_settle);
  assert tests.run_payouts() = 1, 'one transfer';
  assert (select amount_cents = 45 and players = 9 from public.venue_payables
          where booking_id = v_booking.id and reason = 'venue_app_fee'),
    '9: 8 who paid (the Premium player too) and the unpaid spot; not the one who left with credit';
  assert tests.transferred(v_booking.id) = tests.venue_earned(v_booking.id), 'the ledger';
end $$;

-- Pay for everyone: the 10 spots the booker paid for, however many joined.
do $$
declare
  v_venue uuid := tests.create_venue(p_pitches => 1);
  v_booking public.venue_bookings;
begin
  perform tests.set_price(v_venue, '5-a-side', 4000);
  perform tests.connect_venue(v_venue);
  v_booking := tests.booking_with_players(tests.create_user('f1-all-booker@futty.test'), v_venue,
                                          'pay_all', 2, tests.cyprus_today() + 3, p_label => 'f1-all');
  perform tests.pay_ago((tests.player(v_booking.id, 0)).id, 'pi_f1all', interval '2 hours');
  assert (tests.player(v_booking.id, 0)).amount_cents = 4450, 'the booker pays €44.50';
  perform tests.end_match(v_booking.id);
  assert tests.run_payouts() = 1, 'one transfer';
  assert tests.payout_amounts(v_venue) = array[3950], format('€39.50, got %s', tests.payout_amounts(v_venue));
  assert (select players from public.venue_payables where booking_id = v_booking.id and reason = 'venue_app_fee') = 10,
    'all 10 spots';
end $$;

-- A cancelled booking: no fee, no venue_payables row.
do $$
declare
  v_venue uuid := tests.create_venue(p_pitches => 1);
  v_booking public.venue_bookings;
  v_booker public.booking_payment_shares;
begin
  perform tests.set_price(v_venue, '5-a-side', 4000);
  perform tests.connect_venue(v_venue);
  v_booking := tests.booking_with_players(tests.create_user('f1-cancel-booker@futty.test'), v_venue,
                                          'pay_all', 0, tests.cyprus_today() + 3, p_label => 'f1-cancel');
  v_booker := tests.pay_ago((tests.player(v_booking.id, 0)).id, 'pi_f1cancel', interval '2 hours');
  perform tests.cancel(v_booking.id, 'whole_team', v_booker.profile_id);
  perform tests.run_payouts();
  assert (select status from public.venue_bookings where id = v_booking.id) = 'cancelled', 'cancelled';
  assert public.venue_app_fee_players((select b from public.venue_bookings b where b.id = v_booking.id)) = 0, 'nobody counts';
  assert not exists (select 1 from public.venue_payables where booking_id = v_booking.id and reason = 'venue_app_fee'), 'no row';
end $$;

-- A booking made before the change stored 0: it never pays the fee.
do $$
declare
  v_venue uuid := tests.create_venue(p_pitches => 1);
  v_booking public.venue_bookings;
begin
  perform tests.set_price(v_venue, '5-a-side', 4000);
  perform tests.connect_venue(v_venue);
  v_booking := tests.booking_with_players(tests.create_user('f1-old-booker@futty.test'), v_venue,
                                          'pay_all', 0, tests.cyprus_today() + 3, p_label => 'f1-old');
  update public.venue_bookings set venue_fee_per_player_cents = 0 where id = v_booking.id;
  perform tests.pay_ago((tests.player(v_booking.id, 0)).id, 'pi_f1old', interval '2 hours');
  perform tests.end_match(v_booking.id);
  assert tests.run_payouts() = 1, 'one transfer';
  assert tests.payout_amounts(v_venue) = array[4000], format('the full €40.00, got %s', tests.payout_amounts(v_venue));
  assert not exists (select 1 from public.venue_payables where booking_id = v_booking.id), 'no fee';
end $$;

-- Only service_role can record the fee or count it.
do $$
declare
  v_user uuid := tests.create_user('f1-sneaky@futty.test');
begin
  perform tests.act_as(v_user);
  assert tests.error_of(format('select public.record_venue_app_fee(%L)', gen_random_uuid())) like '%permission denied%',
    'not a player';
  perform tests.act_as_anon();
  assert tests.error_of(format('select public.record_venue_app_fee(%L)', gen_random_uuid())) like '%permission denied%',
    'not anon';
  perform tests.act_as_postgres();
  assert not has_function_privilege('authenticated', 'public.record_venue_app_fee(uuid)', 'execute'), 'authenticated: no';
  assert not has_function_privilege('anon', 'public.record_venue_app_fee(uuid)', 'execute'), 'anon: no';
  assert not has_function_privilege('authenticated', 'public.venue_app_fee_players(public.venue_bookings)', 'execute'),
    'the count is internal too';
  assert has_function_privilege('service_role', 'public.record_venue_app_fee(uuid)', 'execute'), 'service_role: yes';
end $$;

rollback;
