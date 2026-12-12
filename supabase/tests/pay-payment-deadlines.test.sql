-- Android re-check, 12 December (N1, N2, N3): the 15-minute payment window
-- as the server holds it. my_owed's payment_due items and my_share_payment
-- give the deadline (the booker's booking_payment_window_ends_at, an invited
-- player's pay_by), and a share cancelled because that deadline passed is
-- marked expired; one cancelled for any other reason is not.
begin;

create function tests.dl_owed(p_user uuid)
returns jsonb
language plpgsql
as $$
declare
  v jsonb;
begin
  perform tests.act_as(p_user);
  v := public.my_owed();
  perform tests.act_as_postgres();
  return v;
end;
$$;

create function tests.dl_state(p_user uuid, p_booking uuid)
returns jsonb
language plpgsql
as $$
declare
  v jsonb;
begin
  perform tests.act_as(p_user);
  v := public.my_share_payment(p_booking);
  perform tests.act_as_postgres();
  return v;
end;
$$;

-- The booker: the deadline is the booking's window, and the share expires with it.
do $$
declare
  v_venue uuid := tests.create_venue();
  v_booker uuid := tests.create_user('dl-booker@futty.test');
  v_other uuid := tests.create_user('dl-other@futty.test');
  v_booking public.venue_bookings;
  v_ends timestamptz;
  o jsonb;
  s jsonb;
begin
  perform tests.set_price(v_venue, '5-a-side', 6000);
  perform tests.act_as(v_booker);
  v_booking := public.book_slot(v_venue, tests.cyprus_today() + 2, '12:00', '13:00', 1, '5-a-side', 5,
                                'each_pays_responsible', null, null, 'whole', false);
  perform tests.act_as_postgres();
  select public.booking_payment_window_ends_at(b) into v_ends from public.venue_bookings b where b.id = v_booking.id;
  assert v_ends is not null, 'the booking has a payment window';

  o := tests.dl_owed(v_booker);
  assert jsonb_array_length(o -> 'payments') = 1, format('one payment_due, got %s', o);
  assert (o -> 'payments' -> 0 ->> 'pay_by')::timestamptz = v_ends and (o -> 'payments' -> 0 ->> 'is_booker')::boolean,
    format('my_owed pay_by is the booking window %s, got %s', v_ends, o);

  s := tests.dl_state(v_booker, v_booking.id);
  assert s ->> 'status' = 'pending' and (s ->> 'pay_by')::timestamptz = v_ends and (s ->> 'expired')::boolean = false,
    format('my_share_payment while payable, got %s', s);

  -- Someone with no share in the booking learns nothing.
  assert tests.dl_state(v_other, v_booking.id) is null, 'no share: null';

  -- The 15 minutes pass and the job expires the booking.
  update public.venue_bookings set created_at = now() - interval '20 minutes', payment_window_started_at = null
  where id = v_booking.id;
  assert public.expire_unpaid_booking(v_booking.id), 'the booking expires';

  s := tests.dl_state(v_booker, v_booking.id);
  assert s ->> 'status' = 'cancelled' and s -> 'pay_by' = 'null'::jsonb and (s ->> 'expired')::boolean,
    format('expired after the window, got %s', s);
  o := tests.dl_owed(v_booker);
  assert o -> 'payments' = '[]'::jsonb, format('nothing listed once expired, got %s', o);
end $$;

-- An invited player: the deadline is pay_by; lapsing marks it expired.
do $$
declare
  v_venue uuid := tests.create_venue();
  v_booker uuid := tests.create_user('dl-booker2@futty.test');
  v_guest uuid := tests.create_user('dl-guest@futty.test');
  v_early uuid := tests.create_user('dl-early@futty.test');
  v_booking public.venue_bookings;
  v_share public.booking_payment_shares;
  v_early_share public.booking_payment_shares;
  v_pay_by timestamptz := date_trunc('second', now()) + interval '10 minutes';
  o jsonb;
  s jsonb;
begin
  perform tests.set_price(v_venue, '5-a-side', 6000);
  perform tests.act_as(v_booker);
  v_booking := public.book_slot(v_venue, tests.cyprus_today() + 2, '12:00', '13:00', 1, '5-a-side', 5,
                                'each_pays_responsible', null, null, 'whole', false);
  perform tests.act_as_postgres();
  update public.venue_bookings set status = 'confirmed' where id = v_booking.id;
  v_share := tests.join_booking(v_booking.id, v_guest);
  update public.booking_payment_shares set pay_by = v_pay_by where id = v_share.id;

  o := tests.dl_owed(v_guest);
  assert (o -> 'payments' -> 0 ->> 'pay_by')::timestamptz = v_pay_by and not (o -> 'payments' -> 0 ->> 'is_booker')::boolean,
    format('my_owed pay_by is the share''s, got %s', o);
  s := tests.dl_state(v_guest, v_booking.id);
  assert (s ->> 'pay_by')::timestamptz = v_pay_by and not (s ->> 'expired')::boolean, format('payable, got %s', s);

  -- Cancelled before its deadline (not a lapse): not expired.
  v_early_share := tests.join_booking(v_booking.id, v_early);
  update public.booking_payment_shares set pay_by = v_pay_by where id = v_early_share.id;
  update public.booking_payment_shares set status = 'cancelled', pay_by = null where id = v_early_share.id;
  s := tests.dl_state(v_early, v_booking.id);
  assert s ->> 'status' = 'cancelled' and not (s ->> 'expired')::boolean, format('cancelled early is not expired, got %s', s);

  -- The 15 minutes pass: the lapse job cancels it, and it reads as expired.
  update public.booking_payment_shares set pay_by = now() - interval '1 minute' where id = v_share.id;
  perform public.booking_player_lapse_due();
  s := tests.dl_state(v_guest, v_booking.id);
  assert s ->> 'status' = 'cancelled' and (s ->> 'expired')::boolean, format('lapsed is expired, got %s', s);
end $$;

-- Grants: the app may call my_share_payment, never the helper or anonymously.
do $$
begin
  assert has_function_privilege('authenticated', 'public.my_share_payment(uuid)', 'execute'), 'authenticated may call';
  assert not has_function_privilege('anon', 'public.my_share_payment(uuid)', 'execute'), 'anon may not';
  assert not has_function_privilege('authenticated',
    'public.share_pay_by(public.booking_payment_shares, public.venue_bookings)', 'execute'), 'helper is internal';
end $$;

select 'pay-payment-deadlines passed' as result;

rollback;
