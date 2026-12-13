-- Moving a booking within its format (docs/specs/13-payments-bookings.md,
-- "Moving bookings, refunds until kickoff and phone numbers", sections 3
-- and 5):
--   1. worked example C: moved from Sun 18:00 to Sun 19:00 on Pitch 2: no
--      money moves, refunds now stop at Sun 07:00; the history, the
--      notifications and the player's notice;
--   2. worked example D: after C, a player (not the booker) who can't make
--      19:00 cancels at 18:30: €6.45 back, the venue owes Stripe's €0.35;
--      the booker keeps the normal rules; a player who joined after the
--      move too (Panos, 13 December);
--   3. worked example H and every other refusal (booking_move_check's
--      reasons, which booking_move raises);
--   4. everything follows the new time: the free hour's capture, the
--      guarantee hold (re-placed 3 days before the new kickoff, never a
--      reason to refuse: Panos, 13 December), and too_far_ahead for a hold
--      that can't be re-placed (app_rules.card_hold_days, 6 days);
--   5. walk-in and phone bookings move freely, with no notification; a
--      booking can be moved again;
--   6. a half pitch: the other side's captain cancels his side after the
--      move: the whole side back, as the venue cancelling (Panos, 13
--      December), only if the side joined before the move;
--   7. security.
begin;

-- Pitch 1 and Pitch 2 (5-a-side, €60.00) and "Pitch 1 + 2" (7-a-side,
-- €100.00), as in spec 13's examples.
create function tests.mb2_venue(p_label text, out venue uuid, out owner uuid, out p1 uuid, out p2 uuid)
language plpgsql
as $$
begin
  owner := tests.create_user(p_label || '-owner-' || left(gen_random_uuid()::text, 8) || '@futty.test');
  venue := tests.create_venue(p_owner => owner, p_pitches => 0);
  p1 := tests.create_pitch(venue, 'Pitch 1', '5-a-side', null, 1);
  p2 := tests.create_pitch(venue, 'Pitch 2', '5-a-side', null, 2);
  insert into public.pitch_combinations (venue_id, format, pitch_ids) values (venue, '7-a-side', array[p1, p2]);
  perform tests.set_price(venue, '5-a-side', 6000);
  perform tests.set_price(venue, '7-a-side', 10000);
end;
$$;

-- A whole-pitch 5 v 5 on p_pitch, booked by p_booker, with p_players more
-- players. Everyone joined a day ago (before any move this test makes: in a
-- transaction now() doesn't move).
create function tests.mb2_book(p_venue uuid, p_booker uuid, p_day date, p_start time, p_end time, p_pitch uuid,
                               p_mode text default 'each_pays_own_spot', p_players integer default 1)
returns public.venue_bookings
language plpgsql
as $$
declare
  v public.venue_bookings;
  i integer;
begin
  perform tests.act_as(p_booker);
  v := public.book_slot(p_venue, p_day, p_start, p_end, 1, '5-a-side', 5, p_mode, null, array[p_pitch]);
  perform tests.act_as_postgres();
  for i in 1 .. p_players loop
    perform public.add_booking_share_internal(v.id, tests.create_user(format('mb2-p%s-%s@futty.test', i, gen_random_uuid())));
  end loop;
  update public.booking_payment_shares s
  set created_at = now() - interval '1 day' + make_interval(secs => case when s.is_booker then 0 else 1 end)
                   + make_interval(secs => (select count(*) from public.booking_payment_shares o
                                            where o.booking_id = s.booking_id and o.id < s.id)::integer)
  where s.booking_id = v.id;
  return v;
end;
$$;

-- What booking_move_check says, as p_user.
create function tests.mb2_check(p_user uuid, p_booking uuid, p_day date, p_start time, p_pitches uuid[])
returns jsonb
language plpgsql
as $$
declare
  v jsonb;
begin
  perform tests.act_as(p_user);
  v := public.booking_move_check(p_booking, p_day, p_start, p_pitches);
  perform tests.act_as_postgres();
  return v;
end;
$$;

-- Moves as p_user; returns what booking_move returned.
create function tests.mb2_move(p_user uuid, p_booking uuid, p_day date, p_start time, p_pitches uuid[])
returns jsonb
language plpgsql
as $$
declare
  v jsonb;
begin
  perform tests.act_as(p_user);
  v := public.booking_move(p_booking, p_day, p_start, p_pitches);
  perform tests.act_as_postgres();
  return v;
end;
$$;

-- The reason booking_move refuses with, as p_user.
create function tests.mb2_refusal(p_user uuid, p_booking uuid, p_day date, p_start time, p_pitches uuid[])
returns text
language sql
as $$
  select tests.error_as(p_user, format('select public.booking_move(%L, %L, %L, %L)', p_booking, p_day, p_start, p_pitches));
$$;

-- 1 and 2. Worked examples C and D.
do $$
declare
  v record := tests.mb2_venue('mb2-c');
  v_sunday date := tests.next_weekday(7);
  v_booker uuid := tests.create_user('mb2-c-booker@futty.test');
  v_invited uuid := tests.create_user('mb2-c-invited@futty.test');
  v_booking public.venue_bookings;
  v_payer public.booking_payment_shares;
  v_late public.booking_payment_shares;
  v_ledger bigint;
  v_ledger_sum bigint;
  v_check jsonb;
  v_result jsonb;
  v_move public.booking_moves;
  v_plan jsonb;
  v_done jsonb;
  v_line public.booking_cancellation_lines;
  v_notice jsonb;
  n public.notifications;
begin
  v_booking := tests.mb2_book(v.venue, v_booker, v_sunday, '18:00', '19:00', v.p1, p_players => 2);
  assert v_booking.refund_cutoff_hours = 12, 'a 12-hour cutoff';
  perform tests.pay_ago((tests.player(v_booking.id, 0)).id, 'pi_mb2_c_0', interval '2 hours');
  v_payer := tests.pay_ago((tests.player(v_booking.id, 1)).id, 'pi_mb2_c_1', interval '2 hours');
  assert v_payer.status = 'paid' and v_payer.amount_cents = 645, 'a player paid €6.45';
  insert into public.invites (kind, booking_id, invited_profile_id, invited_by, status)
  values ('booking', v_booking.id, v_invited, v_booker, 'pending');
  select count(*), sum(amount_cents) into v_ledger, v_ledger_sum from public.money_ledger where booking_id = v_booking.id;

  -- The dashboard asks first.
  v_check := tests.mb2_check(v.owner, v_booking.id, v_sunday, '19:00', array[v.p2]);
  assert v_check @> jsonb_build_object('ok', true, 'reason', null), format('19:00 on Pitch 2 is free, got %s', v_check);
  assert v_check -> 'from' @> jsonb_build_object('day', v_sunday, 'start_time', '18:00:00', 'end_time', '19:00:00',
                                                 'pitches', 'Pitch 1'),
    format('from Sun 18:00, Pitch 1, got %s', v_check -> 'from');
  assert v_check -> 'to' @> jsonb_build_object('day', v_sunday, 'start_time', '19:00:00', 'end_time', '20:00:00',
                                               'pitches', 'Pitch 2'),
    format('to Sun 19:00, Pitch 2, the same length, got %s', v_check -> 'to');

  v_result := tests.mb2_move(v.owner, v_booking.id, v_sunday, '19:00', array[v.p2]);
  assert v_result ->> 'booking_id' = v_booking.id::text, 'the same booking';

  -- C: the booking is at 19:00 on Pitch 2, nothing else changed and no money moved.
  assert (select (booking_day, start_time, end_time, pitches, status) from public.venue_bookings where id = v_booking.id)
         = (v_sunday, time '19:00', time '20:00', 1, 'confirmed'::text), 'Sun 19:00-20:00';
  assert (select array_agg(pitch_id) from public.booking_pitches where booking_id = v_booking.id) = array[v.p2], 'on Pitch 2';
  assert (select slot from public.booking_pitches where booking_id = v_booking.id)
         = tsrange(v_sunday + time '19:00', v_sunday + time '20:00', '[)'), 'its slot moved with it';
  assert (select (count(*), sum(amount_cents)) from public.money_ledger where booking_id = v_booking.id) = (v_ledger, v_ledger_sum),
    'no money moves';
  assert (tests.share_of(v_booking.id, v_payer.profile_id)).amount_cents = 645
         and (tests.share_of(v_booking.id, v_payer.profile_id)).status = 'paid', 'the payment stays as it was';
  v_plan := tests.plan(v_booking.id, 'my_spot', v_booker);
  assert ((v_plan ->> 'refunds_stop_at')::timestamptz at time zone 'Asia/Nicosia') = v_sunday + time '07:00',
    format('refunds now stop at Sun 07:00, got %s', v_plan ->> 'refunds_stop_at');

  -- The history: who, when, from, to.
  select * into v_move from public.booking_moves where booking_id = v_booking.id;
  assert (v_move.moved_by, v_move.from_day, v_move.from_start_time, v_move.from_end_time, v_move.from_pitch_ids,
          v_move.to_day, v_move.to_start_time, v_move.to_end_time, v_move.to_pitch_ids)
         = (v.owner, v_sunday, time '18:00', time '19:00', array[v.p1], v_sunday, time '19:00', time '20:00', array[v.p2]),
    format('the move is recorded, got %s', row_to_json(v_move));
  assert v_move.moved_at = now(), 'when';

  -- booking_moved for every player and the invited player who hasn't answered; not the staff.
  assert tests.notified(v_booker, 'booking_moved') = 1, 'the booker is told';
  assert tests.notified(v_payer.profile_id, 'booking_moved') = 1, 'a player is told';
  assert tests.notified((tests.player(v_booking.id, 2)).profile_id, 'booking_moved') = 1, 'an unpaid player is told';
  assert tests.notified(v_invited, 'booking_moved') = 1, 'the invited player who hasn''t answered is told';
  assert tests.notified(v.owner, 'booking_moved') = 0, 'not the staff who moved it';
  n := tests.last_notification(v_payer.profile_id, 'booking_moved');
  assert n.data @> jsonb_build_object('bookingId', v_booking.id, 'words', 'values', 'time', '19:00', 'pitches', 'Pitch 2',
                                      'game_padday', to_char(v_sunday, 'YYYY-MM-DD'), 'was_time', '18:00',
                                      'was_padday', to_char(v_sunday, 'YYYY-MM-DD')),
    format('the values the words are built from, got %s', n.data);
  assert not (n.data ? 'game_fullday') and not (n.data ? 'was_fullday'), 'only the Dy DD Mon date keys';
  assert n.body = format('Your booking was moved: %s, 19:00, Pitch 2', to_char(v_sunday, 'Dy DD Mon')),
    format('the stored English pads the day like the words, got %s', n.body);

  -- The player's screen: moved by the venue (was 18:00), and he may cancel for a full refund.
  perform tests.act_as(v_payer.profile_id);
  v_notice := public.booking_move_notice(v_booking.id);
  perform tests.act_as_postgres();
  assert v_notice @> jsonb_build_object('from_day', v_sunday, 'from_start_time', '18:00:00', 'full_refund', true),
    format('his notice, got %s', v_notice);
  perform tests.act_as(v_booker);
  v_notice := public.booking_move_notice(v_booking.id);
  perform tests.act_as_postgres();
  assert v_notice @> '{"full_refund": false}', format('the booker sees the notice without the full refund, got %s', v_notice);

  -- A player who joins after the move knew the new time.
  v_late := tests.join_booking(v_booking.id, tests.create_user('mb2-c-late@futty.test'));
  v_late := tests.pay_ago(v_late.id, 'pi_mb2_c_late', interval '2 hours');

  -- D: it's 18:30, 30 minutes before the new kickoff, well inside the 12-hour cutoff.
  perform tests.set_kickoff(v_booking.id, now() + interval '30 minutes');
  v_plan := tests.plan(v_booking.id, 'my_spot', v_payer.profile_id);
  assert tests.quote_line(v_plan, v_payer.id) @> jsonb_build_object(
    'window', 'venue', 'action', 'refund', 'value_cents', 645, 'kept_cents', 0, 'refund_cents', 645),
    format('everything back, the service fee too, got %s', v_plan);
  assert tests.quote_line(tests.plan(v_booking.id, 'my_spot', v_booker), (tests.player(v_booking.id, 0)).id)
         @> '{"window": "late", "action": "keep"}', 'the booker keeps the normal rules: nothing back after the cutoff';

  assert tests.quote_line(tests.plan(v_booking.id, 'my_spot', v_late.profile_id), v_late.id) @> '{"window": "late"}',
    'a player who joined after the move: the normal rules (nothing back after the cutoff)';

  v_done := tests.cancel(v_booking.id, 'my_spot', v_payer.profile_id);
  v_line := tests.line(v_done, v_payer.id);
  perform tests.act_as_service_role();
  perform public.cancellation_line_card_refunded(v_line.id, 're_mb2_d', 645);
  perform tests.act_as_postgres();
  assert (select refunded from tests.share_books(v_payer.id)) = 645, '€6.45 back to the card';
  assert (select amount_cents from public.venue_payables where share_id = v_payer.id and reason = 'venue_cancelled_stripe_fee') = 35,
    'Stripe''s €0.35 is taken from the venue''s next payout';
  assert (select balanced from public.money_balance(v_booking.id)), 'the books balance';
  assert (select status from public.venue_bookings where id = v_booking.id) = 'confirmed', 'the game goes on';
end $$;

-- 3. Worked example H and the other refusals.
do $$
declare
  v record := tests.mb2_venue('mb2-h');
  v_day date := tests.cyprus_today() + 3;
  v_booker uuid := tests.create_user('mb2-h-booker@futty.test');
  v_stranger uuid := tests.create_user('mb2-h-stranger@futty.test');
  v_other record := tests.mb2_venue('mb2-h-other');
  v_booking public.venue_bookings;
  v_second public.venue_bookings;
  v_check jsonb;
  v_league uuid;
  v_fixture uuid;
  v_a uuid := tests.create_user('mb2-h-cap-a@futty.test');
  v_b uuid := tests.create_user('mb2-h-cap-b@futty.test');
begin
  v_booking := tests.mb2_book(v.venue, v_booker, v_day, '18:00', '19:00', v.p1);
  perform tests.pay_ago((tests.player(v_booking.id, 0)).id, 'pi_mb2_h_0', interval '2 hours');

  -- H: a 5 v 5 where each player pays, to the 7 v 7 on Pitch 1 + 2.
  v_check := tests.mb2_check(v.owner, v_booking.id, v_day, '19:00', array[v.p1, v.p2]);
  assert v_check @> '{"ok": false, "reason": "same_format_only"}', format('H: only the same format, got %s', v_check);
  assert tests.mb2_refusal(v.owner, v_booking.id, v_day, '19:00', array[v.p1, v.p2]) = 'same_format_only',
    'and the move refuses it';

  -- The slot.
  assert tests.mb2_check(v.owner, v_booking.id, v_day, '18:00', array[v.p1]) ->> 'reason' = 'same_slot', 'where it is now';
  assert tests.mb2_check(v.owner, v_booking.id, v_day, '19:15', array[v.p2]) ->> 'reason' = 'slot_not_on_grid', 'on the half hour';
  assert tests.mb2_check(v.owner, v_booking.id, v_day, '22:30', array[v.p2]) ->> 'reason' = 'outside_opening_hours',
    'ends after closing (23:00)';
  assert tests.mb2_check(v.owner, v_booking.id, v_day, '07:00', array[v.p2]) ->> 'reason' = 'outside_opening_hours',
    'starts before opening (08:00)';
  assert tests.mb2_check(v.owner, v_booking.id, tests.cyprus_today() - 1, '18:00', array[v.p2]) ->> 'reason' = 'slot_in_past',
    'not in the past';
  assert tests.mb2_check(v.owner, v_booking.id, v_day, '19:00', array[v_other.p1]) ->> 'reason' = 'invalid_pitches',
    'another venue''s pitch';
  assert tests.mb2_check(v.owner, v_booking.id, v_day, '19:00', array[v.p1, v.p1]) ->> 'reason' = 'invalid_pitches',
    'the same pitch twice';
  update public.pitches set is_open = false where id = v.p2;
  assert tests.mb2_check(v.owner, v_booking.id, v_day, '19:00', array[v.p2]) ->> 'reason' = 'invalid_pitches', 'a closed pitch';
  update public.pitches set is_open = true where id = v.p2;

  insert into public.venue_blocks (venue_id, pitch_id, block_day, starts_at, ends_at, reason)
  values (v.venue, v.p2, v_day, '20:00', '21:00', 'maintenance');
  assert tests.mb2_check(v.owner, v_booking.id, v_day, '20:00', array[v.p2]) ->> 'reason' = 'slot_blocked', 'blocked';
  assert tests.mb2_check(v.owner, v_booking.id, v_day, '20:30', array[v.p1]) ->> 'reason' is null, 'the other pitch isn''t';

  v_second := tests.mb2_book(v.venue, tests.create_user('mb2-h-second@futty.test'), v_day, '21:00', '22:00', v.p2);
  assert tests.mb2_check(v.owner, v_booking.id, v_day, '21:30', array[v.p2]) ->> 'reason' = 'slot_taken', 'overlaps a booking';
  assert tests.mb2_check(v.owner, v_booking.id, v_day, '22:00', array[v.p2]) ->> 'reason' is null, 'right after it is free';
  -- The booker can't have two bookings starting at the same time at a venue.
  perform tests.mb2_book(v.venue, v_booker, v_day, '21:00', '22:00', v.p1);
  assert tests.mb2_check(v.owner, v_booking.id, v_day, '21:00', array[v.p2]) ->> 'reason' in ('slot_taken', 'duplicate_booking'),
    'never two of his bookings at once';
  insert into public.venue_closures (venue_id, starts_on, ends_on) values (v.venue, v_day + 1, v_day + 1);
  assert tests.mb2_check(v.owner, v_booking.id, v_day + 1, '18:00', array[v.p1]) ->> 'reason' = 'venue_closed', 'closed that day';

  -- The booking.
  update public.venue_bookings set losers_pay = true where id = v_booking.id;
  assert tests.mb2_check(v.owner, v_booking.id, v_day, '19:00', array[v.p2]) ->> 'reason' = 'losers_pay', 'not Losers pay';
  update public.venue_bookings set losers_pay = false, booking_kind = 'la_rouleta' where id = v_booking.id;
  assert tests.mb2_check(v.owner, v_booking.id, v_day, '19:00', array[v.p2]) ->> 'reason' = 'la_rouleta', 'not La Rouleta';
  update public.venue_bookings set booking_kind = 'whole' where id = v_booking.id;

  -- The booking's match is a league fixture's.
  v_league := tests.s10_season(tests.s10_league(), array[tests.s10_team('MB2 A', v_a), tests.s10_team('MB2 B', v_b)]);
  v_fixture := (select id from public.league_fixtures where league_id = v_league limit 1);
  update public.matches set league_fixture_id = v_fixture where booking_id = v_booking.id;
  assert found, 'the booking has its match';
  assert tests.mb2_check(v.owner, v_booking.id, v_day, '19:00', array[v.p2]) ->> 'reason' = 'league_game', 'not a league game';
  update public.matches set league_fixture_id = null where booking_id = v_booking.id;

  update public.venue_bookings set booking_type = 'owner_block' where id = v_booking.id;
  assert tests.mb2_check(v.owner, v_booking.id, v_day, '19:00', array[v.p2]) ->> 'reason' = 'not_movable', 'not a block';
  update public.venue_bookings set booking_type = 'user_booking' where id = v_booking.id;

  perform tests.set_kickoff(v_booking.id, now() - interval '1 minute');
  assert tests.mb2_check(v.owner, v_booking.id, v_day, '19:00', array[v.p2]) ->> 'reason' = 'booking_started',
    'only until its kickoff';
  perform tests.set_kickoff(v_booking.id, now() + interval '2 days');

  update public.venue_bookings set status = 'cancelled' where id = v_booking.id;
  assert tests.mb2_check(v.owner, v_booking.id, v_day, '19:00', array[v.p2]) ->> 'reason' = 'already_cancelled', 'not cancelled';

  -- Staff of that venue only.
  assert tests.error_as(v_stranger, format('select public.booking_move_check(%L, %L, %L, %L)',
                                           v_second.id, v_day, '12:00', array[v.p2])) = 'not_venue_staff', 'a stranger';
  assert tests.error_as(v_other.owner, format('select public.booking_move_check(%L, %L, %L, %L)',
                                              v_second.id, v_day, '12:00', array[v.p2])) = 'not_venue_staff',
    'another venue''s staff';
  assert tests.mb2_refusal(v_stranger, v_second.id, v_day, '12:00', array[v.p2]) = 'not_venue_staff', 'can''t move it either';
  assert tests.mb2_refusal(v.owner, gen_random_uuid(), v_day, '12:00', array[v.p2]) = 'not_found', 'no such booking';
  perform tests.act_as_anon();
  assert tests.error_of(format('select public.booking_move(%L, %L, %L, %L)', v_second.id, v_day, '12:00', array[v.p2]))
         like 'permission denied%', 'signed out';
  perform tests.act_as_postgres();
end $$;

-- 4. Everything follows the new time.
do $$
declare
  v record := tests.mb2_venue('mb2-time');
  v_booking public.venue_bookings;
  v_share public.booking_payment_shares;
  v_guarantee public.booking_guarantees;
  v_day date := tests.cyprus_today() + 2;
  v_kickoff timestamptz;
begin
  -- The booker responsible for the team: his guarantee is held now (the game is under 3 days away).
  v_booking := tests.mb2_book(v.venue, tests.create_user('mb2-time-booker@futty.test'), v_day, '18:00', '19:00', v.p1,
                              'each_pays_responsible', 1);
  perform tests.pay_ago((tests.player(v_booking.id, 0)).id, 'pi_mb2_t_0', interval '2 hours');
  perform public.guarantee_card_saved(v_booking.id, v_booking.created_by, 'pm_mb2_t');
  update public.booking_guarantees set stripe_customer_id = 'cus_mb2_t' where booking_id = v_booking.id;
  v_guarantee := tests.hold_guarantee(v_booking.id, 'pi_mb2_t_guarantee');
  assert v_guarantee.status = 'held', 'the guarantee is held';
  v_share := tests.pay_ago((tests.player(v_booking.id, 1)).id, 'pi_mb2_t_1', interval '10 minutes');
  assert v_share.status = 'authorized', 'a player''s payment, only held for now';

  -- Within 3 days: the guarantee hold stays; the free hour follows the new kickoff's cutoff.
  perform tests.mb2_move(v.owner, v_booking.id, tests.cyprus_today() + 1, '20:00', array[v.p2]);
  v_kickoff := tests.kickoff_of(v_booking.id);
  assert (select (status, stripe_payment_intent_id) from public.booking_guarantees where id = v_guarantee.id)
         = ('held'::text, 'pi_mb2_t_guarantee'::text), 'the hold stays: the game is still under 3 days away';
  assert (tests.share_of(v_booking.id, v_share.profile_id)).capture_due_at
         = public.money_capture_due_at(v_share.held_at, v_kickoff, interval '12 hours'),
    'taken at the end of its free hour, counted from the new kickoff';

  -- More than 3 days away: the hold is released and placed again 3 days before the new kickoff.
  perform tests.mb2_move(v.owner, v_booking.id, tests.cyprus_today() + 5, '18:00', array[v.p1]);
  v_kickoff := tests.kickoff_of(v_booking.id);
  select * into v_guarantee from public.booking_guarantees where id = v_guarantee.id;
  assert (v_guarantee.status, v_guarantee.stripe_payment_intent_id, v_guarantee.held_at) is not distinct from
         ('scheduled'::text, null::text, null::timestamptz), format('scheduled again, got %s', row_to_json(v_guarantee));
  assert v_guarantee.hold_due_at = v_kickoff - interval '72 hours' and v_guarantee.next_attempt_at = v_guarantee.hold_due_at,
    'held again 3 days before the new kickoff';
  assert exists (select 1 from public.money_releases
                 where guarantee_id = v_guarantee.id and stripe_intent_id = 'pi_mb2_t_guarantee' and status = 'pending'
                   and reason = 'booking_moved' and next_attempt_at <= now()),
    'the old hold is released by run-payment-jobs';
  assert not exists (select 1 from public.guarantees_due_for_hold(v_guarantee.id)), 'not held again yet';

  -- A placed hold that can't be re-placed would run out (6 days, app_rules.card_hold_days).
  assert (select card_hold_days from public.app_rules) = 6, 'card holds count as lasting 6 days';
  update public.booking_payment_shares set held_at = now() - interval '3 days', capture_due_at = now() + interval '1 hour'
  where id = v_share.id;
  assert tests.mb2_check(v.owner, v_booking.id, tests.cyprus_today() + 5, '12:00', array[v.p1]) ->> 'reason' = 'too_far_ahead',
    'the player''s hold would run out before it is taken';
  assert tests.mb2_check(v.owner, v_booking.id, tests.cyprus_today() + 1, '12:00', array[v.p1]) ->> 'reason' is null,
    'nearer is fine';
end $$;

-- 5. Walk-ins and phone bookings move freely, with no notification; and a
-- booking can be moved again and again.
do $$
declare
  v record := tests.mb2_venue('mb2-walkin');
  v_day date := tests.cyprus_today() + 2;
  v_walkin public.venue_bookings;
  v_booking public.venue_bookings;
  v_notice jsonb;
begin
  insert into public.venue_bookings (venue_id, booking_day, start_time, end_time, pitches, capacity, format, status,
                                     created_by, booking_type)
  values (v.venue, v_day, '10:00', '11:00', 1, 10, '5-a-side', 'confirmed', v.owner, 'counter')
  returning * into v_walkin;
  insert into public.booking_pitches (booking_id, pitch_id, slot)
  values (v_walkin.id, v.p1, public.booking_slot_range(v_day, '10:00', '11:00'));
  perform tests.mb2_move(v.owner, v_walkin.id, v_day, '12:00', array[v.p2]);
  assert (select (start_time, end_time) from public.venue_bookings where id = v_walkin.id) = (time '12:00', time '13:00'),
    'a walk-in moves';
  assert not exists (select 1 from public.notifications where type = 'booking_moved' and data ->> 'bookingId' = v_walkin.id::text),
    'no notification';

  v_booking := tests.mb2_book(v.venue, tests.create_user('mb2-again-booker@futty.test'), v_day, '18:00', '19:00', v.p1);
  perform tests.mb2_move(v.owner, v_booking.id, v_day, '19:00', array[v.p1]);
  perform tests.mb2_move(v.owner, v_booking.id, v_day, '20:00', array[v.p2]);
  assert (select count(*) from public.booking_moves where booking_id = v_booking.id) = 2, 'moved twice';
  perform tests.act_as(v_booking.created_by);
  v_notice := public.booking_move_notice(v_booking.id);
  perform tests.act_as_postgres();
  assert v_notice @> '{"from_start_time": "19:00:00"}', format('was 19:00, before the latest move, got %s', v_notice);
  assert tests.notified(v_booking.created_by, 'booking_moved') = 2, 'told each time';
end $$;

-- 6. A half pitch: side B's captain didn't agree the move.
update public.booking_v2_settings set half_pitch_enabled = true;

create function tests.mb2_half(p_label text, out venue uuid, out owner uuid, out p1 uuid, out p2 uuid,
                               out booking uuid, out a uuid, out b uuid, out a_share uuid, out b_share uuid)
language plpgsql
as $$
declare
  v public.venue_bookings;
  r jsonb;
begin
  select x.venue, x.owner, x.p1, x.p2 into venue, owner, p1, p2 from tests.mb2_venue(p_label) x;
  a := tests.create_user(p_label || '-a@futty.test');
  b := tests.create_user(p_label || '-b@futty.test');
  perform tests.set_price(venue, '5-a-side', 4000);
  perform tests.act_as(a);
  v := public.book_slot(venue, tests.cyprus_today() + 3, '12:00', '13:00', 1, '5-a-side', 5, 'pay_all',
                        p_pitch_ids => array[p1], p_kind => 'half');
  perform tests.act_as_postgres();
  booking := v.id;
  a_share := (select id from public.booking_payment_shares where booking_id = booking and profile_id = a);
  perform tests.pay_ago(a_share, 'pi_' || p_label || '_a', interval '2 hours');
  perform tests.act_as(a);
  perform public.invite_opposition(booking, array[b]);
  perform tests.act_as(b);
  r := public.accept_opposition((select id from public.booking_opposition_invites where booking_id = booking and invited_profile_id = b),
                                'pay_all');
  perform tests.act_as_postgres();
  b_share := (r ->> 'share_id')::uuid;
  perform tests.pay_ago(b_share, 'pi_' || p_label || '_b', interval '2 hours');
end;
$$;

do $$
declare
  h record := tests.mb2_half('mb2-half');
  v_done jsonb;
  v_line public.booking_cancellation_lines;
begin
  update public.booking_sides set created_at = now() - interval '1 day' where booking_id = h.booking;
  update public.booking_payment_shares set created_at = now() - interval '1 day' where booking_id = h.booking;
  perform tests.mb2_move(h.owner, h.booking, tests.cyprus_today() + 3, '14:00', array[h.p2]);
  assert tests.notified(h.b, 'booking_moved') = 1, 'the other side''s captain is told';
  perform tests.set_kickoff(h.booking, now() + interval '3 hours');

  v_done := tests.cancel(h.booking, 'whole_team', h.b);
  v_line := tests.line(v_done, h.b_share);
  assert (v_line."window", v_line.action, v_line.value_cents, v_line.kept_cents, v_line.refund_cents)
         = ('venue', 'refund', 2225, 0, 2225), format('his side''s €22.25 all back, got %s', row_to_json(v_line));
  assert (select (status, created_by) from public.venue_bookings where id = h.booking) = ('confirmed'::text, h.a),
    'the booker''s side keeps the slot';
  assert (select left_at is not null from public.booking_sides where booking_id = h.booking and side = 'b'), 'side B left';
  assert not exists (select 1 from public.booking_cancellation_fees where booking_id = h.booking), 'no charge for cancelling';
end $$;

do $$
declare
  h record := tests.mb2_half('mb2-half-after');
begin
  -- Side B accepted after the move (now() is the move's time and the side's).
  perform tests.mb2_move(h.owner, h.booking, tests.cyprus_today() + 3, '14:00', array[h.p2]);
  update public.booking_sides set created_at = now() + interval '1 minute' where booking_id = h.booking and side = 'b';
  perform tests.set_kickoff(h.booking, now() + interval '3 hours');
  assert tests.quote_line(tests.plan(h.booking, 'whole_team', h.b), h.b_share) @> '{"window": "late", "action": "keep"}',
    'a side that joined after the move: the normal rules';
end $$;

-- 7. Security.
do $$
declare
  v_fn text;
begin
  foreach v_fn in array array[-- 13 December, format changes: p_format and p_paying.
                              'public.booking_move_refusal_at(public.venue_bookings, date, time, uuid[], text, timestamptz, uuid)',
                              'public.booking_move_full_refund(public.venue_bookings, public.booking_payment_shares, public.booking_sides)']
  loop
    assert not has_function_privilege('authenticated', v_fn, 'execute'), v_fn || ' is internal';
    assert not has_function_privilege('anon', v_fn, 'execute'), v_fn || ' is internal (anon)';
    assert (select prosecdef and proconfig @> array['search_path=""'] from pg_proc where oid = v_fn::regprocedure),
      v_fn || ': security definer, empty search_path';
  end loop;
  foreach v_fn in array array['public.booking_move_check(uuid, date, time, uuid[], text)', 'public.booking_move(uuid, date, time, uuid[], text)',
                              'public.booking_move_notice(uuid)']
  loop
    assert has_function_privilege('authenticated', v_fn, 'execute'), v_fn || ' is for signed-in users';
    assert not has_function_privilege('anon', v_fn, 'execute'), v_fn || ' not signed out';
    assert (select prosecdef and proconfig @> array['search_path=""'] from pg_proc where oid = v_fn::regprocedure),
      v_fn || ': security definer, empty search_path';
  end loop;
  assert (select relrowsecurity from pg_class where oid = 'public.booking_moves'::regclass), 'booking_moves has RLS';
  assert not has_table_privilege('authenticated', 'public.booking_moves', 'insert'), 'moves are written by booking_move only';
end $$;

do $$
declare
  v record := tests.mb2_venue('mb2-rls');
  v_booking public.venue_bookings;
  v_stranger uuid := tests.create_user('mb2-rls-stranger@futty.test');
  v_seen integer;
begin
  v_booking := tests.mb2_book(v.venue, tests.create_user('mb2-rls-booker@futty.test'), tests.cyprus_today() + 2, '18:00', '19:00', v.p1);
  perform tests.mb2_move(v.owner, v_booking.id, tests.cyprus_today() + 2, '19:00', array[v.p1]);
  perform tests.act_as(v.owner);
  select count(*) into v_seen from public.booking_moves where booking_id = v_booking.id;
  assert v_seen = 1, 'the venue''s staff see the history';
  perform tests.act_as(v_booking.created_by);
  select count(*) into v_seen from public.booking_moves where booking_id = v_booking.id;
  assert v_seen = 1, 'a player in the booking sees it';
  perform tests.act_as(v_stranger);
  select count(*) into v_seen from public.booking_moves where booking_id = v_booking.id;
  assert v_seen = 0, 'nobody else';
  assert tests.error_of(format('select public.booking_move_notice(%L)', v_booking.id)) = 'not_in_booking',
    'nor their notice';
  perform tests.act_as_postgres();
end $$;

rollback;
