-- N4c-1e2: no_opponent and booking_switched in the player's language
-- (migration match_n4c_1e2_notification_values). Each notice keeps today's
-- English in title and body and carries the exact values its words are built
-- from; the words guard (helpers.sql) rebuilds every one word for word from
-- lib/i18n/en.json.
--   1. no_opponent, 24 hours before kickoff (yet): €22.25 to pay the whole
--      pitch (example 6a), the 6-hour cutoff.
--   2. booking_switched 5 v 5 -> 6 v 6: €1.00 credit at the venue.
--   3. booking_switched 7 v 7 -> 5 v 5: a removed player gets €7.59 back to
--      his card; a player who stays €1.14, on Pitch 1.
--   4. switch_notice for the clauses no other test reaches (the bench when
--      paid for everyone, a released hold with cash handed back, a refund to
--      card, credit and cash): the same values, the same words, and
--      switch_notice_body is switch_notice's body.
-- The Losers pay play clauses are pinned in pay-b1d-losers-pay-rules, and
-- no_opponent after a side leaves (any_more) in pay-notification-ids-2-teams.
begin;
select tests.words_guard();

update public.booking_v2_settings set half_pitch_enabled = true;

-- What the words guard builds for p_type from p_values (with the marker).
create function tests.n4c1e2_built(p_type text, p_values jsonb)
returns jsonb
language sql
stable
as $$ select tests.words_en(p_type, p_values || jsonb_build_object('words', 'values')) $$;

-- ---- 0. The two new functions and the two wrappers: internal ------------------------------------

do $$
declare
  v_fn text;
begin
  foreach v_fn in array array['public.no_opponent_play(public.venue_bookings, public.booking_sides)',
                              'public.no_opponent_play_words(public.venue_bookings, public.booking_sides)',
                              'public.switch_notice(public.venue_bookings, public.booking_payment_shares, integer)',
                              'public.switch_notice_body(public.venue_bookings, public.booking_payment_shares, integer)'] loop
    assert not has_function_privilege('anon', v_fn, 'execute'), v_fn || ': not for anon';
    assert not has_function_privilege('authenticated', v_fn, 'execute'), v_fn || ': not for players';
    assert has_function_privilege('service_role', v_fn, 'execute'), v_fn || ': for the service role';
  end loop;
  assert (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
          where n.nspname = 'public' and p.proname in ('no_opponent_play', 'no_opponent_play_words', 'switch_notice',
                                                       'switch_notice_body')
            and p.prosecdef and p.proconfig @> array['search_path=""']) = 4,
    'one definition each, security definer with an empty search_path';
end $$;

-- ---- 1. no_opponent: yet ------------------------------------------------------------------------

do $$
declare
  v_booker uuid := tests.create_user('n4c1e2-no-opp-booker@futty.test');
  v_venue uuid := tests.create_venue(p_pitches => 0);
  v_booking public.venue_bookings;
  n public.notifications;
begin
  update public.venues set name = 'N4c Arena' where id = v_venue;
  perform tests.create_pitch(v_venue, 'Pitch 1', '5-a-side', null, 1);
  perform tests.set_price(v_venue, '5-a-side', 4000);
  perform tests.act_as(v_booker);
  v_booking := public.book_slot(v_venue, tests.cyprus_today() + 3, '12:00', '13:00', 1, '5-a-side', 5, 'pay_all',
                                p_kind => 'half');
  perform tests.act_as_postgres();
  perform tests.hold_share((tests.share_of(v_booking.id, v_booker)).id, 'pi_n4c1e2_a');
  perform tests.set_kickoff(v_booking.id, now() + interval '23 hours');
  assert public.booking_no_opponent_due() = 1, 'due';
  select * into v_booking from public.venue_bookings where id = v_booking.id;

  n := tests.last_notification(v_booker, 'no_opponent');
  assert n.title = 'No opponent yet', format('title unchanged, got %s', n.title);
  assert n.body = format('Nobody has taken on your game at N4c Arena on %s at %s. Pay the whole pitch and play for '
                         || '€22.25 more, or cancel free and everyone gets their money back. If you don''t choose by '
                         || '6 hours before kickoff, it''s cancelled free.',
                         to_char(v_booking.booking_day, 'FMDay DD Mon'), to_char(v_booking.start_time, 'HH24:MI')),
    format('body unchanged, got %s', n.body);
  assert n.data = jsonb_build_object('bookingId', v_booking.id, 'words', 'values', 'variant', 'yet',
                                     'play_clause', 'pay_more', 'amount_cents', 2225, 'cutoff_minutes', 360,
                                     'venue', 'N4c Arena', 'game_fullday', to_char(v_booking.booking_day, 'YYYY-MM-DD'),
                                     'time', to_char(v_booking.start_time, 'HH24:MI')),
    format('the exact values, got %s', n.data);
end $$;

-- ---- 2. booking_switched: 5 v 5 -> 6 v 6, credit ------------------------------------------------

do $$
declare
  v_booker uuid := tests.create_user('n4c1e2-up-booker@futty.test');
  v_venue uuid := tests.create_venue(p_pitches => 1);
  v_booking public.venue_bookings;
  v_share public.booking_payment_shares;
  n public.notifications;
  i integer;
begin
  update public.venues set name = 'N4c Park' where id = v_venue;
  perform tests.set_price(v_venue, '5-a-side', 6000);
  update public.venues set allows_6v6_on_5s = true where id = v_venue;
  v_booking := tests.booking_with_players(v_booker, v_venue, 'each_pays_own_spot', 9, tests.cyprus_today() + 3,
                                          p_label => 'n4c1e2-up');
  for i in 0 .. 9 loop
    perform tests.pay_ago((tests.player(v_booking.id, i)).id, 'pi_n4c1e2_up_' || i, interval '2 hours');
  end loop;
  perform tests.switch(v_booking.id, 6);
  select * into v_booking from public.venue_bookings where id = v_booking.id;

  v_share := tests.player(v_booking.id, 1);
  n := tests.last_notification(v_share.profile_id, 'booking_switched');
  assert n.title = 'Now 6 v 6', format('title unchanged, got %s', n.title);
  assert n.body = format('%s switched your game on %s at %s to 6 v 6. You get €1.00 credit at N4c Park.',
                         public.profile_display_name(v_booker), to_char(v_booking.booking_day, 'Dy DD Mon'),
                         to_char(v_booking.start_time, 'HH24:MI')),
    format('body unchanged, got %s', n.body);
  assert n.data = jsonb_build_object('bookingId', v_booking.id, 'playersPerSide', 6, 'creditCents', 100, 'removed', null::boolean,
                                     'words', 'values', 'variant', 'stays', 'name', public.profile_display_name(v_booker),
                                     'game_padday', to_char(v_booking.booking_day, 'YYYY-MM-DD'),
                                     'time', to_char(v_booking.start_time, 'HH24:MI'), 'per_side', 6, 'pitch_clause', null::text,
                                     'bench_clause', null::text,
                                     'money_clause', 'credit', 'amount_cents', 100, 'venue', 'N4c Park'),
    format('the exact values, got %s', n.data);
end $$;

-- ---- 3. and 4. booking_switched: 7 v 7 -> 5 v 5 -------------------------------------------------

do $$
declare
  v_owner uuid := tests.create_user('n4c1e2-seven-owner@futty.test');
  v_venue uuid := tests.create_venue(p_owner => v_owner, p_pitches => 2);
  v_booker uuid := tests.create_user('n4c1e2-seven-booker@futty.test');
  v_booking public.venue_bookings;
  v_removed public.booking_payment_shares;
  v_stays public.booking_payment_shares;
  v_share public.booking_payment_shares;
  v_line public.booking_cancellation_lines;
  v_player uuid;
  v_head text;
  v_base jsonb;
  v_notice jsonb;
  n public.notifications;
  i integer;
begin
  update public.venues set name = 'N4c Field' where id = v_venue;
  update public.profiles set role = 'venue_owner' where id = v_owner;
  perform tests.set_price(v_venue, '7-a-side', 10000);
  perform tests.set_price(v_venue, '5-a-side', 6000);
  perform tests.act_as(v_booker);
  v_booking := public.book_slot(v_venue, tests.cyprus_today() + 3, '12:00', '13:00', 2, '7-a-side', 5, 'each_pays_own_spot');
  perform tests.act_as_postgres();
  for i in 1 .. 13 loop
    v_player := tests.create_user(format('n4c1e2-seven-%s@futty.test', i));
    perform public.add_booking_share_internal(v_booking.id, v_player);
    update public.booking_payment_shares set created_at = created_at + make_interval(secs => i)
    where booking_id = v_booking.id and profile_id = v_player;
  end loop;
  for i in 0 .. 13 loop
    perform tests.pay_ago((tests.player(v_booking.id, i)).id, 'pi_n4c1e2_seven_' || i, interval '2 hours');
  end loop;
  perform tests.act_as(v_booker);
  perform public.switch_players_per_side(v_booking.id, 5,
    (select jsonb_object_agg((tests.player(v_booking.id, k)).id::text, 'remove') from generate_series(10, 13) k));
  perform tests.act_as_postgres();
  select * into v_booking from public.venue_bookings where id = v_booking.id;
  v_head := format('%s switched your game on %s at %s to 5 v 5 on Pitch 1', public.profile_display_name(v_booker),
                   to_char(v_booking.booking_day, 'Dy DD Mon'), to_char(v_booking.start_time, 'HH24:MI'));
  v_base := jsonb_build_object('name', public.profile_display_name(v_booker),
                               'game_padday', to_char(v_booking.booking_day, 'YYYY-MM-DD'),
                               'time', to_char(v_booking.start_time, 'HH24:MI'), 'per_side', 5,
                               'pitch_clause', 'on_pitch', 'pitch_name', 'Pitch 1', 'bench_clause', null::text);

  -- 3. A removed player: €7.59 back to the card.
  v_removed := tests.player(v_booking.id, 10);
  n := tests.last_notification(v_removed.profile_id, 'booking_switched');
  assert (n.title, n.body) = ('Now 5 v 5'::text, v_head || ' and took you off it. You get €7.59 back to your card.'),
    format('removed: English unchanged, got %s | %s', n.title, n.body);
  assert n.data = jsonb_build_object('bookingId', v_booking.id, 'playersPerSide', 5, 'creditCents', 0, 'removed', true,
                                     'words', 'values', 'variant', 'removed', 'outcome_clause', 'refund_card',
                                     'back_cents', 759, 'card_cents', 759, 'credit_cents', 0, 'cash_cents', 0,
                                     'venue', 'N4c Field') || v_base,
    format('removed: the exact values, got %s', n.data);

  -- 3. A player who stays: €1.14 back to the card.
  v_stays := tests.player(v_booking.id, 1);
  n := tests.last_notification(v_stays.profile_id, 'booking_switched');
  assert (n.title, n.body) = ('Now 5 v 5'::text, v_head || '. You get €1.14 back to your card.'),
    format('stays: English unchanged, got %s | %s', n.title, n.body);
  assert n.data = jsonb_build_object('bookingId', v_booking.id, 'playersPerSide', 5, 'creditCents', 114, 'removed', null::boolean,
                                     'words', 'values', 'variant', 'stays_refund', 'outcome_clause', 'refund_card',
                                     'back_cents', 114, 'card_cents', 114, 'credit_cents', 0, 'cash_cents', 0,
                                     'venue', 'N4c Field') || v_base,
    format('stays: the exact values, got %s', n.data);

  -- 4. Benched, the booking paid for everyone, nothing back.
  v_share := v_stays;
  v_share.switch_choice := 'bench';
  v_share.switch_credit_cents := 0;
  v_booking.payment_mode := 'pay_all';
  v_notice := public.switch_notice(v_booking, v_share, 14);
  assert v_notice ->> 'body' = v_head || '. You''re on the bench. The booking is paid in full, so no money changes.',
    format('bench, paid for everyone: English, got %s', v_notice ->> 'body');
  assert v_notice -> 'values' = v_base || jsonb_build_object('variant', 'stays', 'bench_clause', 'bench_pay_all',
                                                             'money_clause', 'paid_in_full'),
    format('bench, paid for everyone: values, got %s', v_notice -> 'values');
  assert tests.n4c1e2_built('booking_switched', v_notice -> 'values')
         = jsonb_build_object('title', 'Now 5 v 5', 'body', v_notice ->> 'body'), 'bench, paid for everyone: the words';
  assert public.switch_notice_body(v_booking, v_share, 14) = v_notice ->> 'body', 'switch_notice_body is its body';
  v_booking.payment_mode := 'each_pays_own_spot';

  -- 4. Back to the card, the credit that paid and in cash at once.
  v_share := v_stays;
  v_share.payment_method := 'cash';
  v_share.switch_credit_cents := 300;
  v_share.switch_refund_cents := 100;
  v_share.switch_credit_back_cents := 50;
  v_notice := public.switch_notice(v_booking, v_share, 14);
  assert v_notice ->> 'body' = v_head || '. You get €1.50 back: €1.00 to your card and €0.50 to your credit at N4c Field. '
                               || 'N4c Field hands back €2.50 in cash.',
    format('card, credit and cash: English, got %s', v_notice ->> 'body');
  assert v_notice -> 'values' = v_base || jsonb_build_object('variant', 'stays_refund',
                                                             'outcome_clause', 'refund_card_credit_cash', 'back_cents', 150,
                                                             'card_cents', 100, 'credit_cents', 50, 'cash_cents', 250,
                                                             'venue', 'N4c Field'),
    format('card, credit and cash: values, got %s', v_notice -> 'values');
  assert tests.n4c1e2_built('booking_switched', v_notice -> 'values')
         = jsonb_build_object('title', 'Now 5 v 5', 'body', v_notice ->> 'body'), 'card, credit and cash: the words';

  -- 4. Removed: a released hold, and ticked cash handed back.
  update public.booking_cancellation_lines set action = 'release', cash_cents = 200, cash_back_cents = 200
  where share_id = v_removed.id and "window" = 'switch'
  returning * into v_line;
  assert v_line.value_cents > 0, 'the line has a value';
  v_notice := public.switch_notice(v_booking, v_removed, 14);
  assert v_notice ->> 'body' = v_head || ' and took you off it. Your payment hold was released, so you won''t be charged. '
                               || 'N4c Field hands back €2.00 in cash.',
    format('released with cash: English, got %s', v_notice ->> 'body');
  assert v_notice -> 'values' = v_base || jsonb_build_object('variant', 'removed', 'outcome_clause', 'released_cash',
                                                             'back_cents', 759, 'card_cents', 759, 'credit_cents', 0,
                                                             'cash_cents', 200, 'venue', 'N4c Field'),
    format('released with cash: values, got %s', v_notice -> 'values');
  assert tests.n4c1e2_built('booking_switched', v_notice -> 'values')
         = jsonb_build_object('title', 'Now 5 v 5', 'body', v_notice ->> 'body'), 'released with cash: the words';

  -- 4. Removed with nothing paid: not charged.
  update public.booking_cancellation_lines set action = 'none', cash_cents = 0, cash_back_cents = 0 where id = v_line.id;
  v_notice := public.switch_notice(v_booking, v_removed, 14);
  assert v_notice ->> 'body' = v_head || ' and took you off it. You weren''t charged.',
    format('not charged: English, got %s', v_notice ->> 'body');
  assert v_notice #>> '{values,outcome_clause}' = 'not_charged', format('not charged: values, got %s', v_notice -> 'values');
  assert tests.n4c1e2_built('booking_switched', v_notice -> 'values')
         = jsonb_build_object('title', 'Now 5 v 5', 'body', v_notice ->> 'body'), 'not charged: the words';
end $$;

rollback;
