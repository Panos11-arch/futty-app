-- R6 follow-up (pay_r6_payments_held): my_booking_payments' held_cents, what
-- is only held on the caller's card for the booking (status held, not
-- counted). A held €6.80 share: total_paid_cents 0 and held_cents 680; once
-- taken, total 680 and held 0.
begin;

do $$
declare
  v_me uuid := tests.create_user('r6-held-me@futty.test');
  v_venue uuid := tests.create_venue(p_pitches => 1);
  v_booking public.venue_bookings;
  v_share public.booking_payment_shares;
  p jsonb;
begin
  perform tests.set_price(v_venue, '5-a-side', 6000);
  v_booking := tests.booking_with_players(v_me, v_venue, 'each_pays_own_spot', 0, tests.cyprus_today() + 3,
                                          p_label => 'r6-held');
  -- Paid just now: still in its free hour, so only held on the card.
  v_share := tests.pay_ago((tests.player(v_booking.id, 0)).id, 'pi_r6_held_0');
  assert v_share.status = 'authorized', format('held, got %s', v_share.status);

  perform tests.act_as(v_me);
  p := public.my_booking_payments(v_booking.id);
  assert (p ->> 'total_paid_cents')::integer = 0, format('nothing taken yet: %s', p ->> 'total_paid_cents');
  assert (p ->> 'held_cents')::integer = 680, format('€6.80 held: %s', p ->> 'held_cents');
  assert exists (select 1 from jsonb_array_elements(p -> 'lines') l
                 where l @> '{"kind": "share", "status": "held", "counts_in_total": false, "amount_cents": 680}'),
    'the held line';

  -- The hold is taken.
  perform tests.act_as_postgres();
  perform public.share_captured(v_share.id, v_share.amount_cents, tests.stripe_fee(v_share.amount_cents));

  perform tests.act_as(v_me);
  p := public.my_booking_payments(v_booking.id);
  assert (p ->> 'total_paid_cents')::integer = 680, format('taken: %s', p ->> 'total_paid_cents');
  assert (p ->> 'held_cents')::integer = 0, format('nothing held: %s', p ->> 'held_cents');
  perform tests.act_as_postgres();
end $$;

-- Only the caller's own holds: another player's held share on the same
-- booking is not in the caller's held_cents.
do $$
declare
  v_me uuid := tests.create_user('r6-held-booker@futty.test');
  v_venue uuid := tests.create_venue(p_pitches => 1);
  v_booking public.venue_bookings;
  p jsonb;
begin
  perform tests.set_price(v_venue, '5-a-side', 6000);
  v_booking := tests.booking_with_players(v_me, v_venue, 'each_pays_own_spot', 1, tests.cyprus_today() + 3,
                                          p_label => 'r6-held-two');
  perform tests.pay_ago((tests.player(v_booking.id, 0)).id, 'pi_r6_held_two_0', interval '2 hours');
  perform tests.pay_ago((tests.player(v_booking.id, 1)).id, 'pi_r6_held_two_1');

  perform tests.act_as(v_me);
  p := public.my_booking_payments(v_booking.id);
  assert (p ->> 'total_paid_cents')::integer = 680, 'my share, taken';
  assert (p ->> 'held_cents')::integer = 0, format('not the other player''s hold: %s', p ->> 'held_cents');
  perform tests.act_as_postgres();
end $$;

-- Same grants: signed-in callers only.
do $$
begin
  assert has_function_privilege('authenticated', 'public.my_booking_payments(uuid)', 'execute'), 'authenticated';
  assert not has_function_privilege('anon', 'public.my_booking_payments(uuid)', 'execute'), 'not anon';
end $$;

rollback;
