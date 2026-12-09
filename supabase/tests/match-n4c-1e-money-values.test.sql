-- N4c-1e (20261209200848_match_n4c_1e_notification_values.sql): the money
-- notifications store their values and the "words": "values" marker, and
-- keep today's English in title and body.
--   1. booking_cancel_free and gipedo_cancel_booking take p_values (jsonb,
--      default '{}'): one definition each, internal. A call without a variant
--      writes today's notice with no marker; with one, the marker, the
--      caller's values and the booking label's.
--   2. The venue cancels a booking under the new policy: each player's
--      booking_cancelled carries the variant by_venue and the outcome clause
--      cancellation_refund_words chose (card, card and credit, credit, card and
--      cash, nothing charged), with the line's own cents.
--   3. venue_condition_warning under the new policy: the refund variant and
--      the booking's fee.
--   4. A booking at 00:30 Cyprus time (still the day before in UTC): the
--      debt notice's label day is the Cyprus day.
--   5. Every amount stored here is the writer's own (amount_cents is the
--      amountCents the notice already carried).
-- Throughout, the words guard (tests.words_guard) checks that each money
-- notice's English, built from its values with the app's words
-- (lib/i18n/en.json), is the stored English word for word. 18 other test
-- files turn the guard on too, so every variant the suite writes is checked.
begin;
select tests.words_guard();

-- ---- 1. p_values ----------------------------------------------------------------
do $$
declare
  v_fn text;
  v_booker uuid := tests.create_user('n4c1e-free-booker@futty.test');
  v_venue uuid := tests.create_venue(p_pitches => 1);
  v_booking public.venue_bookings;
  v_data jsonb;
begin
  assert (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
          where n.nspname = 'public' and p.proname in ('booking_cancel_free', 'gipedo_cancel_booking')) = 2,
    'one definition each (no overload)';
  foreach v_fn in array array['public.booking_cancel_free(uuid, text, jsonb)', 'public.gipedo_cancel_booking(uuid, text, jsonb)'] loop
    assert not has_function_privilege('anon', v_fn, 'execute'), v_fn || ': not for anon';
    assert not has_function_privilege('authenticated', v_fn, 'execute'), v_fn || ': not for players';
    assert has_function_privilege('service_role', v_fn, 'execute'), v_fn || ': for the service role';
  end loop;
  assert (select bool_and(p.prosecdef and p.proconfig @> array['search_path=""'])
          from pg_proc p join pg_namespace n on n.oid = p.pronamespace
          where n.nspname = 'public' and p.proname in ('booking_cancel_free', 'gipedo_cancel_booking')),
    'security definer with an empty search_path';

  perform tests.set_price(v_venue, '5-a-side', 6000);
  -- Two arguments (a caller not yet redeployed): today's notice, no marker.
  -- The guard is off for this one row: it checks marked notices only.
  alter table public.notifications disable trigger n4c1e_words_guard;
  v_booking := tests.booking_with_players(v_booker, v_venue, 'each_pays_own_spot', 0, tests.cyprus_today() + 3,
                                          p_label => 'n4c1e-free', p_policy => 'new');
  perform public.booking_cancel_free(v_booking.id, 'Nobody took it on.');
  select data into v_data from public.notifications where profile_id = v_booker and type = 'booking_cancelled';
  assert v_data = jsonb_build_object('bookingId', v_booking.id), format('no marker, got %s', v_data);
  alter table public.notifications enable trigger n4c1e_words_guard;

  -- With a variant: the marker, the caller's values and the label's.
  v_booking := tests.booking_with_players(v_booker, v_venue, 'each_pays_own_spot', 0, tests.cyprus_today() + 4,
                                          p_label => 'n4c1e-free2', p_policy => 'new');
  perform public.booking_cancel_free(v_booking.id,
    format('The captain pulled the side out, so %s per player was kept and the rest is released.',
           public.money_format_euros(50)),
    jsonb_build_object('variant', 'free_pulled_out', 'fee_cents', 50));
  select data into v_data from public.notifications
  where profile_id = v_booker and type = 'booking_cancelled' and data ->> 'bookingId' = v_booking.id::text;
  assert v_data = jsonb_build_object('bookingId', v_booking.id, 'words', 'values', 'variant', 'free_pulled_out',
                                     'fee_cents', 50) || public.booking_label_values(v_booking),
    format('the values, got %s', v_data);
end $$;

-- ---- 2. The venue cancels: each player's outcome -------------------------------------
do $$
declare
  v_owner uuid := tests.create_user('n4c1e-venue-owner@futty.test');
  v_venue uuid := tests.create_venue(p_owner => v_owner, p_pitches => 1);
  v_booker uuid := tests.create_user('n4c1e-venue-booker@futty.test');
  v_credit_player uuid := tests.create_user('n4c1e-venue-credit@futty.test');
  v_mixed_player uuid := tests.create_user('n4c1e-venue-mixed@futty.test');
  v_booking public.venue_bookings;
  v_card public.booking_payment_shares;
  v_cash public.booking_payment_shares;
  v_credit public.booking_payment_shares;
  v_mixed public.booking_payment_shares;
  v_unpaid public.booking_payment_shares;
  v_quote jsonb;
  v_line public.booking_cancellation_lines;
  v_data jsonb;
  v_name text;
begin
  update public.profiles set role = 'venue_owner' where id = v_owner;
  perform tests.set_price(v_venue, '5-a-side', 6000);
  v_name := (select name from public.venues where id = v_venue);
  v_booking := tests.booking_with_players(v_booker, v_venue, 'each_pays_own_spot', 3, tests.cyprus_today() + 3,
                                          p_label => 'n4c1e-venue', p_policy => 'new');
  perform tests.pay_ago((tests.player(v_booking.id, 0)).id, 'pi_n4c1e_venue_0', interval '2 hours');
  v_card := tests.pay_ago((tests.player(v_booking.id, 1)).id, 'pi_n4c1e_venue_1', interval '2 hours');
  v_cash := tests.pay_ago((tests.player(v_booking.id, 2)).id, 'pi_n4c1e_venue_2', interval '2 hours', 'cash');
  perform tests.act_as(v_owner);
  perform public.mark_cash_received(v_cash.id);
  perform tests.act_as_postgres();
  v_unpaid := tests.player(v_booking.id, 3);
  -- All of a share in credit, and part of one.
  perform tests.give_credit(v_credit_player, v_venue, 645, interval '30 days');
  v_credit := tests.join_booking(v_booking.id, v_credit_player);
  perform tests.act_as_service_role();
  perform public.plan_share_payment(v_credit.id, v_credit_player, 'card', false, true);
  perform public.attach_share_setup(v_credit.id, v_credit_player, 'card', 'seti_n4c1e_credit', null, true);
  perform public.share_card_saved(v_credit.id, 'seti_n4c1e_credit', 'pm_n4c1e_credit', now() - interval '2 hours');
  perform tests.act_as_postgres();
  perform tests.give_credit(v_mixed_player, v_venue, 500, interval '30 days');
  v_mixed := tests.join_booking(v_booking.id, v_mixed_player);
  v_mixed := tests.pay_ago(v_mixed.id, 'pi_n4c1e_venue_mixed', interval '2 hours', 'card', true);

  perform tests.act_as(v_owner);
  v_quote := public.cancellation_quote(v_booking.id, 'venue');
  perform tests.act_as_service_role();
  perform public.cancel_booking_internal(v_booking.id, 'venue', v_owner, v_quote ->> 'quote');
  perform tests.act_as_postgres();

  -- Card: back to the card.
  select data into v_data from public.notifications where profile_id = v_card.profile_id and type = 'booking_cancelled';
  select * into v_line from public.booking_cancellation_lines where share_id = v_card.id;
  assert v_data @> jsonb_build_object('words', 'values', 'variant', 'by_venue', 'outcome_clause', 'refund_card',
                                      'card_cents', v_line.paid_cents, 'back_cents', v_line.paid_cents,
                                      'credit_cents', 0, 'cash_cents', 0, 'venue', v_name),
    format('card: %s', v_data);
  -- Cash ticked: the card fee back to the card, the cash handed back.
  select data into v_data from public.notifications where profile_id = v_cash.profile_id and type = 'booking_cancelled';
  select * into v_line from public.booking_cancellation_lines where share_id = v_cash.id;
  assert v_line.cash_back_cents > 0 and v_line.paid_cents > 0, format('cash and card, got %s', row_to_json(v_line));
  assert v_data @> jsonb_build_object('outcome_clause', 'refund_card_cash', 'card_cents', v_line.paid_cents,
                                      'cash_cents', v_line.cash_back_cents),
    format('cash: %s', v_data);
  -- All in credit: back to the credit.
  select data into v_data from public.notifications where profile_id = v_credit_player and type = 'booking_cancelled';
  assert v_data @> jsonb_build_object('outcome_clause', 'refund_credit', 'credit_cents', 645, 'back_cents', 645,
                                      'card_cents', 0),
    format('credit: %s', v_data);
  -- Part credit, part card: both, and their sum.
  select data into v_data from public.notifications where profile_id = v_mixed_player and type = 'booking_cancelled';
  select * into v_line from public.booking_cancellation_lines where share_id = v_mixed.id;
  assert v_data @> jsonb_build_object('outcome_clause', 'refund_card_credit', 'card_cents', v_line.paid_cents,
                                      'credit_cents', 500, 'back_cents', v_line.paid_cents + 500),
    format('card and credit: %s', v_data);
  -- Not paid: not charged, and no amount at all.
  select data into v_data from public.notifications where profile_id = v_unpaid.profile_id and type = 'booking_cancelled';
  assert v_data ->> 'outcome_clause' in ('not_charged', 'released') and not (v_data ?| array['card_cents', 'refund_cents']),
    format('unpaid: %s', v_data);
end $$;

-- ---- 3. Conditions under the new policy: the refund variant ------------------------
do $$
declare
  v_owner uuid := tests.create_user('n4c1e-flag-owner@futty.test');
  v_venue uuid := tests.create_venue(p_owner => v_owner, p_pitches => 1);
  v_booker uuid := tests.create_user('n4c1e-flag-booker@futty.test');
  v_booking public.venue_bookings;
  v_row public.notifications;
begin
  update public.profiles set role = 'venue_owner' where id = v_owner;
  perform tests.set_price(v_venue, '5-a-side', 6000);
  v_booking := tests.booking_with_players(v_booker, v_venue, 'each_pays_own_spot', 0, tests.cyprus_today() + 3,
                                          p_label => 'n4c1e-flag', p_policy => 'new');
  perform tests.act_as(v_owner);
  perform public.flag_conditions(v_venue, v_booking.booking_day, null, null, null, 'Waterlogged');
  perform tests.act_as_postgres();
  select * into v_row from public.notifications where profile_id = v_booker and type = 'venue_condition_warning';
  assert v_row.body like '%to get your money back, less ' || public.money_format_euros(v_booking.cancel_fee_cents) || '.',
    format('the new policy''s sentence, got %s', v_row.body);
  assert v_row.data @> jsonb_build_object('words', 'values', 'variant', 'refund', 'fee_cents', v_booking.cancel_fee_cents,
    'game_longdate', to_char(v_booking.booking_day, 'YYYY-MM-DD'), 'time', to_char(v_booking.start_time, 'HH24:MI'),
    'cutoff_minutes', v_booking.refund_cutoff_hours * 60),
    format('the values, got %s', v_row.data);
end $$;

-- ---- 4. 00:30 Cyprus time: the Cyprus day ---------------------------------------------
do $$
declare
  v_player uuid := tests.create_user('n4c1e-debt@futty.test');
  v_venue uuid := tests.create_venue();
  v_day date := tests.cyprus_today() + 7;
  v_booking public.venue_bookings;
  v_row public.notifications;
begin
  insert into public.venue_bookings (venue_id, booking_day, start_time, end_time, pitches, capacity, format, status,
                                     created_by, booking_type, booking_kind, payment_mode, amount_cents)
  values (v_venue, v_day, '00:30', '01:30', 1, 10, '5-a-side', 'confirmed', v_player, 'user_booking', 'whole',
          'each_pays_responsible', 6000)
  returning * into v_booking;
  assert ((v_day + time '00:30') at time zone 'Asia/Nicosia' at time zone 'UTC')::date = v_day - 1,
    'kickoff is still the day before in UTC';
  perform public.create_venue_debt(v_player, 'venue', v_venue, v_booking.id, 1234, 1234, 0, 'unpaid_share', null, null);
  select * into v_row from public.notifications where profile_id = v_player and type = 'debt_created';
  assert v_row.data @> jsonb_build_object('variant', 'game', 'amount_cents', 1234, 'game_fullday', to_char(v_day, 'YYYY-MM-DD'),
                                          'time', '00:30', 'to', (select name from public.venues where id = v_venue)),
    format('the Cyprus day, got %s', v_row.data);
  assert v_row.body like '%' || to_char(v_day, 'FMDay DD Mon') || ' at 00:30.%', format('and the stored English, got %s', v_row.body);
end $$;

-- ---- 5. Every amount is the writer's own ----------------------------------------------
do $$
begin
  assert not exists (select 1 from public.notifications
                     where data ? 'amount_cents' and data ? 'amountCents'
                       and data -> 'amount_cents' is distinct from data -> 'amountCents'),
    'amount_cents is the amountCents the notice already carried';
  assert exists (select 1 from public.notifications where data ->> 'words' = 'values' and type = 'booking_cancelled'),
    'this file wrote marked notices (the guard ran)';
end $$;

rollback;
