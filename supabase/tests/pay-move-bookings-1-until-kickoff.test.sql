-- Refunds until kickoff, the "0 hours" choice (docs/specs/13-payments-
-- bookings.md, "Moving bookings, refunds until kickoff and phone numbers",
-- section 2):
--   1. venues choose 0 (until kickoff), 6, 12 or 24 hours; 12 stays the
--      default; a booking keeps the cutoff it was made with;
--   2. worked example A: €0.50 kept per player until kickoff;
--   3. worked example B: the free hour runs to kickoff when that's sooner;
--   4. no "non-refundable" notice and no immediate capture, whenever the
--      player pays before kickoff; nothing back once the game has started;
--   5. what stays on app_rules' 6 hours stays.
begin;

-- 1. The choices.
do $$
declare
  v_owner uuid := tests.create_user('mb1-owner@futty.test');
  v_venue uuid := tests.create_venue(p_owner => v_owner, p_pitches => 1);
  v_before public.venue_bookings;
  v_after public.venue_bookings;
begin
  perform tests.set_price(v_venue, '5-a-side', 6000);
  assert (select (refund_cutoff_choices, refund_cutoff_default_hours, refund_cutoff_hours) from public.app_rules)
         = ('{0,6,12,24}'::integer[], 12, 6),
    'the choices: until kickoff, 6, 12 or 24 hours; default 12; app_rules'' own 6 hours unchanged';
  assert (select refund_cutoff_hours from public.venues where id = v_venue) = 12, 'a venue still starts on 12 hours';

  v_before := tests.booking_with_players(tests.create_user('mb1-before@futty.test'), v_venue, 'each_pays_own_spot', 0,
                                         tests.cyprus_today() + 3, p_label => 'mb1-before', p_policy => 'new');
  perform tests.act_as(v_owner);
  assert public.set_venue_refund_cutoff(v_venue, 0) = 0, 'until kickoff can be chosen';
  perform tests.act_as_postgres();
  assert (select refund_cutoff_hours from public.venues where id = v_venue) = 0, 'saved as 0 hours';
  assert tests.error_as(v_owner, format('select public.set_venue_refund_cutoff(%L, 8)', v_venue)) = 'invalid_refund_cutoff',
    '8 hours is still refused';
  assert tests.error_as(v_owner, format('select public.set_venue_refund_cutoff(%L, -1)', v_venue)) = 'invalid_refund_cutoff',
    'below 0 is refused';
  assert tests.error_of(format('update public.venues set refund_cutoff_hours = -1 where id = %L', v_venue))
         like '%venues_refund_cutoff_hours_check%', 'the venues check refuses below 0';

  v_after := tests.booking_with_players(tests.create_user('mb1-after@futty.test'), v_venue, 'each_pays_own_spot', 0,
                                        tests.cyprus_today() + 4, p_label => 'mb1-after', p_policy => 'new');
  assert (select refund_cutoff_hours from public.venue_bookings where id = v_before.id) = 12,
    'a booking made before keeps its 12 hours';
  assert v_after.refund_cutoff_hours = 0, 'a booking made after takes until kickoff';
end $$;

-- A venue on "until kickoff", with a booking whose players each pay €6.45.
create function tests.mb1_booking(p_label text, out booking public.venue_bookings, out owner uuid)
language plpgsql
as $$
declare
  v_venue uuid;
begin
  owner := tests.create_user(p_label || '-owner@futty.test');
  v_venue := tests.create_venue(p_owner => owner, p_pitches => 1);
  perform tests.set_price(v_venue, '5-a-side', 6000);
  update public.venues set refund_cutoff_hours = 0 where id = v_venue;
  booking := tests.booking_with_players(tests.create_user(p_label || '-booker@futty.test'), v_venue, 'each_pays_own_spot', 2,
                                        tests.cyprus_today() + 3, p_label => p_label, p_policy => 'new');
  assert booking.refund_cutoff_hours = 0, 'the booking is on until kickoff';
end;
$$;

-- 2. Worked example A: paid €6.45 two hours ago, cancels 20 minutes before
-- kickoff: €5.95 back to the card, €0.50 kept.
do $$
declare
  b record := tests.mb1_booking('mb1-a');
  v_share public.booking_payment_shares;
  v_plan jsonb;
  v_done jsonb;
  v_line public.booking_cancellation_lines;
begin
  perform tests.set_kickoff((b.booking).id, now() + interval '20 minutes');
  v_share := tests.pay_ago((tests.player((b.booking).id, 1)).id, 'pi_mb1_a', interval '2 hours');
  assert v_share.status = 'paid' and v_share.amount_cents = 645, format('€6.45 taken after its free hour, got %s', row_to_json(v_share));

  v_plan := tests.plan((b.booking).id, 'my_spot', v_share.profile_id);
  assert tests.quote_line(v_plan, v_share.id) @> jsonb_build_object(
    'window', 'middle', 'action', 'keep_and_refund', 'value_cents', 645, 'kept_cents', 50, 'refund_cents', 595),
    format('€0.50 kept, €5.95 back, got %s', v_plan);
  assert (v_plan ->> 'refunds_stop_at')::timestamptz = tests.kickoff_of((b.booking).id), 'refunds stop at kickoff';

  v_done := tests.cancel((b.booking).id, 'my_spot', v_share.profile_id);
  v_line := tests.line(v_done, v_share.id);
  perform tests.act_as_service_role();
  perform public.cancellation_line_card_refunded(v_line.id, 're_mb1_a', 595);
  perform tests.act_as_postgres();
  assert (select refunded from tests.share_books(v_share.id)) = 595, '€5.95 back to the card';
  assert (select balanced from public.money_balance((b.booking).id)), 'the books balance';
end $$;

-- 3. Worked example B: cancels 30 minutes after paying, 10 minutes before
-- kickoff: still the free hour, €6.45 back.
do $$
declare
  b record := tests.mb1_booking('mb1-b');
  v_share public.booking_payment_shares;
  v_plan jsonb;
begin
  perform tests.set_kickoff((b.booking).id, now() + interval '10 minutes');
  v_share := tests.pay_ago((tests.player((b.booking).id, 1)).id, 'pi_mb1_b', interval '30 minutes');
  assert v_share.status = 'authorized' and v_share.capture_method <> 'immediate',
    format('only held, taken at the end of its free hour, got %s', row_to_json(v_share));
  assert v_share.capture_due_at = tests.kickoff_of((b.booking).id),
    'the free hour ends at kickoff, which comes before the hour is up';

  v_plan := tests.plan((b.booking).id, 'my_spot', v_share.profile_id);
  assert tests.quote_line(v_plan, v_share.id) @> jsonb_build_object(
    'window', 'free', 'action', 'release', 'value_cents', 645, 'kept_cents', 0, 'refund_cents', 645),
    format('free hour: €6.45 back, got %s', v_plan);
end $$;

-- 4. Paying shortly before kickoff: no non-refundable notice, no immediate
-- capture. Once the game has started nothing comes back.
do $$
declare
  b record := tests.mb1_booking('mb1-late');
  v_share public.booking_payment_shares := tests.player((b.booking).id, 1);
  v_other public.booking_payment_shares := tests.player((b.booking).id, 2);
  v_plan jsonb;
  m jsonb;
begin
  perform tests.set_kickoff((b.booking).id, now() + interval '5 minutes');
  v_plan := public.plan_share_payment(v_share.id, v_share.profile_id, 'card', false);
  assert v_plan ->> 'capture_method' <> 'immediate', format('not taken at once, got %s', v_plan);
  assert not coalesce((v_plan ->> 'non_refundable')::boolean, false), format('no non-refundable notice, got %s', v_plan);

  v_share := tests.pay_ago(v_share.id, 'pi_mb1_late', interval '0');
  assert v_share.non_refundable_accepted_at is null and v_share.status = 'authorized', 'held, nothing to accept';

  perform tests.act_as(v_share.profile_id);
  m := public.booking_cancellation_moments((b.booking).id);
  perform tests.act_as_postgres();
  assert m @> '{"refund_cutoff_hours": 0, "fee_cents": 50}', format('the moments say until kickoff, got %s', m);
  assert (m ->> 'fee_until')::timestamptz = tests.kickoff_of((b.booking).id), 'the fee window runs to kickoff';

  -- After kickoff: nothing back (the game has started).
  v_other := tests.pay_ago(v_other.id, 'pi_mb1_late_2', interval '2 hours');
  perform tests.set_kickoff((b.booking).id, now() - interval '1 minute');
  assert tests.error_of(format('select public.cancellation_plan(%L, %L, %L, now())', (b.booking).id, 'my_spot', v_other.profile_id))
         = 'booking_started', 'no cancelling once the game has started';
end $$;

-- 5. The no-opponent choice, switching and the short-game notice stay on
-- app_rules' 6 hours on an "until kickoff" booking.
do $$
declare
  b record := tests.mb1_booking('mb1-six');
begin
  perform tests.pay_ago((tests.player((b.booking).id, 0)).id, 'pi_mb1_six', interval '2 hours');
  perform tests.set_kickoff((b.booking).id, now() + interval '5 hours');
  assert public.switch_refusal((select v from public.venue_bookings v where v.id = (b.booking).id), (b.booking).created_by, 6)
         = 'switch_closed', 'switching 5 v 5 <-> 6 v 6 still closes 6 hours before kickoff';
  perform tests.set_kickoff((b.booking).id, now() + interval '7 hours');
  assert public.switch_refusal((select v from public.venue_bookings v where v.id = (b.booking).id), (b.booking).created_by, 6)
         is distinct from 'switch_closed', 'and is open 7 hours before';
end $$;

rollback;
