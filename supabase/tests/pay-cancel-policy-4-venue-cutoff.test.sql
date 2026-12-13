-- P1a: each venue's refund cutoff and what players see (docs/specs/13-
-- payments-bookings.md, "Venue cancellation policy (decided by Panos, 7
-- December)"):
--   1. set_venue_refund_cutoff: staff of that venue only, 6, 12 or 24 hours
--      (13 December: or 0, until kickoff: pay-move-bookings-1-until-kickoff)
--      (app_rules.refund_cutoff_choices); 8 hours is refused; a venue starts
--      on 12 (app_rules.refund_cutoff_default_hours);
--   2. a booking keeps the cutoff it was made with when the venue changes
--      it; the app can't change a booking's policy;
--   3. booking_cancellation_moments for the calling player, and the
--      checkout's "if you pay now";
--   4. Losers pay: pulling out early or late follows the booking's cutoff,
--      at €0.50 a player; the no-opponent choice stays 6 hours before kickoff;
--   5. no function reads app_rules' refund cutoff or €1 for a booking any
--      more, except the timings Panos kept on 6 hours (7 December).
begin;
-- N4c-1e2: each money notice written here rebuilds word for word from the app's words (helpers.sql).
select tests.words_guard();

update public.booking_v2_settings set half_pitch_enabled = true;

-- 1 and 2. The venue's cutoff.
do $$
declare
  v_owner uuid := tests.create_user('cp4-cutoff-owner@futty.test');
  v_stranger uuid := tests.create_user('cp4-cutoff-stranger@futty.test');
  v_venue uuid := tests.create_venue(p_owner => v_owner, p_pitches => 1);
  v_first public.venue_bookings;
  v_second public.venue_bookings;
begin
  perform tests.set_price(v_venue, '5-a-side', 6000);
  assert (select refund_cutoff_hours from public.venues where id = v_venue) = 12, 'a venue starts on 12 hours';
  assert (select (refund_cutoff_choices, refund_cutoff_default_hours, cancel_fee_cents) from public.app_rules)
         = ('{0,6,12,24}'::integer[], 12, 50), 'the rules: until kickoff, 6, 12 or 24, default 12, €0.50';

  assert tests.error_as(v_owner, format('select public.set_venue_refund_cutoff(%L, 8)', v_venue)) = 'invalid_refund_cutoff',
    '8 hours is refused';
  assert tests.error_as(v_owner, format('select public.set_venue_refund_cutoff(%L, null)', v_venue)) = 'invalid_refund_cutoff',
    'nothing is refused';
  assert tests.error_as(v_stranger, format('select public.set_venue_refund_cutoff(%L, 24)', v_venue)) = 'not_venue_staff',
    'not staff of that venue';
  perform tests.act_as_anon();
  assert tests.error_of(format('select public.set_venue_refund_cutoff(%L, 24)', v_venue)) like 'permission denied%',
    'signed out';
  perform tests.act_as_postgres();

  v_first := tests.booking_with_players(tests.create_user('cp4-first@futty.test'), v_venue, 'each_pays_own_spot', 0,
                                        tests.cyprus_today() + 3, p_label => 'cp4-first', p_policy => 'new');
  perform tests.act_as(v_owner);
  assert public.set_venue_refund_cutoff(v_venue, 24) = 24, 'set to 24';
  perform tests.act_as_postgres();
  assert (select refund_cutoff_hours from public.venues where id = v_venue) = 24, 'saved';
  v_second := tests.booking_with_players(tests.create_user('cp4-second@futty.test'), v_venue, 'each_pays_own_spot', 0,
                                         tests.cyprus_today() + 4, '14:00', '15:00', p_label => 'cp4-second', p_policy => 'new');
  assert (select refund_cutoff_hours from public.venue_bookings where id = v_first.id) = 12,
    'the first booking keeps its 12 hours';
  assert v_second.refund_cutoff_hours = 24, 'a booking made after the change takes 24';

  -- An insert takes the venue's rules, whatever it sends; and the app can't
  -- move a booking to other rules, even an owner block the owner may update.
  insert into public.venue_bookings (venue_id, booking_day, start_time, end_time, pitches, capacity, format, status,
                                     created_by, booking_type, refund_cutoff_hours, cancel_fee_cents, no_credit_refunds)
  values (v_venue, tests.cyprus_today() + 5, '09:00', '10:00', 1, 10, '5-a-side', 'confirmed', v_owner, 'owner_block',
          72, 0, false)
  returning * into v_first;
  assert (v_first.refund_cutoff_hours, v_first.cancel_fee_cents, v_first.no_credit_refunds) = (24, 50, true),
    format('the venue''s rules, not what the insert sent; got %s', row_to_json(v_first));
  assert tests.error_as(v_owner, format('update public.venue_bookings set refund_cutoff_hours = 6 where id = %L', v_first.id))
         = 'booking_policy_fixed', 'not the cutoff';
  assert tests.error_as(v_owner, format('update public.venue_bookings set cancel_fee_cents = 0 where id = %L', v_first.id))
         = 'booking_policy_fixed', 'not the fee';
  assert tests.error_as(v_owner, format('update public.venue_bookings set no_credit_refunds = false where id = %L', v_first.id))
         = 'booking_policy_fixed', 'not the policy';
  assert tests.error_as(v_owner, format('update public.venue_bookings set note = %L where id = %L', 'kept', v_first.id)) is null,
    'the rest of his block he still can';
end $$;

-- 3. The three moments.
do $$
declare
  v_venue uuid := tests.create_venue(p_pitches => 1);
  v_stranger uuid := tests.create_user('cp4-moments-stranger@futty.test');
  v_booking public.venue_bookings;
  v_held public.booking_payment_shares;
  v_unpaid public.booking_payment_shares;
  v_kickoff timestamptz;
  m jsonb;
  q jsonb;
begin
  perform tests.set_price(v_venue, '5-a-side', 6000);
  v_booking := tests.booking_with_players(tests.create_user('cp4-moments-booker@futty.test'), v_venue,
                                          'each_pays_own_spot', 2, tests.cyprus_today() + 3,
                                          p_label => 'cp4-moments', p_policy => 'new');
  v_kickoff := tests.kickoff_of(v_booking.id);
  perform tests.pay_ago((tests.player(v_booking.id, 0)).id, 'pi_cp4_m_0', interval '2 hours');
  v_held := tests.pay_ago((tests.player(v_booking.id, 1)).id, 'pi_cp4_m_1', interval '10 minutes');
  v_unpaid := tests.player(v_booking.id, 2);

  perform tests.act_as(v_held.profile_id);
  m := public.booking_cancellation_moments(v_booking.id);
  perform tests.act_as_postgres();
  assert m @> jsonb_build_object('fee_cents', 50, 'card_back_cents', 595, 'credit_back_cents', 0,
                                 'refund_cutoff_hours', 12, 'no_credit_refunds', true),
    format('his moments, got %s', m);
  assert (m ->> 'free_until')::timestamptz = now() - interval '10 minutes' + interval '60 minutes', 'free 60 minutes after paying';
  assert (m ->> 'fee_until')::timestamptz = v_kickoff - interval '12 hours', 'the fee until the cutoff';

  -- Not paid yet: the moments if he pays now.
  perform tests.act_as(v_unpaid.profile_id);
  m := public.booking_cancellation_moments(v_booking.id);
  perform tests.act_as_postgres();
  assert (m ->> 'free_until')::timestamptz = now() + interval '60 minutes' and (m ->> 'card_back_cents')::integer = 595,
    format('if he pays now, got %s', m);

  -- Inside the cutoff: no free hour.
  perform tests.set_kickoff(v_booking.id, now() + interval '11 hours');
  perform tests.act_as(v_unpaid.profile_id);
  m := public.booking_cancellation_moments(v_booking.id);
  perform tests.act_as_postgres();
  assert m -> 'free_until' = 'null'::jsonb, format('no free hour inside the cutoff, got %s', m);

  assert tests.error_as(v_stranger, format('select public.booking_cancellation_moments(%L)', v_booking.id)) = 'not_in_booking',
    'only a player in the booking';

  -- The checkout, before booking: the venue's cutoff, "if you pay now".
  perform tests.act_as(v_stranger);
  q := public.booking_quote_v2(v_venue, tests.cyprus_today() + 5, '12:00', '13:00', '5-a-side', 5);
  perform tests.act_as_postgres();
  assert q -> 'cancellation_moments' @> '{"refund_cutoff_hours": 12, "fee_cents": 50, "no_credit_refunds": true}',
    format('the checkout''s moments, got %s', q -> 'cancellation_moments');
  assert (q -> 'cancellation_moments' ->> 'free_until')::timestamptz = now() + interval '60 minutes',
    'free for 60 minutes after paying now';
  assert (q -> 'cancellation_moments' ->> 'fee_until')::timestamptz
         = ((tests.cyprus_today() + 5 + time '12:00') at time zone 'Asia/Nicosia') - interval '12 hours',
    'the fee until the venue''s cutoff';
  assert (q ->> 'refunds_stop_at')::timestamptz
         = ((tests.cyprus_today() + 5 + time '12:00') at time zone 'Asia/Nicosia') - interval '12 hours',
    'refunds stop at the venue''s cutoff';
end $$;

-- 4. Losers pay.
create function tests.cp4_lp_book(out booking uuid, out booker uuid, out venue uuid)
language plpgsql
as $$
declare
  v public.venue_bookings;
begin
  venue := tests.create_venue(p_pitches => 0);
  booker := tests.create_user('cp4-lp-' || gen_random_uuid() || '@futty.test');
  perform tests.create_pitch(venue, 'Pitch 1', '5-a-side', null, 1);
  perform tests.set_price(venue, '5-a-side', 4000);
  perform tests.act_as(booker);
  v := public.book_slot(venue, tests.cyprus_today() + 3, '12:00', '13:00', 1, '5-a-side', 5, 'pay_all',
                        p_kind => 'half', p_losers_pay => true);
  perform tests.act_as_postgres();
  booking := v.id;
  perform tests.hold_share((tests.share_of(booking, booker)).id, 'pi_cp4_lp_a_' || gen_random_uuid());
end;
$$;

do $$
declare
  s record := tests.cp4_lp_book();
  v_b uuid := tests.create_user('cp4-lp-b-' || gen_random_uuid() || '@futty.test');
  v_post public.squad_posts;
  v_kickoff timestamptz;
  q jsonb;
  r jsonb;
begin
  assert (select (refund_cutoff_hours, cancel_fee_cents) from public.venue_bookings where id = s.booking) = (12, 50),
    'a Losers pay booking takes the venue''s policy';
  v_kickoff := tests.kickoff_of(s.booking);
  -- No opponent yet: the no-opponent choice stays 6 hours before kickoff.
  perform tests.act_as(s.booker);
  q := public.booking_no_opponent_quote(s.booking);
  perform tests.act_as_postgres();
  assert (q ->> 'choose_by')::timestamptz = v_kickoff - interval '6 hours',
    format('the no-opponent choice closes 6 hours before kickoff, got %s', q);

  perform tests.act_as(s.booker);
  v_post := public.publish_booking(s.booking, 'opposition');
  perform tests.act_as(v_b);
  r := public.accept_opposition_post(v_post.id, 'pay_all', p_losers_pay => true);
  perform tests.act_as_postgres();
  perform tests.hold_share((r ->> 'share_id')::uuid, 'pi_cp4_lp_b');

  perform tests.act_as(v_b);
  q := public.losers_pay_pull_out_quote(s.booking);
  perform tests.act_as_postgres();
  assert (q ->> 'kind', (q ->> 'fee_per_player_cents')::integer, (q ->> 'capture_cents')::integer) = ('fee'::text, 50, 250),
    format('before the cutoff: €0.50 a player, 5 × 50 = 250; got %s', q);
  assert (q ->> 'cutoff_at')::timestamptz = v_kickoff - interval '12 hours', 'the booking''s cutoff';

  -- 7 hours before kickoff: past the 12-hour cutoff, so pulling out is losing.
  perform tests.set_kickoff(s.booking, now() + interval '7 hours');
  perform tests.act_as(v_b);
  q := public.losers_pay_pull_out_quote(s.booking);
  perform tests.act_as_postgres();
  assert q ->> 'kind' = 'lost', format('after the cutoff: as the losing side, got %s', q);
end $$;

-- 5. What still reads the global 6 hours, and nothing reads the global €1.
do $$
declare
  v_cutoff text[];
  v_fee text[];
begin
  select coalesce(array_agg(p.proname::text order by p.proname), '{}') into v_cutoff
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.prosrc like '%rule_refund_cutoff()%';
  assert v_cutoff = array[
    'booking_no_opponent_auto_cancel_due', 'booking_no_opponent_choice', 'booking_no_opponent_due',
    'booking_no_opponent_quote', 'booking_no_opponent_reminder_due', 'booking_side_left', 'booking_switch_info',
    'booking_v2_detail', 'gipedo_auto_cancel_due',
    'gipedo_no_opponent_choice', 'gipedo_no_opponent_due', 'my_no_opponent_choices', 'plan_other_half_payment',
    'send_short_game_warnings', 'switch_refusal'],
    format('only the timings kept on 6 hours read the global cutoff, got %s', v_cutoff);
  select coalesce(array_agg(p.proname::text order by p.proname), '{}') into v_fee
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.prosrc like '%rule_cancel_fee_cents()%';
  assert v_fee = '{}', format('every fee is the booking''s own, got %s', v_fee);
  assert not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                     where n.nspname = 'public' and p.proname in ('money_is_non_refundable', 'money_capture_due_at')
                       and p.pronargs = 2),
    'the helpers without a cutoff are gone';
end $$;

rollback;
