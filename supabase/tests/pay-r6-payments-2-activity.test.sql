-- R6: my_payment_activity, one list of every money movement of the caller
-- (docs/specs/13-payments-bookings.md, "Seeing your money (Payments)"):
-- each kind, newest first, paged by (at, id), and the four filters. Only
-- the caller's own movements; cash at the venue and shares still waiting
-- for payment are not listed.
begin;

do $$
declare
  v_me uuid := tests.create_user('r6-act-me@futty.test');
  v_other uuid := tests.create_user('r6-act-other@futty.test');
  v_venue uuid := tests.create_venue(p_pitches => 3);
  v_held public.venue_bookings;
  v_paid public.venue_bookings;
  v_credit_booking public.venue_bookings;
  v_short public.venue_bookings;
  v_guarantee_booking public.venue_bookings;
  v_pending public.venue_bookings;
  v_share public.booking_payment_shares;
  v_guarantee public.booking_guarantees;
  v_start jsonb;
  v_cancellation uuid;
  v_switch_credit uuid;
  v_debt_owed uuid;
  v_debt_paid uuid;
  v_debt_venue uuid;
  a jsonb;
  x jsonb;
  v_page jsonb;
  v_all jsonb := '[]'::jsonb;
  v_at timestamptz;
  v_id text;
  v_pages integer := 0;
begin
  perform tests.set_price(v_venue, '5-a-side', 6000);

  -- share_card, held: paid now, still in its free hour.
  v_held := tests.booking_with_players(v_me, v_venue, 'each_pays_own_spot', 0, tests.cyprus_today() + 3, '10:00', '11:00',
                                       p_label => 'r6-act-held');
  perform tests.pay_ago((tests.player(v_held.id, 0)).id, 'pi_r6_act_held');
  -- share_card, taken.
  v_paid := tests.booking_with_players(v_me, v_venue, 'each_pays_own_spot', 0, tests.cyprus_today() + 4, '10:00', '11:00',
                                       p_label => 'r6-act-paid');
  v_share := tests.pay_ago((tests.player(v_paid.id, 0)).id, 'pi_r6_act_paid', interval '2 hours');
  assert v_share.status = 'paid', 'taken';
  -- cash_card: a cash part paid by card in the app after the match.
  insert into public.money_ledger (booking_id, share_id, kind, amount_cents, stripe_intent_id, stripe_id,
                                   venue_cents, futty_cents, stripe_fee_cents, reason)
  values (v_paid.id, v_share.id, 'capture', 600, 'pi_r6_act_cash', 'pi_r6_act_cash', 600, -34, 34, 'cash_paid_by_card');
  -- Cash ticked at the venue: only on a booking's payments, not here.
  insert into public.money_ledger (booking_id, share_id, kind, amount_cents, ref, venue_cents, reason)
  values (v_paid.id, v_share.id, 'cash_received', 500, 'cash:r6-act', 500, 'cash_received');

  -- credit_spent then credit_returned: €5.00 credit + card, cancelled in the free hour.
  perform tests.give_credit(v_me, v_venue, 500);
  v_credit_booking := tests.booking_with_players(v_other, v_venue, 'each_pays_own_spot', 0, tests.cyprus_today() + 5,
                                                 '10:00', '11:00', p_label => 'r6-act-credit');
  perform tests.pay_ago((tests.player(v_credit_booking.id, 0)).id, 'pi_r6_act_other');
  v_share := tests.join_booking(v_credit_booking.id, v_me);
  perform tests.pay_ago(v_share.id, 'pi_r6_act_credit', interval '0', 'card', true);
  perform tests.cancel(v_credit_booking.id, 'my_spot', v_me);

  -- credit_issued from a 5 v 5 -> 6 v 6 switch, and credit_expired.
  insert into public.venue_credits (profile_id, venue_id, amount_cents, remaining_cents, source, source_booking_id,
                                    issued_at, expires_at)
  values (v_me, v_venue, 100, 100, 'format_switch', v_paid.id, now() - interval '1 day', now() + interval '12 months')
  returning id into v_switch_credit;
  perform tests.give_credit(v_me, v_venue, 300, interval '13 months');
  perform public.expire_venue_credits();

  -- top_up: only the caller played their 5 v 5.
  v_short := tests.booking_with_players(v_me, v_venue, 'each_pays_own_spot', 0, tests.cyprus_today() + 3, '15:00', '16:00',
                                        p_label => 'r6-act-short');
  perform tests.pay_ago((tests.player(v_short.id, 0)).id, 'pi_r6_act_short', interval '2 hours');
  perform tests.end_match(v_short.id, interval '2 hours');
  v_start := public.start_collection(v_short.id);
  perform tests.charge_top_ups((v_start ->> 'collection_id')::uuid);

  -- unpaid_spots, losers_pay and a refund, on the caller's own guarantee.
  v_guarantee_booking := tests.booking_with_players(v_me, v_venue, 'each_pays_responsible', 0, tests.cyprus_today() + 6,
                                                    '10:00', '11:00', p_label => 'r6-act-guarantee');
  v_guarantee := tests.hold_guarantee(v_guarantee_booking.id, 'pi_r6_act_guarantee');
  insert into public.money_ledger (booking_id, guarantee_id, kind, amount_cents, stripe_intent_id, stripe_id,
                                   venue_cents, futty_cents, stripe_fee_cents, reason)
  values (v_guarantee_booking.id, v_guarantee.id, 'capture', 1200, 'pi_r6_act_guarantee', 'pi_r6_act_guarantee',
          1200, -43, 43, 'collection_guarantee'),
         (v_guarantee_booking.id, v_guarantee.id, 'capture', 3000, 'pi_r6_act_lp', 'pi_r6_act_lp',
          3000, -70, 70, 'losers_pay_lost');
  insert into public.money_ledger (booking_id, kind, amount_cents, stripe_intent_id, stripe_id, venue_cents, reason)
  values (v_guarantee_booking.id, 'refund', 200, 'pi_r6_act_guarantee', 're_r6_act', -200, 'refused');
  -- Someone else's refund on an intent that isn't the caller's: not listed.
  insert into public.money_ledger (booking_id, kind, amount_cents, stripe_intent_id, stripe_id, venue_cents, reason)
  values (v_guarantee_booking.id, 'refund', 300, 'pi_r6_act_other', 're_r6_act_other', -300, 'refused');

  -- A share still waiting for payment: not listed (the owed banner has it).
  v_pending := tests.booking_with_players(v_me, v_venue, 'each_pays_own_spot', 0, tests.cyprus_today() + 2, '10:00', '11:00',
                                          p_label => 'r6-act-pending');

  -- debt: owed, paid by card, settled by the venue.
  insert into public.venue_debts (profile_id, owed_to, venue_id, booking_id, amount_cents, venue_cents, futty_cents, reason)
  values (v_me, 'venue', v_venue, v_short.id, 680, 600, 80, 'unpaid_share') returning id into v_debt_owed;
  insert into public.venue_debts (profile_id, owed_to, venue_id, booking_id, amount_cents, venue_cents, futty_cents, reason,
                                  settled_at, settled_by, paid_intent_id)
  values (v_me, 'venue', v_venue, v_short.id, 150, 150, 0, 'top_up_failed', now(), 'payment', 'pi_r6_act_debt')
  returning id into v_debt_paid;
  insert into public.venue_debts (profile_id, owed_to, venue_id, booking_id, amount_cents, venue_cents, futty_cents, reason,
                                  settled_at, settled_by)
  values (v_me, 'futty', null, v_short.id, 400, 0, 400, 'cancellation_fee', now(), 'venue') returning id into v_debt_venue;

  -- other_half and cancellation_fee, paid by card.
  insert into public.booking_other_half_payments (booking_id, profile_id, pitch_cents, fee_cents, amount_cents,
                                                  stripe_payment_intent_id, status, paid_at)
  values (v_held.id, v_me, 3000, 400, 3400, 'pi_r6_act_half', 'paid', now());
  insert into public.booking_cancellations (booking_id, scope, cancelled_by, quote, plan)
  values (v_paid.id, 'whole_team', v_me, 'q', '{}'::jsonb) returning id into v_cancellation;
  insert into public.booking_cancellation_fees (cancellation_id, booking_id, profile_id, players, amount_cents, status,
                                                paid_intent_id, paid_at, stop_at)
  values (v_cancellation, v_paid.id, v_me, 9, 900, 'paid', 'pi_r6_act_fee', now(), now());

  -- Another player's movements are never listed.
  perform tests.give_credit(v_other, v_venue, 700);

  perform tests.act_as(v_me);
  a := public.my_payment_activity('all', null, null, 50);

  -- Each kind.
  select e into x from jsonb_array_elements(a) e where e ->> 'id' = 'share:' || (tests.player(v_held.id, 0)).id;
  assert x @> jsonb_build_object('kind', 'share_card', 'status', 'held', 'amount_cents', -680, 'method', 'card',
                                 'counts', false, 'booking_id', v_held.id, 'venue_id', v_venue, 'format', '5-a-side',
                                 'booking_day', v_held.booking_day),
    format('held on card, got %s', x);
  assert x ->> 'venue_name' like 'Test venue%' and x ->> 'start_time' like '10:00%', 'with the venue and time';
  select e into x from jsonb_array_elements(a) e where e ->> 'id' = 'share:' || (tests.player(v_paid.id, 0)).id;
  assert x @> jsonb_build_object('kind', 'share_card', 'status', 'paid', 'amount_cents', -680, 'counts', true),
    format('the share, taken, got %s', x);
  assert (select count(*) from jsonb_array_elements(a) e where e ->> 'kind' = 'cash_card'
          and (e ->> 'amount_cents')::integer = -600 and e ->> 'method' = 'card') = 1, 'cash paid by card';
  assert not exists (select 1 from jsonb_array_elements(a) e where e ->> 'kind' = 'cash'), 'cash at the venue isn''t listed';

  assert (select count(*) from jsonb_array_elements(a) e
          where e ->> 'kind' = 'credit_spent' and (e ->> 'amount_cents')::integer = -500 and e ->> 'method' = 'credit'
            and (e ->> 'booking_id')::uuid = v_credit_booking.id) = 1, format('credit spent, got %s', a);
  assert (select count(*) from jsonb_array_elements(a) e
          where e ->> 'kind' = 'credit_returned' and (e ->> 'amount_cents')::integer = 500
            and (e ->> 'booking_id')::uuid = v_credit_booking.id) = 1, 'credit returned';
  assert not exists (select 1 from jsonb_array_elements(a) e
                     where e ->> 'kind' = 'share_card' and (e ->> 'booking_id')::uuid = v_credit_booking.id),
    'a hold released in the free hour moved no money: no card row';
  select e into x from jsonb_array_elements(a) e where e ->> 'id' = 'credit_issued:' || v_switch_credit;
  assert x @> jsonb_build_object('kind', 'credit_issued', 'amount_cents', 100, 'source', 'format_switch',
                                 'booking_id', v_paid.id), format('credit issued with its source, got %s', x);
  assert (select count(*) from jsonb_array_elements(a) e
          where e ->> 'kind' = 'credit_expired' and (e ->> 'amount_cents')::integer = -300
            and e -> 'booking_id' = 'null'::jsonb and (e ->> 'venue_id')::uuid = v_venue) = 1,
    format('credit expired: the exact amount, no booking, got %s', a);

  assert (select count(*) from jsonb_array_elements(a) e
          where e ->> 'kind' = 'top_up' and e @> jsonb_build_object('amount_cents', -5400, 'status', 'paid', 'counts', true,
                                                                   'joined_players', 1, 'capacity', 10)) = 1,
    'the top-up, 1 of 10 played';
  assert (select count(*) from jsonb_array_elements(a) e
          where e ->> 'kind' = 'unpaid_spots' and (e ->> 'amount_cents')::integer = -1200) = 1, 'unpaid spots covered';
  assert (select count(*) from jsonb_array_elements(a) e
          where e ->> 'kind' = 'losers_pay' and (e ->> 'amount_cents')::integer = -3000) = 1, 'Losers pay';
  assert (select count(*) from jsonb_array_elements(a) e
          where e ->> 'kind' = 'refund' and (e ->> 'amount_cents')::integer = 200 and e ->> 'method' = 'card') = 1,
    'the refund on the caller''s guarantee';
  assert (select count(*) from jsonb_array_elements(a) e where e ->> 'kind' = 'refund') = 1,
    'a refund on someone else''s intent isn''t listed';

  select e into x from jsonb_array_elements(a) e where e ->> 'id' = 'debt:' || v_debt_owed;
  assert x @> jsonb_build_object('kind', 'debt', 'status', 'owed', 'counts', false, 'reason', 'unpaid_share',
                                 'owed_to', 'venue', 'amount_cents', -680), format('owed, got %s', x);
  select e into x from jsonb_array_elements(a) e where e ->> 'id' = 'debt:' || v_debt_paid;
  assert x @> jsonb_build_object('status', 'paid', 'method', 'card', 'counts', true, 'amount_cents', -150),
    format('paid by card, got %s', x);
  select e into x from jsonb_array_elements(a) e where e ->> 'id' = 'debt:' || v_debt_venue;
  -- Spec 13, "A debt settled at the venue": the player paid the venue in person.
  assert x @> jsonb_build_object('status', 'paid_at_venue', 'method', 'cash', 'counts', true, 'amount_cents', -400,
                                 'owed_to', 'futty'),
    format('paid at the venue, got %s', x);
  assert (x ->> 'at')::timestamptz = (select settled_at from public.venue_debts where id = v_debt_venue), 'at settled_at';
  assert (select count(*) from jsonb_array_elements(a) e
          where e ->> 'kind' = 'other_half' and (e ->> 'amount_cents')::integer = -3400) = 1, 'the other half';
  assert (select count(*) from jsonb_array_elements(a) e
          where e ->> 'kind' = 'cancellation_fee' and (e ->> 'amount_cents')::integer = -900) = 1,
    'the charge for cancelling the whole team';

  assert not exists (select 1 from jsonb_array_elements(a) e where (e ->> 'booking_id')::uuid = v_pending.id),
    'a share still waiting for payment isn''t listed';
  assert not exists (select 1 from jsonb_array_elements(a) e
                     where e ->> 'kind' = 'credit_issued' and (e ->> 'amount_cents')::integer = 700),
    'only the caller''s own';
  assert (select count(*) from jsonb_array_elements(a) e) = (select count(distinct e ->> 'id') from jsonb_array_elements(a) e),
    'every id once';

  -- Newest first.
  assert (select bool_and(n.ok) from (
            select (e ->> 'at')::timestamptz >= lead((e ->> 'at')::timestamptz) over (order by i) or
                   lead(e ->> 'at') over (order by i) is null as ok
            from jsonb_array_elements(a) with ordinality t(e, i)) n), 'newest first';

  -- Paging: 4 at a time, strictly before the cursor, gives the same list.
  loop
    v_page := public.my_payment_activity('all', v_at, v_id, 4);
    exit when jsonb_array_length(v_page) = 0;
    assert jsonb_array_length(v_page) <= 4, 'at most 4 a page';
    v_all := v_all || v_page;
    v_at := (v_page -> -1 ->> 'at')::timestamptz;
    v_id := v_page -> -1 ->> 'id';
    v_pages := v_pages + 1;
  end loop;
  assert v_all = a, 'the pages, one after another, are the whole list';
  assert v_pages = (jsonb_array_length(a) + 3) / 4, format('%s pages', v_pages);
  assert jsonb_array_length(public.my_payment_activity('all', null, null, 0)) = 1, 'p_limit is at least 1';
  assert jsonb_array_length(public.my_payment_activity('all', null, null, 500)) <= 50, 'and at most 50';
  assert jsonb_array_length(public.my_payment_activity()) = least(jsonb_array_length(a), 30), '30 by default';

  -- Filters.
  assert (select bool_and(e ->> 'kind' like 'credit\_%') and count(*) = 6
          from jsonb_array_elements(public.my_payment_activity('credit', null, null, 50)) e),
    'credit: three credits issued (one expired), one spent and returned';
  assert (select bool_and(e ->> 'kind' = 'debt') and count(*) = 3
          from jsonb_array_elements(public.my_payment_activity('owed', null, null, 50)) e), 'owed: the debts';
  assert (select array_agg(distinct e ->> 'kind' order by e ->> 'kind')
          from jsonb_array_elements(public.my_payment_activity('card', null, null, 50)) e)
         = array['cancellation_fee', 'cash_card', 'debt', 'losers_pay', 'other_half', 'refund', 'share_card', 'top_up',
                 'unpaid_spots'],
    'card: every card payment and refund, and a debt once paid by card';
  assert (select count(*) from jsonb_array_elements(public.my_payment_activity('card', null, null, 50)) e
          where e ->> 'kind' = 'debt') = 1, 'only the debt paid by card';
  assert exists (select 1 from jsonb_array_elements(public.my_payment_activity('owed', null, null, 50)) e
                 where e ->> 'id' = 'debt:' || v_debt_venue), 'paid at the venue: under Owed';
  assert not exists (select 1 from jsonb_array_elements(public.my_payment_activity('card', null, null, 50)) e
                     where e ->> 'id' = 'debt:' || v_debt_venue), 'paid at the venue: not under Card';
  assert tests.error_of($q$ select public.my_payment_activity('cash') $q$) = 'invalid_filter', 'an unknown filter';
  assert tests.error_of($q$ select public.my_payment_activity(null) $q$) = 'invalid_filter', 'no filter';

  perform tests.act_as(v_other);
  assert not exists (select 1 from jsonb_array_elements(public.my_payment_activity('all', null, null, 50)) e
                     where (e ->> 'booking_id')::uuid in (v_held.id, v_short.id, v_guarantee_booking.id)),
    'another player never sees the caller''s';
  perform tests.act_as_postgres();
end $$;

rollback;
