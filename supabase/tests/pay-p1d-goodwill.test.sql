-- P1d: the venue's goodwill refund for one player (docs/specs/13-payments-bookings.md,
-- "Venue cancellation policy", "Goodwill refund for one player", Panos 8
-- December; Panos's answers of 9 December). On a €60 5 v 5 at a venue on the
-- default 12-hour cutoff, after the cutoff:
--   1. a €6.45 card share: €6.00 back to the card, the venue gets €6.00
--      less, no venue payable, Futty keeps the €0.45 (€0.10 after Stripe's
--      €0.35); the other shares don't change; told once;
--   2. paid fully with credit: €6.00 back to the credit, Futty keeps €0.45;
--   3. €5.00 credit + €1.45 card: €1.00 to the card, €5.00 to the credit;
--   4. ticked cash: €6.00 handed back, the €0.45 card fee kept, no payable;
--   5. a player who cancelled late: €6.00 back; then the venue cancels: only
--      the €0.45 is left to give back, never the €6.00 twice;
--   6. what the dashboard reads (venue_goodwill_refund_options);
--   7. refused for non-staff, before the cutoff, after payout, the second
--      time, an unticked cash player, an old-policy booking, Losers pay and
--      La Rouleta (whole and half pitches only: Panos, 9 December);
--   8. a short game (9 of 10): the goodwill player pays no top-up, the
--      others their normal one, the venue gets his €6.66 less (Panos, 9
--      December).
-- Each money case checks that the booking balances.
begin;

-- A full 5 v 5 at a venue with an owner, new policy, everyone paid by card
-- two hours ago and taken except the players in p_skip (join order), then
-- kickoff in 2 hours: past the 12-hour cutoff (the caller pays p_skip first).
create or replace function tests.gw_booking(p_label text, p_skip integer[] default '{}', p_policy text default 'new')
returns public.venue_bookings
language plpgsql
as $$
declare
  v_owner uuid := tests.create_user(p_label || '-owner@futty.test');
  v_venue uuid := tests.create_venue(p_owner => v_owner, p_pitches => 1);
  v_booking public.venue_bookings;
  i integer;
begin
  update public.profiles set role = 'venue_owner' where id = v_owner;
  perform tests.set_price(v_venue, '5-a-side', 6000);
  v_booking := tests.booking_with_players(tests.create_user(p_label || '-booker@futty.test'), v_venue,
                                          'each_pays_own_spot', 9, tests.cyprus_today() + 3,
                                          p_label => p_label, p_policy => p_policy);
  for i in 0 .. 9 loop
    if not (i = any (p_skip)) then
      perform tests.pay_ago((tests.player(v_booking.id, i)).id, format('pi_%s_%s', p_label, i), interval '2 hours');
    end if;
  end loop;
  return v_booking;
end;
$$;

create or replace function tests.gw_owner(p_booking uuid)
returns uuid
language sql
stable
as $$
  select v.owner_profile_id from public.venue_bookings b join public.venues v on v.id = b.venue_id where b.id = p_booking;
$$;

-- "Refund this player", as the venue's owner.
create or replace function tests.gw_refund(p_share uuid)
returns jsonb
language plpgsql
as $$
declare
  v_result jsonb;
begin
  perform tests.act_as(tests.gw_owner((select booking_id from public.booking_payment_shares where id = p_share)));
  v_result := public.refund_player_goodwill(p_share);
  perform tests.act_as_postgres();
  return v_result;
end;
$$;

-- run-payment-jobs made every card refund due on the booking.
create or replace function tests.gw_card_refunds(p_booking uuid)
returns void
language plpgsql
as $$
declare
  v_due record;
begin
  perform tests.act_as_service_role();
  for v_due in select * from public.late_share_refunds_due() where booking_id = p_booking loop
    perform public.late_share_refund_done(v_due.refund_id, 're_' || replace(v_due.refund_id::text, '-', ''), v_due.amount_cents);
  end loop;
  perform tests.act_as_postgres();
end;
$$;

-- 1. A €6.45 card share: €6.00 back, the venue gets €6.00 less.
do $$
declare
  v_booking public.venue_bookings := tests.gw_booking('gw-card');
  v_share public.booking_payment_shares := tests.player(v_booking.id, 3);
  v_before integer;
  v_result jsonb;
  v_books record;
  v_others jsonb;
begin
  perform tests.set_kickoff(v_booking.id, now() + interval '2 hours');
  v_before := tests.venue_earned(v_booking.id);
  assert v_before = 6000, format('the venue had the pitch price, got %s', v_before);
  select jsonb_agg(row_to_json(s) order by s.id) into v_others
  from public.booking_payment_shares s where s.booking_id = v_booking.id and s.id <> v_share.id;

  v_result := tests.gw_refund(v_share.id);
  assert v_result @> jsonb_build_object('share_id', v_share.id, 'card_back_cents', 600, 'credit_back_cents', 0,
                                        'cash_back_cents', 0, 'total_cents', 600),
    format('600 back to the card, got %s', v_result);
  assert (select work from public.late_share_refunds where share_id = v_share.id) = 'pending', 'the card refund is due';
  assert (select stripe_intent_id from public.late_share_refunds_due() where share_id = v_share.id) = 'pi_gw-card_3',
    'on the share''s payment';
  perform tests.gw_card_refunds(v_booking.id);

  select * into v_books from tests.share_books(v_share.id);
  assert (v_books.venue, v_books.futty, v_books.stripe, v_books.refunded) = (0, 10, 35, 600),
    format('venue 0, Futty the 45 fee (10 after Stripe''s 35), refunded 600; got %s', row_to_json(v_books));
  assert (select reason from public.money_ledger where share_id = v_share.id and kind = 'refund') = 'goodwill_refund',
    'the refund carries its reason';
  assert tests.venue_earned(v_booking.id) = v_before - 600, 'the venue gets 600 less';
  assert not exists (select 1 from public.venue_payables where booking_id = v_booking.id), 'no venue payable';
  assert (select balanced from public.money_balance(v_booking.id)), 'the books balance';
  assert (select jsonb_agg(row_to_json(s) order by s.id) from public.booking_payment_shares s
          where s.booking_id = v_booking.id and s.id <> v_share.id) = v_others, 'the other shares don''t change';
  assert (tests.share_of(v_booking.id, v_share.profile_id)).status = 'paid', 'still in the game';
  assert (select sum(due_pitch_cents) from public.collection_amounts(v_booking.id)) = 6000
     and (select bool_and(due_pitch_cents = normal_pitch_cents) from public.collection_amounts(v_booking.id)),
    'nobody pays more at collection';

  assert tests.notified(v_share.profile_id, 'booking_goodwill_refund') = 1, 'told once';
  assert (select (data @> jsonb_build_object('words', 'values', 'variant', 'card', 'card_cents', 600, 'credit_cents', 0,
                                             'cash_cents', 0),
                  title, body)
          from public.notifications where profile_id = v_share.profile_id and type = 'booking_goodwill_refund')
       = (true, 'The venue refunded you'::text,
          format('%s refunded your spot: €6.00 back to your card.', (select name from public.venues where id = v_booking.venue_id))),
    'the notice''s values and English words';

  -- Once per share.
  assert tests.error_as(tests.gw_owner(v_booking.id), format('select public.refund_player_goodwill(%L)', v_share.id))
         = 'already_refunded', 'the second time is refused';
  assert tests.notified(v_share.profile_id, 'booking_goodwill_refund') = 1, 'still told once';
end $$;

-- 2. Paid fully with credit: €6.00 back to the credit, Futty keeps €0.45.
do $$
declare
  v_booking public.venue_bookings := tests.gw_booking('gw-credit', '{4}');
  v_share public.booking_payment_shares := tests.player(v_booking.id, 4);
  v_credit uuid;
  v_expires timestamptz;
  v_books record;
begin
  v_credit := tests.give_credit(v_share.profile_id, v_booking.venue_id, 645, interval '30 days');
  select expires_at into v_expires from public.venue_credits where id = v_credit;
  perform tests.act_as_service_role();
  perform public.plan_share_payment(v_share.id, v_share.profile_id, 'card', false, true);
  perform public.attach_share_setup(v_share.id, v_share.profile_id, 'card', 'seti_gw_credit', null, true);
  perform public.share_card_saved(v_share.id, 'seti_gw_credit', 'pm_gw_credit', now() - interval '2 hours');
  perform tests.act_as_postgres();
  perform tests.set_kickoff(v_booking.id, now() + interval '2 hours');

  assert tests.gw_refund(v_share.id) @> jsonb_build_object('card_back_cents', 0, 'credit_back_cents', 600), 'all to the credit';
  assert (select work from public.late_share_refunds where share_id = v_share.id) = 'done', 'nothing at Stripe';
  assert (select (remaining_cents, expires_at) from public.venue_credits where id = v_credit) = (600, v_expires),
    'the 600 is back on the same credit, its expiry kept';
  select * into v_books from tests.share_books(v_share.id);
  assert v_books.futty = 45, format('Futty keeps the 45 fee, got %s', row_to_json(v_books));
  assert (select data ->> 'variant' from public.notifications where profile_id = v_share.profile_id
          and type = 'booking_goodwill_refund') = 'credit', 'told: back to the credit';
  assert (select balanced from public.money_balance(v_booking.id)), 'the books balance';
end $$;

-- 3. €5.00 credit + €1.45 card: €1.00 to the card, €5.00 to the credit.
do $$
declare
  v_booking public.venue_bookings := tests.gw_booking('gw-mixed', '{5}');
  v_share public.booking_payment_shares := tests.player(v_booking.id, 5);
  v_credit uuid;
begin
  v_credit := tests.give_credit(v_share.profile_id, v_booking.venue_id, 500, interval '30 days');
  v_share := tests.pay_ago(v_share.id, 'pi_gw_mixed_5', interval '2 hours', 'card', true);
  assert (v_share.amount_cents, v_share.credit_cents) = (145, 500), '145 by card, 500 credit';
  perform tests.set_kickoff(v_booking.id, now() + interval '2 hours');
  assert tests.gw_refund(v_share.id) @> jsonb_build_object('card_back_cents', 100, 'credit_back_cents', 500,
                                                           'total_cents', 600),
    'the fee kept from the card part first: 100 to the card, 500 to the credit';
  assert (select remaining_cents from public.venue_credits where id = v_credit) = 500, 'the 500 is back';
  perform tests.gw_card_refunds(v_booking.id);
  assert (select amount_cents from public.money_ledger where share_id = v_share.id and kind = 'refund') = 100, 'refunded 100';
  assert (select data ->> 'variant' from public.notifications where profile_id = v_share.profile_id
          and type = 'booking_goodwill_refund') = 'card_credit', 'told of both';
  assert (select balanced from public.money_balance(v_booking.id)), 'the books balance';
end $$;

-- 4. Ticked cash: €6.00 handed back, the €0.45 card fee kept, no payable.
do $$
declare
  v_booking public.venue_bookings := tests.gw_booking('gw-cash', '{6,7}');
  v_cash public.booking_payment_shares := tests.player(v_booking.id, 6);
  v_unticked public.booking_payment_shares := tests.player(v_booking.id, 7);
begin
  v_cash := tests.pay_ago(v_cash.id, 'pi_gw_cash_6', interval '2 hours', 'cash');
  v_unticked := tests.pay_ago(v_unticked.id, 'pi_gw_cash_7', interval '2 hours', 'cash');
  perform tests.act_as(tests.gw_owner(v_booking.id));
  perform public.mark_cash_received(v_cash.id);
  perform tests.act_as_postgres();
  perform tests.set_kickoff(v_booking.id, now() + interval '2 hours');

  assert tests.gw_refund(v_cash.id) @> jsonb_build_object('card_back_cents', 0, 'cash_back_cents', 600), '600 in cash';
  assert (select (amount_cents, reason) from public.venue_cash_hand_backs where share_id = v_cash.id)
       = (600, 'goodwill'::text), 'staff see "Hand back €6.00 in cash"';
  assert not exists (select 1 from public.venue_payables where booking_id = v_booking.id), 'no venue payable';
  assert (select sum(venue_cents) from public.money_ledger where share_id = v_cash.id and kind = 'cash_received') = 0,
    'the venue no longer holds the cash';
  assert (select data ->> 'variant' from public.notifications where profile_id = v_cash.profile_id
          and type = 'booking_goodwill_refund') = 'cash', 'told to collect it in cash';
  assert tests.error_as(tests.gw_owner(v_booking.id), format('select public.refund_player_goodwill(%L)', v_unticked.id))
         = 'nothing_to_refund', 'an unticked cash player paid only the fee: nothing to give back';
  assert (select balanced from public.money_balance(v_booking.id)), 'the books balance';
end $$;

-- 5. A late canceller gets €6.00 back; then the venue cancels: only the
-- €0.45 is left, never the €6.00 twice.
do $$
declare
  v_booking public.venue_bookings := tests.gw_booking('gw-late');
  v_share public.booking_payment_shares := tests.player(v_booking.id, 8);
  v_quote jsonb;
begin
  perform tests.set_kickoff(v_booking.id, now() + interval '2 hours');
  perform tests.cancel(v_booking.id, 'my_spot', v_share.profile_id);
  assert (tests.share_of(v_booking.id, v_share.profile_id)).status = 'forfeited', 'a late cancel';
  assert tests.gw_refund(v_share.id) @> jsonb_build_object('card_back_cents', 600), '600 back';
  perform tests.gw_card_refunds(v_booking.id);
  assert (select balanced from public.money_balance(v_booking.id)), 'the books balance';

  v_quote := tests.plan(v_booking.id, 'venue', tests.gw_owner(v_booking.id));
  assert tests.quote_line(v_quote, v_share.id) @> jsonb_build_object('action', 'refund', 'value_cents', 45,
                                                                      'refund_cents', 45),
    format('the venue cancelling gives back what is left (45), got %s', tests.quote_line(v_quote, v_share.id));
end $$;

-- 6. What the dashboard reads.
do $$
declare
  v_booking public.venue_bookings := tests.gw_booking('gw-read', '{9}');
  v_mixed public.booking_payment_shares := tests.player(v_booking.id, 9);
  v_stranger uuid := tests.create_user('gw-read-stranger@futty.test');
  v_list jsonb;
begin
  perform tests.give_credit(v_mixed.profile_id, v_booking.venue_id, 500);
  v_mixed := tests.pay_ago(v_mixed.id, 'pi_gw_read_9', interval '2 hours', 'card', true);

  perform tests.act_as(tests.gw_owner(v_booking.id));
  assert public.venue_goodwill_refund_options(v_booking.id) = '[]'::jsonb, 'nothing before the cutoff';
  perform tests.act_as_postgres();
  perform tests.set_kickoff(v_booking.id, now() + interval '2 hours');
  perform tests.act_as(tests.gw_owner(v_booking.id));
  v_list := public.venue_goodwill_refund_options(v_booking.id);
  perform tests.act_as_postgres();
  assert jsonb_array_length(v_list) = 10, format('every paid player, got %s', v_list);
  assert (select l from jsonb_array_elements(v_list) l where l ->> 'share_id' = v_mixed.id::text)
         @> jsonb_build_object('card_back_cents', 100, 'credit_back_cents', 500, 'cash_back_cents', 0, 'total_cents', 600,
                               'cancelled', false),
    format('what each would get back, got %s', v_list);
  assert tests.error_as(v_stranger, format('select public.venue_goodwill_refund_options(%L)', v_booking.id))
         = 'not_venue_staff', 'staff only';
end $$;

-- 7. Refusals: non-staff, before the cutoff, after payout, an old-policy booking.
do $$
declare
  v_booking public.venue_bookings := tests.gw_booking('gw-no');
  v_old public.venue_bookings := tests.gw_booking('gw-no-old', p_policy => 'old');
  v_share public.booking_payment_shares := tests.player(v_booking.id, 1);
  v_stranger uuid := tests.create_user('gw-no-stranger@futty.test');
begin
  assert tests.error_as(v_share.profile_id, format('select public.refund_player_goodwill(%L)', v_share.id))
         = 'not_venue_staff', 'the player himself can''t';
  assert tests.error_as(v_stranger, format('select public.refund_player_goodwill(%L)', v_share.id))
         = 'not_venue_staff', 'nor anyone else';
  assert tests.error_as(tests.gw_owner(v_booking.id), format('select public.refund_player_goodwill(%L)', v_share.id))
         = 'before_cutoff', 'not before the cutoff';
  perform tests.set_kickoff(v_booking.id, now() + interval '11 hours 59 minutes');
  assert tests.error_as(tests.gw_owner(v_booking.id), format('select public.refund_player_goodwill(%L)', v_share.id)) is null,
    'from the cutoff on';
  delete from public.late_share_refunds where share_id = v_share.id;

  insert into public.venue_payouts (venue_id, booking_id, amount_cents, stripe_account_id)
  values (v_booking.venue_id, v_booking.id, 100, 'acct_gw');
  assert tests.error_as(tests.gw_owner(v_booking.id), format('select public.refund_player_goodwill(%L)',
                                                             (tests.player(v_booking.id, 2)).id))
         = 'paid_out', 'not once the booking is paid out (a pending payout counts)';

  perform tests.set_kickoff(v_old.id, now() + interval '2 hours');
  assert tests.error_as(tests.gw_owner(v_old.id), format('select public.refund_player_goodwill(%L)',
                                                         (tests.player(v_old.id, 1)).id))
         = 'old_policy', 'an old-policy booking keeps today''s rules';
  assert tests.error_as(null, format('select public.refund_player_goodwill(%L)', v_share.id)) = 'not_authenticated',
    'signed in only';
end $$;

-- 7b. Whole and half pitches only for now (Panos, 9 December): Losers pay
-- and La Rouleta are refused, and not offered on the dashboard.
do $$
declare
  v_lp public.venue_bookings := tests.gw_booking('gw-no-lp');
  v_lr public.venue_bookings := tests.gw_booking('gw-no-lr');
  v_booking public.venue_bookings;
begin
  update public.venue_bookings set losers_pay = true where id = v_lp.id;
  update public.venue_bookings set booking_kind = 'la_rouleta' where id = v_lr.id;
  foreach v_booking in array array[v_lp, v_lr] loop
    perform tests.set_kickoff(v_booking.id, now() + interval '2 hours');
    assert tests.error_as(tests.gw_owner(v_booking.id), format('select public.refund_player_goodwill(%L)',
                                                               (tests.player(v_booking.id, 1)).id))
           = 'goodwill_not_available', format('refused on %s', v_booking.id);
    perform tests.act_as(tests.gw_owner(v_booking.id));
    assert public.venue_goodwill_refund_options(v_booking.id) = '[]'::jsonb, 'nobody offered';
    perform tests.act_as_postgres();
  end loop;
  assert not exists (select 1 from public.late_share_refunds where booking_id in (v_lp.id, v_lr.id)), 'nothing given back';
end $$;

-- 8. A short game: 9 of 10, one of them given a goodwill refund and still
-- in the booking. He pays no top-up; the others pay their normal one (66,
-- the booker 72); the venue gets 6000 less his 666; the books balance.
do $$
declare
  v_owner uuid := tests.create_user('gw-short-owner@futty.test');
  v_venue uuid := tests.create_venue(p_owner => v_owner, p_pitches => 1);
  v_booking public.venue_bookings;
  v_share public.booking_payment_shares;
  v_start jsonb;
  v_item public.booking_collection_items;
  i integer;
begin
  update public.profiles set role = 'venue_owner' where id = v_owner;
  perform tests.set_price(v_venue, '5-a-side', 6000);
  v_booking := tests.booking_with_players(tests.create_user('gw-short-booker@futty.test'), v_venue,
                                          'each_pays_own_spot', 8, tests.cyprus_today() + 3,
                                          p_label => 'gw-short', p_policy => 'new');
  for i in 0 .. 8 loop
    perform tests.pay_ago((tests.player(v_booking.id, i)).id, 'pi_gw_short_' || i, interval '2 hours');
  end loop;
  v_share := tests.player(v_booking.id, 4);
  perform tests.set_kickoff(v_booking.id, now() + interval '2 hours');
  assert tests.gw_refund(v_share.id) @> jsonb_build_object('card_back_cents', 600), '600 back';
  perform tests.gw_card_refunds(v_booking.id);

  perform tests.end_match(v_booking.id);
  v_start := public.start_collection(v_booking.id);
  assert (select due_pitch_cents from public.collection_amounts(v_booking.id) where share_id = v_share.id) = 600,
    'his part is what he paid: no top-up';
  v_item := tests.item(v_booking.id, v_share.id);
  assert coalesce(v_item.amount_cents, 0) = 0, format('no top-up for him, got %s', row_to_json(v_item));
  assert (tests.item(v_booking.id, (tests.player(v_booking.id, 0)).id)).amount_cents = 72, 'the booker: 72, as normal';
  for i in 1 .. 8 loop
    if (tests.player(v_booking.id, i)).id <> v_share.id then
      assert (tests.item(v_booking.id, (tests.player(v_booking.id, i)).id)).amount_cents = 66,
        format('player %s: 66, as normal', i);
    end if;
  end loop;
  perform tests.charge_top_ups((v_start ->> 'collection_id')::uuid);
  assert public.settle_collection((v_start ->> 'collection_id')::uuid) ->> 'result' = 'done', 'collected';
  assert tests.venue_earned(v_booking.id) = 6000 - 666,
    format('the venue gets 6000 less his 666, got %s', tests.venue_earned(v_booking.id));
  assert (select balanced from public.money_balance(v_booking.id)), 'the books balance';
  assert not exists (select 1 from public.venue_debts d where d.booking_id = v_booking.id), 'nobody owes it';
end $$;

-- Staff call it; nobody else reaches the internals.
do $$
begin
  assert has_function_privilege('authenticated', 'public.refund_player_goodwill(uuid)', 'execute'), 'staff call it';
  assert has_function_privilege('authenticated', 'public.venue_goodwill_refund_options(uuid)', 'execute'), 'and read it';
  assert not has_function_privilege('anon', 'public.refund_player_goodwill(uuid)', 'execute'), 'not anon';
  assert not has_function_privilege('authenticated', 'public.late_share_refund_give(uuid, text, integer, uuid, uuid)', 'execute'),
    'internal';
  assert not has_function_privilege('authenticated', 'public.late_share_refund_done(uuid, text, integer)', 'execute'), 'internal';
  assert not has_function_privilege('authenticated', 'public.late_fill_refund(uuid)', 'execute'), 'internal';
  assert not has_function_privilege('authenticated', 'public.late_share_refunds_due()', 'execute'), 'internal';
  assert (select relrowsecurity from pg_class where oid = 'public.late_share_refunds'::regclass), 'RLS on';
end $$;

rollback;
